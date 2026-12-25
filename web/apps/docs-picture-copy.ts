/** What GenOffice's main process does to copy one picture, with the browser's clipboard. */
import { validCopyImageDataUrl } from '../../apps/docs/src/main/copy-image-guard'
import { blobUrl, loadedMedia } from '../runtime/electron-renderer'

/** Reads at once: the clipboard of a copy or cut event is closed when the event ends. */
function dataUrlOf(blob: string): string {
  const request = new XMLHttpRequest()
  request.open('GET', blob, false)
  request.overrideMimeType('text/plain; charset=x-user-defined')
  request.send()
  const text = request.responseText
  const bytes = new Uint8Array(text.length)
  for (let at = 0; at < bytes.length; at++) bytes[at] = text.charCodeAt(at)
  let binary = ''
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return `data:${request.getResponseHeader('Content-Type')};base64,${btoa(binary)}`
}

function pictureHtml(url: string, meta: string): string {
  const img = document.implementation.createHTMLDocument().createElement('img')
  img.setAttribute('src', url.startsWith('blob:') ? dataUrlOf(url) : url)
  img.setAttribute('data-image-meta', meta)
  return img.outerHTML
}

/** Works for a few seconds after a key press or a click, also where `navigator.clipboard` is missing. */
function copyAfterEvent(html: string): boolean {
  let copied = false
  const write = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData!.setData('text/html', html)
    copied = true
  }
  window.addEventListener('copy', write, { capture: true })
  try {
    return document.execCommand('copy') && copied
  } finally {
    window.removeEventListener('copy', write, { capture: true })
  }
}

let current: ClipboardEvent | null = null
for (const type of ['copy', 'cut'] as const)
  window.addEventListener(type, (event) => (current = event), { capture: true })

/** GenOffice cuts the picture once this answers yes, and copies it as HTML when there is no answer. */
export function copyPicture(source: string, meta: string): Promise<boolean> | undefined {
  if (!current?.clipboardData || !validCopyImageDataUrl(source)) return undefined
  const url = source.startsWith('data:') ? source : loadedMedia.get(source)
  if (url) {
    current.clipboardData.setData('text/html', pictureHtml(url, meta))
    return Promise.resolve(true)
  }
  return blobUrl(source).then(
    (loaded) => loaded.startsWith('blob:') && copyAfterEvent(pictureHtml(loaded, meta)),
  )
}
