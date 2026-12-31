const icon = (name) =>
  '<svg class="icon" aria-hidden="true"><use href="studio/icons.svg#i-' + name + '"/></svg>'
document.querySelectorAll('[data-icon]').forEach((el) => {
  el.outerHTML = icon(el.dataset.icon)
})
const parts = [
  [
    'guitar',
    'Guitar',
    'Play the estimated lead line on guitar or tap the six strings.',
    'studio/preview/guitar.mp3',
  ],
  [
    'bass',
    'Bass',
    'Play the estimated bass line on four strings or use A S D F.',
    'studio/preview/bass.mp3',
  ],
  [
    'keyboard',
    'Keyboard',
    'Play the guitar melody on keys. The original piano is nearly silent.',
    'studio/preview/guitar.mp3',
  ],
  [
    'drums',
    'Drums',
    'Follow a simplified beat on kick, snare and hi-hat with MIDI, keys or touch.',
    'studio/preview/drums.mp3',
  ],
  [
    'vocals',
    'Vocals',
    'Sing the estimated lead into your mic or follow along in Watch.',
    'studio/preview/vocals.mp3',
  ],
]
const audition = document.getElementById('audition')
let preview = null,
  selected
// Compare the same twelve seconds of the chorus across instruments.

function previewState(on, message) {
  audition.setAttribute('aria-pressed', String(on))
  const name = selected[0] === 'keyboard' ? 'guitar guide' : selected[1].toLowerCase()
  audition.querySelector('span').textContent = message || (on ? 'Stop ' : 'Preview ') + name
}
function stopPreview() {
  if (preview) {
    const old = preview
    preview = null
    old.pause()
    old.removeAttribute('src')
    old.load()
  }
  previewState(false)
}
async function listenToPart() {
  stopPreview()
  const clip = (preview = new Audio())
  clip.src = selected[3]
  clip.volume = 0.85
  previewState(true)

  clip.onended = () => {
    if (clip === preview) stopPreview()
  }
  try {
    await clip.play()
  } catch {
    if (clip !== preview) return
    stopPreview()
    previewState(false, 'Retry preview')
  }
}
audition.onclick = () => (preview ? stopPreview() : listenToPart())
window.addEventListener('pagehide', stopPreview)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPreview()
})
const floor = document.getElementById('parts')
parts.forEach(([id, name], i) => {
  const button = document.createElement('button')
  button.className = 'part'
  button.type = 'button'
  button.style.setProperty('--slice', i * 25 + '%')
  button.innerHTML =
    '<span class="photo" aria-hidden="true"></span><span class="check">' +
    icon('check') +
    '</span><span class="part-name">' +
    name +
    '</span>'
  button.addEventListener('click', () => select(id))
  button.onkeydown = (event) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return
    event.preventDefault()
    const next = (i + (event.key === 'ArrowRight' ? 1 : -1) + parts.length) % parts.length
    floor.children[next].focus()
    select(parts[next][0])
  }
  floor.append(button)
})
function select(id) {
  const url = new URL(location.href)
  if (url.searchParams.get('instrument') !== id) {
    if (id === 'guitar') url.searchParams.delete('instrument')
    else url.searchParams.set('instrument', id)
    history.replaceState(null, '', url)
  }
  const index = parts.findIndex((p) => p[0] === id)
  const part = parts[index]
  const changed = selected !== part
  selected = part
  if (changed && preview) listenToPart()
  else previewState(!!preview)
  ;[...floor.children].forEach((el, i) => el.setAttribute('aria-pressed', String(i === index)))
  document.getElementById('selected-title').textContent = part[1]
  document.getElementById('description').textContent = part[2]
  document.getElementById('air-link').hidden = id !== 'drums'
  let progress = 'New part'
  try {
    const value = JSON.parse(localStorage.getItem('rush:pilot:' + id))
    if (value && (value.mastered || value.best))
      progress = `${Number(value.mastered) || 0} of ${Number(value.count) || 0} mastered · Best ${Number(value.best) || 0}`
  } catch (e) {}
  document.getElementById('progress').textContent = progress
  const base = 'highway.html?instrument=' + encodeURIComponent(id)
  for (const [element, query] of Object.entries({
    play: '&mode=perform',
    watch: '&mode=watch',
    learn: '&mode=learn',
    practice: '&mode=learn&panel=sections',
    library: '&mode=learn&panel=library',
    history: '&mode=learn&panel=progress',
  }))
    document.getElementById(element).href = base + query
}
function refreshSelection() {
  const id = new URLSearchParams(location.search).get('instrument')
  select(parts.some((part) => part[0] === id) ? id : 'guitar')
}
refreshSelection()
window.addEventListener('pageshow', refreshSelection)
