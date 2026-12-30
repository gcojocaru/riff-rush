// Parse the player's file in an isolated worker. Never resolve a remote score.
import { importer, midi, Settings } from './alphaTab.core.min.mjs'
const standard = [40, 45, 50, 55, 59, 64]
function technique(n) {
  if (n.hasBend) return 'Bend'
  if (n.slideOutType > 0 || n.slideInType > 0) return 'Slide'
  if (n.isHammerPullDestination || n.hammerPullOrigin)
    return n.hammerPullOrigin?.fret > n.fret ? 'Pull-off' : 'Hammer-on'
  if (n.isPalmMute) return 'Palm mute'
  if (n.isHarmonic) return 'Harmonic'
  return ''
}
function read(bytes) {
  const score = importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(bytes))
  const settings = new Settings()
  const generator = new midi.MidiFileGenerator(
    score,
    settings,
    new midi.AlphaSynthMidiFileHandler(new midi.MidiFile()),
  )
  generator.generate()
  const parts = new Map()
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      if (staff.isPercussion || (staff.tuning.length && staff.tuning.length !== 6)) continue
      const tuning = staff.tuning.length ? Array.from(staff.tuning).reverse() : standard
      parts.set(staff, {
        name: track.name || 'Track ' + (track.index + 1),
        capo: staff.capo || 0,
        tuning,
        notes: [],
      })
    }
  }
  // Lookup expands repeats, tempo changes, pickups and alternate endings.
  for (const bar of generator.tickLookup.masterBars) {
    for (let slot = bar.firstBeat; slot; slot = slot.nextBeat) {
      for (const { beat, playbackStart } of slot.highlightedBeats) {
        if (playbackStart !== slot.start) continue
        const part = parts.get(beat.voice.bar.staff)
        if (!part) continue
        const t = (bar.startTime + slot.startTime) / 1000
        const end =
          generator.tickLookup.tickToTime(bar.start + slot.start + beat.playbackDuration) / 1000
        const taken = new Set()
        for (const note of [...beat.notes].sort((a, b) => b.realValue - a.realValue)) {
          if (note.isTieDestination || note.isDead || note.isPercussion) continue
          const n = note.realValue
          const lane =
            note.string > 0
              ? note.string - 1
              : part.tuning.findLastIndex((pitch, k) => pitch + part.capo <= n && !taken.has(k))
          const fret = note.isStringed ? note.fret : n - part.tuning[lane] - part.capo
          if (
            !Number.isFinite(t) ||
            !Number.isInteger(n) ||
            lane < 0 ||
            lane > 5 ||
            !Number.isInteger(fret) ||
            fret < 0 ||
            fret > 30
          )
            continue
          taken.add(lane)
          part.notes.push({
            t,
            n,
            lane,
            fret,
            finger: note.leftHandFinger,
            technique: technique(note),
            length: Math.min(4, Math.max(0.06, end - t)) || 0.4,
          })
        }
      }
    }
  }
  const playable = [...parts.values()].filter((p) => p.notes.length)
  if (!playable.length) throw Error('No playable six-string or pitched part found.')
  for (const part of playable) part.notes.sort((a, b) => a.t - b.t || b.n - a.n)
  return { title: score.title, artist: score.artist, parts: playable }
}
// Render only the pitches present in the selected part. A mono PCM preview
// allows the same pitch-preserving speed controls as the recorded tracks.
function preview(notes) {
  const rate = 16000
  const seconds = notes.at(-1).t + 3
  if (seconds > 1200 || notes.length > 30000)
    throw Error('Choose a part shorter than 20 minutes and 30,000 notes.')
  const frames = Math.ceil(rate * seconds)
  const raw = new Float32Array(frames)
  for (const note of notes) {
    const start = Math.round(note.t * rate)
    const angular = (2 * Math.PI * 440 * 2 ** ((note.n - 69) / 12)) / rate
    const count = Math.min(frames - start, Math.floor((note.length + 0.09) * rate))
    for (let j = 0; j < count; j++) {
      const v = angular * j
      const env = Math.min(1, j / 55, (count - j) / 1100) * Math.exp((-3.6 * j) / rate)
      raw[start + j] += env * (Math.sin(v) + 0.35 * Math.sin(2 * v) + 0.15 * Math.sin(3 * v))
    }
  }
  const file = new ArrayBuffer(frames * 2 + 44),
    header = new DataView(file)
  const str = (i, s) => [...s].forEach((ch, k) => header.setUint8(i + k, ch.charCodeAt(0)))
  const u32 = (i, x) => header.setUint32(i, x, true),
    u16 = (i, x) => header.setUint16(i, x, true)
  str(0, 'RIFF')
  u32(4, file.byteLength - 8)
  str(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, rate)
  u32(28, rate * 2)
  u16(32, 2)
  u16(34, 16)
  str(36, 'data')
  u32(40, frames * 2)
  for (let i = 0; i < frames; i++) header.setInt16(44 + i * 2, 28000 * Math.tanh(raw[i] * 0.52), true)
  return file
}
self.onmessage = ({ data }) => {
  try {
    if (data.bytes) self.postMessage(read(data.bytes))
    else {
      const wav = preview(data.notes)
      self.postMessage({ wav }, [wav])
    }
  } catch (e) {
    self.postMessage({
      error:
        e.message?.startsWith('Choose a part') || e.message?.startsWith('No playable')
          ? e.message
          : 'Cannot read this score. Try a Guitar Pro or MusicXML file.',
    })
  }
}
