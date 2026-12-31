;(function () {
  const stage = document.querySelector('#stage')
  const pitchNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
  const isBlack = (pitch) => pitchNames[pitch % 12].length === 2
  const pitchName = (pitch) => pitchNames[pitch % 12] + (Math.floor(pitch / 12) - 1)
  const pianoKeys = [
    ['Z', 'S', 'X', 'D', 'C', 'V', 'G', 'B', 'H', 'N', 'J', 'M'],
    ['Q', '2', 'W', '3', 'E', 'R', '5', 'T', '6', 'Y', '7', 'U', 'I'],
  ].flat()
  const kit = [
    { pitch: 42, name: 'Closed hat', key: 'A', color: '#6ce9c9', shape: 'hat', gm: [42, 44] },
    { pitch: 46, name: 'Open hat', key: 'S', color: '#92e9a6', shape: 'hat', gm: [46] },
    { pitch: 38, name: 'Snare', key: 'D', color: '#ff90b3', shape: 'snare', gm: [37, 38, 40] },
    { pitch: 36, name: 'Kick', key: 'F', color: '#ffad7f', shape: 'kick', gm: [35, 36] },
    { pitch: 45, name: 'Low tom', key: 'G', color: '#ad9cf8', shape: 'tom', gm: [41, 43, 45] },
    { pitch: 47, name: 'Mid tom', key: 'H', color: '#92adff', shape: 'tom', gm: [47, 48] },
    { pitch: 50, name: 'High tom', key: 'J', color: '#84d3ff', shape: 'tom', gm: [50] },
    { pitch: 49, name: 'Crash', key: 'K', color: '#ffcf7f', shape: 'cymbal', gm: [49, 52, 55, 57] },
    { pitch: 51, name: 'Ride', key: 'L', color: '#ead598', shape: 'cymbal', gm: [51, 53, 59] },
  ]
  const gmRoles = new Map(kit.flatMap((pad) => pad.gm.map((pitch) => [pitch, pad])))
  const drumPitch = (pitch) => gmRoles.get(pitch)?.pitch
  const members = (note) => note?.chord || (note ? [note] : [])
  const validPitch = (pitch) => Number.isInteger(pitch) && pitch >= 0 && pitch <= 127

  const surface = document.createElement('section')
  surface.id = 'band-midi'
  surface.hidden = true
  surface.setAttribute('aria-labelledby', 'band-midi-title')
  surface.innerHTML = `
    <div class="band-midi-head">
      <div class="band-midi-now">
        <h2 id="band-midi-title"></h2>
        <p></p>
      </div>
      <div class="band-midi-range">
        <button type="button" data-octave="-1" aria-label="Lower keyboard octave" title="Lower octave">−</button>
        <output aria-label="Visible keyboard range"></output>
        <button type="button" data-octave="1" aria-label="Raise keyboard octave" title="Raise octave">+</button>
        <button type="button" class="band-midi-follow" aria-pressed="true">Follow</button>
      </div>
    </div>
    <canvas class="band-midi-roll" aria-hidden="true"></canvas>
    <div class="band-midi-pads" aria-label="Playable controls" role="group"></div>
  `
  stage.prepend(surface)

  const dialog = document.createElement('dialog')
  dialog.id = 'band-midi-setup'
  dialog.setAttribute('aria-labelledby', 'band-midi-setup-title')
  dialog.innerHTML = `
    <form method="dialog"><button type="submit" aria-label="Close MIDI settings">✕</button></form>
    <h2 id="band-midi-setup-title"></h2>
    <div class="band-midi-device">
      <label for="band-midi-port">MIDI input</label>
      <select id="band-midi-port" disabled><option value="">Off</option></select>
      <button type="button" class="outline band-midi-connect">Enable MIDI</button>
    </div>
    <p class="band-midi-status" role="status"></p>
    <div class="band-midi-map" hidden>
      <h3>Map drum pads</h3>
      <p>Select a kit pad, then strike the pad on your MIDI controller.</p>
      <div class="band-midi-mappings"></div>
      <button type="button" class="band-midi-defaults">Restore default mapping</button>
    </div>
  `
  document.body.append(dialog)

  const heading = surface.querySelector('h2')
  const cue = surface.querySelector('p')
  const range = surface.querySelector('.band-midi-range')
  const rangeLabel = range.querySelector('output')
  const followButton = range.querySelector('.band-midi-follow')
  const downOctave = range.querySelector('[data-octave="-1"]')
  const upOctave = range.querySelector('[data-octave="1"]')
  const pads = surface.querySelector('.band-midi-pads')
  const roll = surface.querySelector('canvas')
  const context = roll.getContext('2d')
  const ports = dialog.querySelector('select')
  const controls = dialog.querySelector('.band-midi-map')
  const mapButtons = dialog.querySelector('.band-midi-mappings')
  const dialogTitle = dialog.querySelector('h2')
  const status = dialog.querySelector('[role="status"]')
  const connectButton = dialog.querySelector('.band-midi-connect')
  const defaultsButton = dialog.querySelector('.band-midi-defaults')

  let active = ''
  let start = 60
  let end = 72
  let follow = true
  let nextChord = []
  let chart
  let latestEnds = []
  let access
  let accessRequest
  let port
  let learning = null
  let preferred
  let buttons = new Map()
  let keySlots = new Map()
  let lastCue = ''
  let previousTargets = new Set()
  let lastPaint = ''
  let strikeRevision = 0
  const physicalKeys = new Map()
  const touches = new Map()
  const held = new Map()
  const sustained = new Map()
  const pedalChannels = new Set()
  const flashes = new Map()
  const mappings = new Map()

  function readStorage(key) {
    try {
      const value = localStorage.getItem(key)
      return value === null ? undefined : JSON.parse(value)
    } catch {
      return undefined
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }

  preferred = readStorage('rush:band:midi-port')

  function normalizedTime(time) {
    return Number.isFinite(time) && time >= 0 ? time : performance.now()
  }

  function label(note) {
    const name = (pitch) => {
      if (active === 'drums') return gmRoles.get(pitch)?.name || 'Unmapped MIDI ' + pitch
      return validPitch(pitch) ? pitchName(pitch) : ''
    }
    return members(note)
      .map(({ n }) => name(n))
      .filter(Boolean)
      .join(' · ')
  }

  function isHeld(pitch) {
    for (const collection of [physicalKeys, touches, held, sustained]) {
      for (const value of collection.values()) {
        if (value === pitch) return true
      }
    }
    return false
  }

  function updatePressed(pitch) {
    if (active === 'keyboard') {
      const pressed = isHeld(pitch)
      buttons.get(pitch)?.classList.toggle('is-pressed', pressed)
    }
    strikeRevision++
  }

  function attack(pitch, time, source, velocity = 100) {
    if (!active || dialog.open) return
    const stamp = normalizedTime(time)
    if (active === 'drums') window.airDrums?.sound(pitch, velocity, stamp)
    if (active === 'keyboard' && source === 'midi' && !nextChord.length) {
      keyboardWindow(Array.from(held.values(), (n) => ({ n })))
    }
    flashes.set(pitch, { time: performance.now(), velocity })
    updatePressed(pitch)
    if (typeof bandStrike === 'function') return bandStrike(pitch, stamp, source)
  }

  function releases(collection, key) {
    const pitch = collection.get(key)
    if (collection.delete(key)) updatePressed(pitch)
  }

  function clearMidi(channel) {
    const clearAll = channel === undefined
    for (const collection of [held, sustained]) {
      for (const id of collection.keys()) {
        if (clearAll || id >> 7 === channel) releases(collection, id)
      }
    }
    if (clearAll) pedalChannels.clear()
    else pedalChannels.delete(channel)
  }

  function clearControls() {
    physicalKeys.clear()
    touches.clear()
    clearMidi()
    flashes.clear()
    for (const button of buttons.values()) button.classList.remove('is-pressed', 'is-flashed')
    strikeRevision++
  }

  function reset() {
    window.airDrums?.resetMotion()
    clearControls()
    previousTargets = new Set()
    for (const button of buttons.values()) button.classList.remove('is-target')
    lastPaint = ''
  }

  function keyboardLayout() {
    const whiteCount = Array.from({ length: end - start + 1 }, (_, index) => start + index).filter(
      (pitch) => !isBlack(pitch),
    ).length
    let whites = 0
    return Array.from({ length: end - start + 1 }, (_, index) => {
      const pitch = start + index
      const black = isBlack(pitch)
      const width = black ? 0.62 : 1
      const left = black ? whites - width / 2 : whites++
      return { pitch, black, x: left / whiteCount, width: width / whiteCount, key: pianoKeys[index] }
    })
  }

  function makePad(name, key, pitch) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'band-midi-pad'
    button.dataset.pitch = pitch
    button.setAttribute('aria-label', key ? name + ', computer key ' + key : name)
    if (key) button.setAttribute('aria-keyshortcuts', key)
    const title = document.createElement('span')
    title.textContent = name
    button.append(title)
    if (key) {
      const cap = document.createElement('kbd')
      cap.textContent = key
      button.append(cap)
    }
    buttons.set(pitch, button)
    if (key) keySlots.set(key, pitch)
    return button
  }

  function buildPads() {
    buttons = new Map()
    keySlots = new Map()
    previousTargets = new Set()
    if (active === 'keyboard') {
      const layout = keyboardLayout()
      pads.replaceChildren(
        ...layout.map(({ pitch, black, x, width, key }) => {
          const button = makePad(pitchName(pitch), key, pitch)
          button.classList.toggle('is-black', black)
          button.classList.toggle('is-pressed', isHeld(pitch))
          button.style.setProperty('--key-x', x * 100 + '%')
          button.style.setProperty('--key-width', width * 100 + '%')
          return button
        }),
      )
      rangeLabel.textContent = pitchName(start) + '–' + pitchName(end)
      downOctave.disabled = start === 0
      upOctave.disabled = start === 120
    } else {
      pads.replaceChildren(
        ...kit.map(({ pitch, key, name, color, shape }) => {
          const button = makePad(name, key, pitch)
          button.dataset.shape = shape
          button.style.setProperty('--pad-color', color)
          const face = document.createElement('span')
          face.className = 'band-midi-pad-face'
          face.setAttribute('aria-hidden', 'true')
          button.prepend(face)
          return button
        }),
      )
    }
    lastPaint = ''
  }

  function keyboardWindow(targets) {
    const pitches = targets.map((note) => note.n).filter(validPitch)
    if (!pitches.length || !follow || active !== 'keyboard') return
    const low = Math.min(...pitches)
    const high = Math.max(...pitches)
    if (low >= start && high <= end && (high - low > 12 || end - start <= 12)) return
    start = Math.floor(low / 12) * 12
    end = Math.min(127, Math.max(start + 12, Math.ceil(high / 12) * 12))
    buildPads()
  }

  function setFollow(enabled) {
    follow = enabled
    followButton.setAttribute('aria-pressed', enabled)
  }

  range.addEventListener('click', (event) => {
    const step = Number(event.target.dataset.octave)
    if (step) {
      setFollow(false)
      start = Math.max(0, Math.min(120, start + step * 12))
      end = Math.min(127, start + 12)
      buildPads()
    } else if (event.target === followButton) {
      setFollow(!follow)
      keyboardWindow(nextChord)
    }
  })

  function activePad(event) {
    const target = event.target.closest('.band-midi-pad')
    return target && pads.contains(target) ? Number(target.dataset.pitch) : undefined
  }

  pads.addEventListener('pointerdown', (event) => {
    const pitch = activePad(event)
    if (event.button !== 0 || pitch === undefined) return
    event.preventDefault()
    pads.setPointerCapture(event.pointerId)
    if (active === 'keyboard') touches.set(event.pointerId, pitch)
    attack(pitch, event.timeStamp, 'touch')
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    pads.addEventListener(type, (event) => releases(touches, event.pointerId))
  }
  pads.addEventListener('click', (event) => {
    const pitch = activePad(event)
    if (event.detail === 0 && pitch !== undefined) attack(pitch, event.timeStamp, 'touch')
  })

  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !active ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector('dialog[open]') ||
        event.target.closest?.('input, select, textarea, [contenteditable="true"]')
      )
        return
      const key = event.key.toUpperCase()
      const pitch = keySlots.get(key)
      if (pitch === undefined) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const id = event.code || key
      if (event.repeat || physicalKeys.has(id)) return
      physicalKeys.set(id, pitch)
      attack(pitch, event.timeStamp, 'keys')
    },
    true,
  )
  window.addEventListener(
    'keyup',
    (event) => releases(physicalKeys, event.code || event.key.toUpperCase()),
    true,
  )
  window.addEventListener('blur', clearControls)
  window.addEventListener('pagehide', () => {
    clearControls()
    detachPort()
  })
  window.addEventListener('pageshow', () => {
    if (active && access) refreshPorts()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearControls()
  })

  function updatePads(targets, now) {
    for (const pitch of previousTargets) {
      if (!targets.has(pitch)) buttons.get(pitch)?.classList.remove('is-target')
    }
    for (const pitch of targets) {
      if (!previousTargets.has(pitch)) buttons.get(pitch)?.classList.add('is-target')
    }
    previousTargets = targets
    for (const [pitch, flash] of flashes) {
      const fresh = now - flash.time < 170
      const button = buttons.get(pitch)
      if (button && fresh) {
        button.style.setProperty('--strike-strength', 0.4 + (0.6 * flash.velocity) / 127)
      }
      button?.classList.toggle('is-flashed', fresh)
      if (!fresh) flashes.delete(pitch)
    }
  }

  function fitRoll() {
    const rect = roll.getBoundingClientRect()
    const density = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(rect.width * density)
    const height = Math.round(rect.height * density)
    if (!width || !height) return null
    if (roll.width !== width || roll.height !== height) {
      roll.width = width
      roll.height = height
      lastPaint = ''
    }
    context.setTransform(density, 0, 0, density, 0, 0)
    return rect
  }

  function columnLayout() {
    if (active === 'keyboard') {
      return new Map(
        keyboardLayout().map(({ pitch, x, width, black }) => [
          pitch,
          { x, width, color: black ? '#b5a2ff' : '#69e9ce', black },
        ]),
      )
    }
    return new Map(
      kit.map(({ pitch, color }, index) => [
        pitch,
        { x: index / kit.length, width: 1 / kit.length, color },
      ]),
    )
  }

  function durationOf(note) {
    return Number.isFinite(note.length) && note.length > 0 ? note.length : 0.1
  }

  function paintNotes(t, notes, index, width, height) {
    const lookAhead = 2.9
    const hitLine = height - 3
    const columns = columnLayout()
    context.clearRect(0, 0, width, height)
    for (const { x, width: lane, black } of columns.values()) {
      context.fillStyle = black ? '#b5a2ff15' : '#ecedfc08'
      context.fillRect(x * width, 0, lane * width - 1, hitLine)
    }
    for (let line = 1; line < 7; line++) {
      const y = Math.round((line * hitLine) / 7)
      context.fillStyle = '#e7e4fa12'
      context.fillRect(0, y, width, 1)
    }
    const keyboard = active === 'keyboard'
    let first = Math.min(index, notes.length)
    while (first > 0 && (keyboard ? latestEnds[first - 1] > t : notes[first - 1].t > t - 0.22)) first--
    // Upcoming bars brighten near the hit line. Existing notes retain their trailing length.
    for (let i = first; i < notes.length && notes[i].t < t + lookAhead; i++) {
      for (const note of members(notes[i])) {
        const column = columns.get(keyboard ? note.n : drumPitch(note.n))
        if (!column) continue
        const onsetY = hitLine - ((notes[i].t - t) / lookAhead) * hitLine
        const seconds = keyboard ? durationOf(note) : 0.11
        const bottom = Math.min(hitLine, onsetY)
        const top = Math.max(0, onsetY - Math.max(9, (seconds / lookAhead) * hitLine))
        if (bottom <= top) continue
        const inset = Math.max(2, column.width * width * 0.12)
        const barWidth = Math.max(2, column.width * width - inset * 2)
        context.fillStyle = column.color
        context.globalAlpha = i < index ? 0.35 : 0.95
        context.beginPath()
        context.roundRect(
          column.x * width + inset,
          top,
          barWidth,
          bottom - top,
          Math.min(6, barWidth / 2),
        )
        context.fill()
        if (top + 3 < bottom && barWidth > 5) {
          context.fillStyle = '#f5f3ff75'
          context.fillRect(column.x * width + inset + 3, Math.max(top + 3, bottom - 3), barWidth - 6, 1)
        }
      }
    }
    context.globalAlpha = 1
    if (!keyboard && width <= 450 && height >= 45) {
      const labels = ['CH', 'OH', 'SN', 'KD', 'LT', 'MT', 'HT', 'CR', 'RD']
      context.textAlign = 'center'
      context.font = 'bold 9px Manrope, sans-serif'
      for (const [index, pad] of kit.entries()) {
        context.fillStyle = pad.color
        context.fillText(labels[index], ((index + 0.5) * width) / kit.length, 13)
      }
    }
    context.fillStyle = keyboard ? '#82f2e3' : '#ffc88a'
    context.fillRect(0, hitLine, width, 2)
  }

  function draw(t, notes, index, now, running) {
    if (!active || surface.hidden) return
    if (chart !== notes) {
      chart = notes
      lastCue = lastPaint = ''
      let last = 0
      latestEnds =
        active === 'keyboard'
          ? notes.map((group) => {
              for (const note of members(group)) last = Math.max(last, group.t + durationOf(note))
              return last
            })
          : []
    }
    const next = notes[index]
    nextChord = members(next)
    keyboardWindow(nextChord)
    const current = label(next)
    const description = current || (notes.length ? 'No upcoming notes' : 'Free practice')
    if (description !== lastCue) {
      cue.textContent = description
      lastCue = description
    }
    const targetPitches = new Set()
    if (next && (Math.abs(next.t - t) < 0.24 || !running)) {
      for (const note of nextChord) {
        targetPitches.add(active === 'keyboard' ? note.n : drumPitch(note.n))
      }
    }
    updatePads(targetPitches, now)
    if (active === 'drums' && window.airDrums?.live())
      return window.airDrums.draw(t, notes, index, now, running)
    if (!context) return
    const rect = fitRoll()
    const paintKey = [t, index, strikeRevision].join('/')
    if (rect && paintKey !== lastPaint) {
      paintNotes(t, notes, index, rect.width, rect.height)
      lastPaint = paintKey
    }
  }

  function mappingFor(deviceId) {
    if (!mappings.has(deviceId)) {
      const saved = readStorage('rush:band:drum-map:' + deviceId)
      const mapping = new Map()
      if (saved && typeof saved === 'object') {
        for (const pad of kit) {
          const pitch = saved[pad.pitch]
          if (validPitch(pitch) && !Array.from(mapping.values()).includes(pitch))
            mapping.set(pad.pitch, pitch)
        }
      }
      mappings.set(deviceId, mapping)
    }
    return mappings.get(deviceId)
  }

  function drumInput(pitch) {
    const mapping = mappingFor(port.id)
    for (const [role, learned] of mapping) {
      if (learned === pitch) return role
    }
    const role = drumPitch(pitch)
    return mapping.has(role) ? undefined : role
  }

  function renderMappings() {
    const mapping = port ? mappingFor(port.id) : new Map()
    for (const button of mapButtons.children) {
      const pitch = Number(button.dataset.pitch)
      const pad = gmRoles.get(pitch)
      const assigned = mapping.get(pitch)
      const available = pad.gm.filter((input) => !Array.from(mapping.values()).includes(input))
      button.disabled = !port
      button.setAttribute('aria-pressed', pitch === learning)
      button.querySelector('small').textContent =
        assigned === undefined
          ? available.length
            ? 'GM ' + available.join(' / ')
            : 'Unmapped'
          : 'MIDI ' + assigned
    }
    defaultsButton.disabled = !port || !mapping.size
  }

  for (const pad of kit) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.pitch = pad.pitch
    button.textContent = pad.name
    button.append(document.createElement('small'))
    button.addEventListener('click', () => {
      if (!port) return
      learning = learning === pad.pitch ? null : pad.pitch
      status.textContent =
        learning === null
          ? 'Play a pad to test your mapping.'
          : 'Strike a MIDI pad for ' + pad.name + '.'
      renderMappings()
    })
    mapButtons.append(button)
  }

  defaultsButton.addEventListener('click', () => {
    if (!port) return
    mappingFor(port.id).clear()
    writeStorage('rush:band:drum-map:' + port.id, {})
    learning = null
    status.textContent = 'Default drum mapping restored.'
    renderMappings()
  })

  function midiTime(event) {
    return normalizedTime(event.receivedTime ?? event.timeStamp)
  }

  function receive(event) {
    if (!active || !port || document.hidden) return
    const [statusByte, pitch, velocity] = event.data || []
    const type = statusByte & 0xf0
    const channel = statusByte & 15
    const id = (channel << 7) + pitch
    const on = type === 0x90 && velocity > 0
    const off = type === 0x80 || (type === 0x90 && velocity === 0)
    if (dialog.open) {
      if (!on || !validPitch(pitch)) return
      if (active === 'drums' && learning !== null) {
        const mapping = mappingFor(port.id)
        for (const [role, learned] of mapping) {
          if (learned === pitch) mapping.delete(role)
        }
        const label = gmRoles.get(learning).name
        mapping.set(learning, pitch)
        writeStorage('rush:band:drum-map:' + port.id, Object.fromEntries(mapping))
        learning = null
        renderMappings()
        status.textContent = label + ' mapped to MIDI ' + pitch + '.'
      } else {
        status.textContent =
          active === 'keyboard'
            ? pitchName(pitch) + ' · velocity ' + velocity
            : (gmRoles.get(drumInput(pitch))?.name || 'Unmapped pad') + ' · MIDI ' + pitch
      }
      return
    }
    if (active === 'drums') {
      if (on && validPitch(pitch)) {
        const role = drumInput(pitch)
        if (role !== undefined) attack(role, midiTime(event), 'midi', velocity)
      }
      return
    }
    if ((on || off) && !validPitch(pitch)) return
    if (on) {
      held.set(id, pitch)
      sustained.delete(id)
      attack(pitch, midiTime(event), 'midi', velocity)
    } else if (off) {
      if (held.has(id) && pedalChannels.has(channel)) sustained.set(id, pitch)
      releases(held, id)
    } else if (type === 0xb0 && pitch === 64) {
      if (velocity >= 64) {
        pedalChannels.add(channel)
      } else {
        pedalChannels.delete(channel)
        for (const key of sustained.keys()) {
          if (key >> 7 === channel) releases(sustained, key)
        }
      }
    } else if (type === 0xb0 && (pitch === 120 || pitch === 123)) {
      clearMidi(channel)
    }
  }

  function detachPort() {
    if (!port) return
    const previous = port
    port = undefined
    previous.onmidimessage = null
    clearMidi()
    previous.close?.()?.catch(() => {})
  }

  function refreshPorts() {
    if (!active || !access) return
    const connected = Array.from(access.inputs.values()).filter((device) => device.state === 'connected')
    if (preferred === undefined && connected.length) preferred = connected[0].id
    const selected = connected.find((device) => device.id === preferred)
    if (selected !== port) {
      detachPort()
      if (selected) {
        port = selected
        port.onmidimessage = receive
      }
    }
    const options = [
      new Option('Off', ''),
      ...connected.map((device) => new Option(device.name || device.id, device.id)),
    ]
    if (preferred && !selected) {
      const disconnected = new Option('Selected device disconnected', preferred)
      disconnected.dataset.disconnected = 'true'
      options.push(disconnected)
    }
    ports.replaceChildren(...options)
    ports.value = selected?.id || preferred || ''
    ports.disabled = false
    connectButton.hidden = true
    learning = null
    renderMappings()
    if (selected) status.textContent = 'Connected. Play your device to test the input.'
    else
      status.textContent = preferred
        ? 'Selected device disconnected. Reconnect it or choose another input. Touch and computer keys are available.'
        : 'Choose an input or play with touch and computer keys.'
  }

  ports.addEventListener('change', () => {
    preferred = ports.value
    writeStorage('rush:band:midi-port', preferred)
    refreshPorts()
  })

  async function connect() {
    if (access || accessRequest) return
    if (!navigator.requestMIDIAccess) {
      status.textContent = 'Web MIDI is unavailable here. You can play with touch or computer keys.'
      return
    }
    connectButton.disabled = true
    status.textContent = 'Requesting MIDI access…'
    try {
      accessRequest = navigator.requestMIDIAccess({ sysex: false })
      access = await accessRequest
      access.onstatechange = (event) => {
        // Opening and closing the port also fire statechange. Refresh when the device list changes.
        if (event.port?.type !== 'input') return
        const option = Array.from(ports.options).find((item) => item.value === event.port.id)
        const listedAsConnected = !!option && !option.dataset.disconnected
        if (listedAsConnected !== (event.port.state === 'connected')) refreshPorts()
      }
      refreshPorts()
    } catch {
      status.textContent =
        'MIDI access was unavailable. Check browser permissions, or play with touch and computer keys.'
    } finally {
      accessRequest = undefined
      connectButton.disabled = false
    }
  }

  connectButton.addEventListener('click', connect)
  dialog.addEventListener('close', () => {
    learning = null
  })

  function setup() {
    if (!active || dialog.open) return
    reset()
    dialogTitle.textContent = active === 'keyboard' ? 'Keyboard MIDI' : 'Drum MIDI'
    controls.hidden = active !== 'drums'
    status.textContent = 'Use touch or the keys shown on the pads, or enable MIDI for a controller.'
    if (access) refreshPorts()
    else renderMappings()
    dialog.showModal()
  }

  function switchTo(instrument) {
    const next = ['keyboard', 'drums'].includes(instrument) ? instrument : ''
    if (active === next) return
    reset()
    if (dialog.open) dialog.close()
    active = next
    surface.hidden = !active
    if (!active) {
      delete stage.dataset.midiInstrument
      detachPort()
      return
    }
    stage.dataset.midiInstrument = active
    surface.dataset.instrument = active
    heading.textContent = active === 'keyboard' ? 'Keyboard' : 'Drum kit'
    range.hidden = active !== 'keyboard'
    start = 60
    end = 72
    chart = undefined
    setFollow(true)
    lastCue = ''
    nextChord = []
    cue.textContent = ''
    buildPads()
    if (access) refreshPorts()
  }

  window.bandMidi = { switchTo, draw, reset, setup, label, drumPitch, attack }
})()
