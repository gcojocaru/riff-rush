// Parse the player's file in an isolated worker. Never resolve a remote score.
import { importer, midi, Settings } from './alphaTab.core.min.mjs'
function instrumentOf(track, staff) {
  const { program, primaryChannel } = track.playbackInfo
  if (staff.isPercussion || primaryChannel === 9) return 'drums'
  if (staff.tuning.length === 4) return 'bass'
  if (staff.tuning.length === 6) return 'guitar'
  if (/drum|percussion|batterie/i.test(track.name)) return 'drums'
  if (/vocal|voice|singer|choir|soprano|alto|tenor|lyrics|chant|vox/i.test(track.name)) return 'vocals'
  if (/bass|bajo/i.test(track.name)) return 'bass'
  if (/guitar|chitar|gitar/i.test(track.name)) return 'guitar'
  if (/piano|keyboard|keys|organ|synth/i.test(track.name)) return 'keyboard'
  if (program >= 32 && program <= 39) return 'bass'
  if (program >= 24 && program <= 31) return 'guitar'
  if (program >= 52 && program <= 54) return 'vocals'
  return 'keyboard'
}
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
  const byStaff = new Map()
  const parts = []
  for (const track of score.tracks) {
    // Keep grand staff hands and split percussion staves together.
    const shared = new Map()
    for (const [index, staff] of track.staves.entries()) {
      const instrument = instrumentOf(track, staff)
      if (instrument !== 'drums' && staff.tuning.length && ![4, 6].includes(staff.tuning.length))
        continue
      let part = shared.get(instrument)
      if (!part) {
        part = {
          id: 'track-' + track.index + '-' + index,
          name: track.name || 'Track ' + (track.index + 1),
          instrument,
          capo: staff.capo || 0,
          tuning: instrument === 'drums' ? [] : Array.from(staff.tuning).reverse(),
          notes: [],
        }
        parts.push(part)
        if (instrument === 'keyboard' || instrument === 'drums') shared.set(instrument, part)
      }
      byStaff.set(staff, part)
    }
  }
  const tied = new Map()
  // Lookup expands repeats, tempo changes, pickups and alternate endings.
  for (const bar of generator.tickLookup.masterBars) {
    for (let slot = bar.firstBeat; slot; slot = slot.nextBeat) {
      for (const { beat, playbackStart } of slot.highlightedBeats) {
        if (playbackStart !== slot.start) continue
        const part = byStaff.get(beat.voice.bar.staff)
        if (!part) continue
        const t = (bar.startTime + slot.startTime) / 1000
        const end =
          generator.tickLookup.tickToTime(bar.start + slot.start + beat.playbackDuration) / 1000
        if (!Number.isFinite(t)) continue
        for (const note of beat.notes) {
          if (note.isTieDestination) {
            const target = tied.get(note.tieOrigin)
            if (target && end > t) target.length = end - target.t
            if (target && note.isTieOrigin) tied.set(note, target)
            continue
          }
          // alphaTab resolves the kit articulation to its output MIDI key here.
          const n = note.realValue
          if (note.isDead || !Number.isInteger(n) || n < 0 || n > 127) continue
          const target = { t, n, length: end > t ? end - t : 0.4 }
          // MusicXML technical string positions can be present without a tuning.
          if (note.string > 0) {
            target.lane = note.string - 1
            if (note.isStringed) target.fret = note.fret
          }
          if (part.tuning.length) {
            target.finger = note.leftHandFinger
            target.technique = technique(note)
          }
          if (note.isTieOrigin) tied.set(note, target)
          part.notes.push(target)
        }
      }
    }
  }
  const playable = parts.filter((p) => p.notes.length)
  if (!playable.length) throw Error('No playable instrument parts found.')
  const names = new Set()
  for (const part of playable) {
    if (names.has(part.name)) part.name += ' (' + (names.size + 1) + ')'
    names.add(part.name)
    part.notes.sort((a, b) => a.t - b.t || b.n - a.n)
  }
  return { title: score.title, artist: score.artist, parts: playable }
}
// Render the imported score on one timeline for all parts. A mono PCM preview
// allows the same pitch-preserving speed controls as the recorded tracks.
function preview(notes) {
  const rate = 16000
  const seconds = notes.reduce((end, n) => Math.max(end, n.t + n.length + 1), notes.at(-1).t + 3)
  if (seconds > 1200 || notes.length > 30000)
    throw Error('Choose a score shorter than 20 minutes and 30,000 notes.')
  const frames = Math.ceil(rate * seconds)
  const raw = new Float32Array(frames)
  for (const note of notes) {
    const start = Math.round(note.t * rate)
    const angular = (2 * Math.PI * 440 * 2 ** ((note.n - 69) / 12)) / rate
    const duration = note.drum ? 0.17 : note.length + 0.09
    const decay = 3.6 / Math.max(1, duration)
    const count = Math.min(frames - start, Math.floor(duration * rate))
    for (let j = 0; j < count; j++) {
      const v = angular * j
      const env = Math.min(1, j / 55, (count - j) / 1100) * Math.exp((-decay * j) / rate)
      // Short low pulses for kicks, noise transients for the remaining kit.
      const sound = note.drum
        ? (note.n === 35 || note.n === 36 ? Math.sin(v) : Math.random() * 2 - 1) *
          Math.exp((-24 * j) / rate)
        : Math.sin(v) + 0.35 * Math.sin(2 * v) + 0.15 * Math.sin(3 * v)
      raw[start + j] += env * sound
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
      self.postMessage({ wav, duration: (wav.byteLength - 44) / 32000 }, [wav])
    }
  } catch (e) {
    self.postMessage({
      error:
        e.message?.startsWith('Choose a score') || e.message?.startsWith('No playable')
          ? e.message
          : 'Cannot read this score. Try a Guitar Pro or MusicXML file.',
    })
  }
}
