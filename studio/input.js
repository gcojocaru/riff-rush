// Practice Studio shares this script and has no instrument selector.
const inputInstrument = () => (typeof instrument === 'undefined' ? 'guitar' : instrument)
const connectLabel = () => 'Connect ' + (inputInstrument() === 'vocals' ? 'mic' : inputInstrument())
function disconnect() {
  if (inputInstrument() !== 'vocals') window.guitarTools?.detach()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  ac?.close()
  ac = null
  analyser = null
  prior = latched = null
  $('device').hidden = true
  $('connect').disabled = false
  $('connect').textContent = connectLabel()
  $('tuner').textContent = 'Tuner off'
  $('inputs').querySelector('span').textContent = connectLabel()
}
async function connect(id) {
  disconnect()
  const source = inputInstrument()
  let context
  $('connect').disabled = true
  try {
    ac = context = new AudioContext()
    await context.resume()
    if (ac !== context) return
    const incoming = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: id ? { exact: id } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    // A lesson switch may happen while microphone permission is pending.
    if (ac !== context || source !== inputInstrument()) {
      incoming.getTracks().forEach((track) => track.stop())
      if (ac === context) disconnect()
      return
    }
    stream = incoming
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput',
    )
    if (ac !== context) return
    analyser = ac.createAnalyser()
    let size = 4096
    if (source === 'bass') {
      while (size < (2 * ac.sampleRate) / 35) size *= 2
    }
    analyser.fftSize = size
    buffer = new Float32Array(size)
    ac.createMediaStreamSource(stream).connect(analyser)
    $('device').replaceChildren(...devices.map((d) => new Option(d.label || 'Audio input', d.deviceId)))
    const track = stream.getAudioTracks()[0]
    $('device').value = track.getSettings().deviceId
    track.onended = () => {
      if (ac === context) disconnect()
    }
    $('connect').textContent = 'Disconnect'
    $('device').hidden = false
    if (source === 'vocals') {
      $('inputs').querySelector('span').textContent = 'Mic connected'
      $('help').textContent =
        'Wear headphones and sing into the microphone. Audio stays on this device.'
      return
    }
    $('inputs').querySelector('span').textContent = source === 'bass' ? 'Bass connected' : 'Guitar connected'
    $('help').textContent =
      'Pick one note at a time. Mute between repeated notes. Green means you matched the pitch. Audio stays on this device.'
    window.guitarTools?.attach(track)
  } catch {
    if (context && ac !== context) return
    disconnect()
    $('help').textContent = 'Check your input device and microphone permission, then reconnect.'
  } finally {
    if (ac === context) $('connect').disabled = false
  }
}
$('connect').onclick = () => (stream ? disconnect() : connect())
$('device').onchange = () => connect($('device').value)
