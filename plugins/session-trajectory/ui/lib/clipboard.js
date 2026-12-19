// Copy text from the renderer: the async clipboard when the window exposes it,
// a hidden textarea and execCommand otherwise.

export async function writeClipboard(text, doc = globalThis.document) {
  const clipboard = globalThis.navigator?.clipboard
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text)
      return
    } catch { /* fall through to the textarea */ }
  }
  if (!doc || typeof doc.createElement !== 'function' || !doc.body) throw new Error('No clipboard is available')
  const area = doc.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  doc.body.appendChild(area)
  let copied = false
  try {
    area.select()
    copied = typeof doc.execCommand === 'function' && doc.execCommand('copy')
  } finally {
    area.remove()
  }
  if (!copied) throw new Error('The window refused the copy')
}
