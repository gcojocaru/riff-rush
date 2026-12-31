const sky = document.getElementById('sky')
new ResizeObserver(() => landscape(sky)).observe(sky)
const parts = [
  [
    'guitar',
    'Guitar',
    'Play the estimated lead line with a guitar, or tap the six strings.',
    'Estimated',
  ],
  [
    'bass',
    'Bass',
    'Plug in a four-string bass or use A S D F to follow the estimated bass line.',
    'Estimated',
  ],
  [
    'keyboard',
    'Keyboard',
    'Play the estimated guitar melody on keys. Choose Guitar guide to hear it. The piano track is nearly silent.',
    'Adapted',
  ],
  [
    'drums',
    'Drums',
    'Play kick, snare and hi-hat with MIDI, touch or computer keys. The beat is an estimate.',
    'Simplified',
  ],
  [
    'vocals',
    'Vocals',
    'Sing the estimated lead line with a mic and headphones. Choose Watch to follow without a mic.',
    'Estimated',
  ],
]
const floor = document.getElementById('parts')
parts.forEach(([id, name, description, status], i) => {
  const button = document.createElement('button')
  button.className = 'part'
  button.type = 'button'
  button.innerHTML = `<span class="art art-${id}" aria-hidden="true">${art(id)}</span><span class="part-name">${name}</span><small>${status}</small>`
  button.addEventListener('click', () => select(id))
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
  ;[...floor.children].forEach((el, i) => el.setAttribute('aria-pressed', String(i === index)))
  document.getElementById('selected-title').textContent = part[1]
  document.getElementById('description').textContent = part[2]
  let progress = 'No saved progress yet'
  try {
    const value = JSON.parse(localStorage.getItem('rush:pilot:' + id))
    if (value)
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
