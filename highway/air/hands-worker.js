// Keep recognition off the audio/UI thread. Never queue more than one frame.
let detector
self.onmessage = async ({ data }) => {
  const { frame, stamp } = data
  try {
    if (!frame) {
      const base = new URL('../vendor/hands/', location.href).href
      const { HandLandmarker, FilesetResolver } = await import(base + 'vision_bundle.mjs')
      const files = await FilesetResolver.forVisionTasks(base + 'wasm')
      detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.4,
      })
      self.postMessage({ ready: true })
      return
    }
    const result = detector.detectForVideo(frame, stamp)
    // Knuckles stay visible during a grip. Avoid fingertips hidden behind a stick.
    const centers = result.landmarks.map((hand) => {
      const joints = [hand[5], hand[9], hand[13]]
      return { x: joints.reduce((a, p) => a + p.x, 0) / 3, y: joints.reduce((a, p) => a + p.y, 0) / 3 }
    })
    self.postMessage({ centers, stamp })
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    frame?.close()
  }
}
