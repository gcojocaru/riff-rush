function disconnect() {
  window.guitarTools?.detach()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  ac?.close()
  ac = null
  analyser = null
  prior = latched = null
  $('device').hidden = true
  $('connect').textContent = 'Connect guitar'
  $('tuner').textContent = 'Tuner off'
  $('inputs').querySelector('span').textContent = 'Connect guitar'
}
async function connect(id) {
  disconnect()
  $('connect').disabled = true
  try {
    ac = new AudioContext()
    await ac.resume()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: id ? { exact: id } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    analyser = ac.createAnalyser()
    analyser.fftSize = 4096
    buffer = new Float32Array(4096)
    ac.createMediaStreamSource(stream).connect(analyser)
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput',
    )
    $('device').replaceChildren(...devices.map((d) => new Option(d.label || 'Audio input', d.deviceId)))
    const track = stream.getAudioTracks()[0]
    $('device').value = track.getSettings().deviceId
    track.onended = disconnect
    $('connect').textContent = 'Disconnect'
    $('device').hidden = false
    $('inputs').querySelector('span').textContent = 'Guitar connected'
    $('help').textContent =
      'Pick one note at a time. Mute between repeated notes. Green means you matched the pitch. Audio stays on this device.'
    window.guitarTools?.attach(track)
  } catch {
    disconnect()
    $('help').textContent = 'Check your input device and microphone permission, then reconnect.'
  } finally {
    $('connect').disabled = false
  }
}
$('connect').onclick = () => (stream ? disconnect() : connect())
$('device').onchange = () => connect($('device').value)
