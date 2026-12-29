import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { validCopyImageDataUrl } from '../../apps/docs/src/main/copy-image-guard'
import {
  asPng,
  blobOfDataUrl,
  completeLater,
  contentsOfEvent,
  copyAtOnce,
  dataUrlOf,
  isOnePicture,
  isTextTarget,
  parse,
  pasteEvent,
  pictureIn,
  addressesOfThisDocument,
  watchForNewerCopy,
  type Contents,
} from '../runtime/clipboard'
import { blobUrl, loadedMedia } from '../runtime/electron-renderer'

const MARK = 'data-clara-picture'
const ADDRESS = 'data-clara-address'
const MOST_PICTURE_BYTES = 50_000_000

/** Reads at once: the clipboard of a copy or cut event is closed when the event ends. */
function dataUrlNow(blob: string): string {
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

function pictureHtml(url: string, meta: string, mark: string): string {
  const img = document.implementation.createHTMLDocument().createElement('img')
  img.setAttribute(MARK, mark)
  img.setAttribute('src', url.startsWith('blob:') ? dataUrlNow(url) : url)
  img.setAttribute('data-image-meta', meta)
  return img.outerHTML
}

const bytesAt = async (url: string): Promise<Blob> =>
  url.startsWith('data:') ? blobOfDataUrl(url) : (await fetch(url)).blob()

async function addBitmap(url: string, html: string, mark: string): Promise<void> {
  const write = completeLater(mark)
  const png = await bytesAt(url)
    .then(asPng)
    .catch(() => null)
  if (png) await write({ html, png })
}

let current: ClipboardEvent | null = null
for (const type of ['copy', 'cut'] as const)
  window.addEventListener(type, (event) => (current = event), { capture: true })

/** GenOffice cuts the picture once this answers yes, and copies it as HTML when there is no answer. */
export function copyPicture(source: string, meta: string): Promise<boolean> | undefined {
  if (!current?.clipboardData || !validCopyImageDataUrl(source)) return undefined
  const mark = crypto.randomUUID()
  const url = source.startsWith('data:') ? source : loadedMedia.get(source)
  if (url) {
    const html = pictureHtml(url, meta, mark)
    current.clipboardData.setData('text/html', html)
    void addBitmap(url, html, mark)
    return Promise.resolve(true)
  }
  const isOvertaken = watchForNewerCopy()
  return blobUrl(source).then((loaded) => {
    if (!loaded.startsWith('blob:') || isOvertaken()) return false
    const html = pictureHtml(loaded, meta, mark)
    if (!copyAtOnce(html)) return false
    void addBitmap(loaded, html, mark)
    return true
  })
}

/** GenOffice copies a passage with the addresses of its pictures. No other tab or application can open those. */
async function carryPictures(html: string, text: string): Promise<void> {
  const document = parse(html)
  const pictures = [...document.querySelectorAll('img')].filter((picture) =>
    picture.getAttribute('src')?.startsWith(`${LAZY_MEDIA_SCHEME}:`),
  )
  const addresses = [...new Set(pictures.map((picture) => picture.getAttribute('src')!))]
  if (!addresses.length) return
  addresses.forEach((address) => addressesOfThisDocument.add(address))
  const write = completeLater(addresses[0]!)

  const urls = new Map<string, string>()
  let size = 0
  for (const address of addresses) {
    const loaded = await blobUrl(address)
    if (!loaded.startsWith('blob:')) continue
    const bytes = await bytesAt(loaded)
    size += bytes.size
    if (size > MOST_PICTURE_BYTES) return
    urls.set(address, await dataUrlOf(bytes))
  }
  for (const picture of pictures) {
    const address = picture.getAttribute('src')!
    const url = urls.get(address)
    if (!url) continue
    picture.setAttribute(ADDRESS, address)
    picture.setAttribute('src', url)
  }
  await write({ html: document.body.innerHTML, text })
}

/** A picture that Word copied has its size and its place in the HTML, which the bitmap beside it lacks. */
export function forWord(contents: Contents): Contents {
  if (isOnePicture(contents)) return { ...contents, html: '', text: '' }
  const { html, image } = contents
  // GenOffice shows a picture that comes in HTML into an empty paragraph, and leaves it out of the saved file.
  const picture = html.includes(' data-image-meta=') ? null : pictureIn(html)
  if (picture) return { html: '', text: '', image: image ?? picture }
  if (!html.includes(` ${ADDRESS}=`) && !(image && html.includes(' data-image-meta=')))
    return contents
  const { body } = parse(html)
  for (const picture of body.querySelectorAll(`img[${ADDRESS}]`)) {
    const address = picture.getAttribute(ADDRESS)!
    picture.removeAttribute(ADDRESS)
    if (addressesOfThisDocument.has(address)) picture.setAttribute('src', address)
  }
  return { ...contents, html: body.innerHTML, image: null }
}

export function connectDocsClipboard(): void {
  for (const type of ['copy', 'cut'] as const)
    window.addEventListener(type, ({ clipboardData }) => {
      const html = clipboardData?.getData('text/html') ?? ''
      if (html.includes(`${LAZY_MEDIA_SCHEME}:`))
        void carryPictures(html, clipboardData!.getData('text/plain'))
    })
  window.addEventListener(
    'paste',
    (event) => {
      if (!isTextTarget(event.target)) return
      const contents = contentsOfEvent(event)
      const prepared = forWord(contents)
      if (prepared === contents) return
      event.preventDefault()
      event.stopImmediatePropagation()
      event.target!.dispatchEvent(pasteEvent(prepared))
    },
    { capture: true },
  )
}
