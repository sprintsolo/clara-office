import { showMessage, type MessageOptions } from './dialog'
import { ipcRenderer } from './electron-renderer'
import { inChosenLanguage, language, onMac } from './language'

const PASTE_KEY = onMac ? '⌘V' : 'Ctrl+V'
const MESSAGES = {
  en: {
    refused: {
      message: 'The clipboard could not be read',
      detail: `The browser did not allow it. Paste with ${PASTE_KEY}, or allow this site to read the clipboard in the site settings of the browser.`,
    },
    notCopied: {
      message: 'Nothing was copied',
      detail:
        'The browser did not let the page write to the clipboard. Click in the page and copy again.',
    },
    pictureLeftOut: {
      message: 'A picture was left out',
      detail:
        'What was copied has only the web address of the picture, and this page loads nothing from other sites. Copy the picture itself and paste it, or save it and insert the file.',
    },
    tooLarge: {
      message: 'The copy is too large for another tab',
      detail: 'Copy fewer slides or objects at a time, or save the file and use Reuse Slides.',
    },
    unreadable: {
      message: 'The copied slides or objects could not be read',
      detail:
        'The clipboard holds a copy that is damaged or that another version made. Copy again.',
    },
  },
  ko: {
    refused: {
      message: '클립보드를 읽지 못했습니다',
      detail: `브라우저가 허용하지 않았습니다. ${PASTE_KEY}로 붙여 넣거나, 브라우저의 사이트 설정에서 이 사이트의 클립보드 읽기를 허용하세요.`,
    },
    notCopied: {
      message: '복사하지 못했습니다',
      detail: '브라우저가 클립보드에 쓰는 것을 막았습니다. 페이지를 한 번 누른 뒤 다시 복사하세요.',
    },
    pictureLeftOut: {
      message: '그림을 빼고 붙여 넣었습니다',
      detail:
        '복사한 내용에 그림의 웹 주소만 있습니다. 이 페이지는 다른 사이트에서 아무것도 불러오지 않습니다. 그림 자체를 복사해 붙여 넣거나, 파일로 저장한 뒤 삽입하세요.',
    },
    tooLarge: {
      message: '다른 탭에 붙여 넣기에는 너무 큽니다',
      detail:
        '슬라이드나 개체를 나눠서 복사하거나, 파일로 저장한 뒤 슬라이드 다시 사용으로 가져오세요.',
    },
    unreadable: {
      message: '복사한 슬라이드나 개체를 읽지 못했습니다',
      detail: '클립보드의 내용이 손상되었거나 다른 버전에서 복사한 것입니다. 다시 복사하세요.',
    },
  },
} satisfies Record<string, Record<string, MessageOptions>>
const messages = inChosenLanguage(MESSAGES)

const shown = new Set<keyof typeof messages>()
export function say(what: keyof typeof messages): void {
  if (shown.has(what)) return
  shown.add(what)
  // The dialog takes the focus, and without the focus the Excel editor ignores the paste that is under way.
  const buttons = language.startsWith('ko') ? ['확인'] : ['OK']
  setTimeout(
    () => void showMessage({ ...messages[what], buttons }).finally(() => shown.delete(what)),
  )
}

export interface Contents {
  html: string
  text: string
  image: Blob | null
}
const NOTHING: Contents = { html: '', text: '', image: null }

const browserRead = navigator.clipboard?.read?.bind(navigator.clipboard) as
  ((formats?: { unsanitized: string[] }) => Promise<ClipboardItems>) | undefined

/** Chrome drops `<meta>` and `<style>` from HTML unless it is asked not to. Other browsers refuse the question. */
async function readUnchanged(read: NonNullable<typeof browserRead>): Promise<ClipboardItems> {
  try {
    return await read({ unsanitized: ['text/html'] })
  } catch (error) {
    const isUnknownOption =
      error instanceof TypeError ||
      (error instanceof DOMException && error.name === 'NotSupportedError')
    if (!isUnknownOption) throw error
    return read()
  }
}

async function readItems(): Promise<ClipboardItems | null> {
  try {
    if (!browserRead) throw new Error('this page has no clipboard')
    return await readUnchanged(browserRead)
  } catch {
    say('refused')
    return null
  }
}

async function contentsOf(items: ClipboardItems): Promise<Contents> {
  const contents = { ...NOTHING }
  const textOf = async (type: string) => {
    const item = items.find(({ types }) => types.includes(type))
    return item ? (await item.getType(type)).text() : ''
  }
  contents.html = await textOf('text/html')
  contents.text = await textOf('text/plain')
  for (const item of items) {
    const type = item.types.find((each) => each.startsWith('image/'))
    if (type) contents.image ??= await item.getType(type)
  }
  return contents
}

async function readAll(): Promise<{ items: ClipboardItems; contents: Contents } | null> {
  const items = await readItems()
  if (!items) return null
  try {
    return { items, contents: await contentsOf(items) }
  } catch (error) {
    const isChangedMeanwhile = error instanceof DOMException && error.name === 'InvalidStateError'
    if (!isChangedMeanwhile) throw error
    return readAll()
  }
}

export const readClipboard = async (): Promise<Contents | null> =>
  (await readAll())?.contents ?? null

export const contentsOfEvent = ({ clipboardData }: ClipboardEvent): Contents => ({
  html: clipboardData!.getData('text/html'),
  text: clipboardData!.getData('text/plain'),
  image: [...clipboardData!.files].find(({ type }) => type.startsWith('image/')) ?? null,
})

export const mayReadUnasked = async (): Promise<boolean> => {
  try {
    const { state } = await navigator.permissions.query({
      name: 'clipboard-read' as PermissionName,
    })
    return state === 'granted'
  } catch {
    return false
  }
}

/** Without an item, or with an error, the Excel editor pastes its own last copy. */
export function answerEditorsThatRead(
  isPastedAlready: (contents: Contents) => boolean = () => false,
): void {
  if (!browserRead) return
  navigator.clipboard.read = async () => {
    const read = await readAll()
    return read?.items.length && !isPastedAlready(read.contents)
      ? read.items
      : [new ClipboardItem({ 'text/plain': new Blob([], { type: 'text/plain' }) })]
  }
}

const TEXT_FIELD = 'input, textarea, select'
export const isDialogOpen = (): boolean => {
  const root = document.body
  if (!root) return false
  const stack: Element[] = [root]
  while (stack.length > 0) {
    const el = stack.pop()!
    if (el.classList.contains('ProseMirror') || el.classList.contains('page-wrap')) continue
    if (el.tagName === 'DIALOG' && el.matches(':modal')) return true
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
      stack.push(child)
    }
  }
  return false
}

const HIDDEN_FIELD_FOR_INPUT_METHODS = '[data-clara-ime-catcher]'
export const isTextTarget = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  !target.matches(HIDDEN_FIELD_FOR_INPUT_METHODS) &&
  (target.matches(TEXT_FIELD) || (target instanceof HTMLElement && target.isContentEditable))

export function pasteEvent({ html, text, image }: Contents): ClipboardEvent {
  const clipboardData = new DataTransfer()
  if (html) clipboardData.setData('text/html', html)
  if (text) clipboardData.setData('text/plain', text)
  if (image) clipboardData.items.add(new File([image], 'clipboard', { type: image.type }))
  return new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
}

export async function pasteAtFocus(textOnly = false): Promise<void> {
  const target = document.activeElement ?? document.body
  const read = await readClipboard()
  if (!read) return
  const contents = textOnly ? { ...NOTHING, text: read.text } : read
  // Word keeps this for half a second, and the browser's question can take longer.
  if (textOnly) ipcRenderer.emit('docs:paste-plain', {})
  if (target.dispatchEvent(pasteEvent(contents)) && isTextTarget(target)) insertAtCaret(contents)
}

const NO_PART_OF_A_TEXT =
  'style, script, link, iframe, object, embed, img, video, audio, source, svg, math, input'
export function insertAtCaret({ html, text }: Contents): void {
  const { body } = parse(html)
  body.querySelectorAll(NO_PART_OF_A_TEXT).forEach((element) => element.remove())
  for (const element of body.querySelectorAll('*'))
    for (const { name, value } of [...element.attributes])
      if (/^on|^background$/i.test(name) || /url\(/i.test(value)) element.removeAttribute(name)
  // A field of plain text refuses HTML.
  const isInserted = body.innerHTML && document.execCommand('insertHTML', false, body.innerHTML)
  if (!isInserted && text) document.execCommand('insertText', false, text)
}

export const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')

const isAddressOnly = (picture: HTMLImageElement): boolean => {
  const address = picture.getAttribute('src') || picture.srcset
  return address !== '' && !/^(data|blob):/i.test(address)
}

export const addressesOfThisDocument = new Set<string>()

function onlyPictureIn(html: string): HTMLImageElement | null {
  if (!/<img\b/i.test(html)) return null
  const { body } = parse(html)
  const pictures = body.querySelectorAll('img')
  return pictures.length === 1 && !body.textContent!.trim() ? pictures[0]! : null
}

/** What a browser's "Copy Image" gives: the bitmap, and HTML with nothing but the address it came from. */
export function isOnePicture({ html, image }: Contents): boolean {
  const picture = image && onlyPictureIn(html)
  return picture !== null && isAddressOnly(picture)
}

/** Some applications put a picture on the clipboard only inside the HTML. */
export function pictureIn(html: string): Blob | null {
  const url = onlyPictureIn(html)?.getAttribute('src') ?? ''
  return /^data:image\/[\w.+-]+;base64,/.test(url) ? blobOfDataUrl(url) : null
}

export const hasAddressOnly = ({ html }: Contents): boolean =>
  /<img\b/i.test(html) && [...parse(html).querySelectorAll('img')].some(isAddressOnly)

export const addressesLeftOut = new Set<string>()
export function sayIfPicturesAreLeftOut(contents: Contents): void {
  if (!/<img\b/i.test(contents.html) || isOnePicture(contents)) return
  const addresses = [...parse(contents.html).querySelectorAll('img')]
    .filter(isAddressOnly)
    .map((picture) => picture.getAttribute('src') ?? '')
    .filter((address) => !addressesOfThisDocument.has(address))
  if (!addresses.length) return
  addresses.forEach((address) => addressesLeftOut.add(address))
  say('pictureLeftOut')
}

export function watchPastesForPicturesLeftOut(): void {
  window.addEventListener(
    'paste',
    (event) => {
      const isTextOnly = event.target instanceof Element && event.target.matches(TEXT_FIELD)
      if (!isTextOnly) sayIfPicturesAreLeftOut(contentsOfEvent(event))
    },
    { capture: true },
  )
}

/** Works for a few seconds after a key press or a click, also where `navigator.clipboard` is missing. */
export function copyAtOnce(html: string, text = ''): boolean {
  let copied = false
  const write = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData!.setData('text/html', html)
    if (text) event.clipboardData!.setData('text/plain', text)
    copied = true
  }
  window.addEventListener('copy', write, { capture: true })
  try {
    return document.execCommand('copy') && copied
  } finally {
    window.removeEventListener('copy', write, { capture: true })
  }
}

const blobOf = (type: string, data: string) => new Blob([data], { type })
export async function copyHtml(html: string): Promise<boolean> {
  if (copyAtOnce(html)) return true
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': blobOf('text/html', html) })])
    return true
  } catch {
    return false
  }
}

let changes = 0
for (const type of ['copy', 'cut']) window.addEventListener(type, () => void changes++, true)
window.addEventListener('blur', () => void changes++)
for (const name of ['write', 'writeText'] as const) {
  const write = navigator.clipboard?.[name].bind(navigator.clipboard) as
    ((data: never) => Promise<void>) | undefined
  if (write)
    navigator.clipboard[name] = (data: never) => {
      changes++
      return write(data)
    }
}

/** Tells whether the clipboard may hold something newer by now. */
export function watchForNewerCopy(): () => boolean {
  const at = changes
  return () => changes !== at
}

/** Only the asynchronous clipboard takes a picture for other applications. */
export function completeLater(mark: string): (parts: Completion) => Promise<boolean> {
  const isOvertaken = watchForNewerCopy()
  const isStillThere = async () => {
    if (isOvertaken()) return false
    if (!(await mayReadUnasked())) return true
    const [item] = await readUnchanged(browserRead!)
    if (!item?.types.includes('text/html')) return false
    return (await (await item.getType('text/html')).text()).includes(mark) && !isOvertaken()
  }
  return async ({ html, text, png }) => {
    try {
      if (!(await isStillThere())) return false
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blobOf('text/html', html),
          ...(text ? { 'text/plain': blobOf('text/plain', text) } : {}),
          ...(png ? { 'image/png': png } : {}),
        }),
      ])
      return true
    } catch {
      return false
    }
  }
}
interface Completion {
  html: string
  text?: string
  png?: Blob
}

/** A page may put no other kind of bitmap on the clipboard. */
export async function asPng(picture: Blob): Promise<Blob> {
  if (picture.type === 'image/png') return picture
  const bitmap = await createImageBitmap(picture)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/png' })
}

export const dataUrlOf = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error!)
    reader.readAsDataURL(blob)
  })

export function blobOfDataUrl(url: string): Blob {
  const [, type, data] = /^data:([^;,]+);base64,(.*)$/s.exec(url)!
  return new Blob([Uint8Array.from(atob(data!), (char) => char.charCodeAt(0))], { type })
}
