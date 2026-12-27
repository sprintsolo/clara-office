/**
 * GenOffice's PowerPoint editor reads the clipboard of the computer in its main process, whenever it wants to. A page
 * gets the contents with a paste, or on request with the browser's permission, and hands them to the worker first.
 */
import {
  answerEditorsThatRead,
  asPng,
  blobOfDataUrl,
  completeLater,
  contentsOfEvent,
  copyHtml,
  hasAddressOnly,
  insertAtCaret,
  isDialogOpen,
  isTextTarget,
  mayReadUnasked,
  parse,
  pasteAtFocus,
  readClipboard,
  say,
  sayIfPicturesAreLeftOut,
  watchForNewerCopy,
  watchPastesForPicturesLeftOut,
  type Contents,
} from '../runtime/clipboard'
import { ipcRenderer } from '../runtime/electron-renderer'
import { onMac } from '../runtime/language'
import { rangeOfCells } from './clipboard-table'
import { unpack, type Copied } from './slides-copies'
import type { Arrival, CopyAnswer, CopyMark } from './slides-transfer'

const ID = 'data-clara-copy'
const PACKED = 'data-clara-copy-contents'
const ID_IN_HTML = new RegExp(`\\b${ID}="((?:elements|slides):[\\w-]{1,64})"`)

let complete: { token: string; html: HTMLElement; write: ReturnType<typeof completeLater> } | null =
  null

function carrier({ id, packed }: CopyMark): HTMLElement {
  const isPicture = id.startsWith('elements:')
  const element = document.implementation
    .createHTMLDocument()
    .createElement(isPicture ? 'img' : 'span')
  element.setAttribute(ID, id)
  if (packed !== null) element.setAttribute(PACKED, packed)
  return element
}

/** Resolves to the HTML that was written, or to null. A paste that follows at once is of this copy. */
let copyUnderWay: Promise<string | null> | null = null

function copyOut(channel: string, args: unknown[], notCopied: unknown): Promise<unknown> {
  let written: string | null = null
  const answer = writeCopy(channel, args, notCopied, (html) => (written = html))
  const underWay = answer.then(
    () => written,
    () => null,
  )
  copyUnderWay = underWay
  void underWay.then(() => {
    if (copyUnderWay === underWay) copyUnderWay = null
  })
  return answer
}

async function writeCopy(
  channel: string,
  args: unknown[],
  notCopied: unknown,
  whenWritten: (html: string) => void,
): Promise<unknown> {
  const isOvertaken = watchForNewerCopy()
  const { answer, copy } = (await ipcRenderer.askWorker(channel, args)) as CopyAnswer
  if (!copy) return answer
  const html = carrier(copy)
  if (isOvertaken() || !(await copyHtml(html.outerHTML))) {
    say('notCopied')
    return notCopied
  }
  whenWritten(html.outerHTML)
  complete = { token: copy.id.slice(copy.id.indexOf(':') + 1), html, write: completeLater(copy.id) }
  return answer
}

async function completeWithPicture(token: string, pngBase64: string): Promise<boolean> {
  if (complete?.token !== token) return false
  const { html, write } = complete
  complete = null
  const url = `data:image/png;base64,${pngBase64}`
  html.setAttribute('src', url)
  return write({ html: html.outerHTML, png: blobOfDataUrl(url) })
}

/** Any page can write such HTML. */
function unpackOrSay(packed: string): Copied | null {
  try {
    return unpack(packed)
  } catch (error) {
    console.error(error)
    say('unreadable')
    return null
  }
}

async function copyIn(html: string): Promise<Arrival['copy']> {
  const id = ID_IN_HTML.exec(html)?.[1]
  if (!id) return null
  if (await ipcRenderer.askWorker('clipboard:holds', [id])) return { id, copied: null }
  const packed = parse(html).querySelector(`[${ID}]`)?.getAttribute(PACKED) ?? null
  if (packed === null) say('tooLarge')
  return { id, copied: packed === null ? null : unpackOrSay(packed) }
}

/** Some applications put a picture on the clipboard only inside the HTML. */
function pictureIn(html: string): Blob | null {
  if (!/<img\b/i.test(html)) return null
  const { body } = parse(html)
  const pictures = body.querySelectorAll('img')
  const url = pictures[0]!.getAttribute('src') ?? ''
  const isAll = pictures.length === 1 && !body.textContent!.trim()
  return isAll && /^data:image\/[\w.+-]+;base64,/.test(url) ? blobOfDataUrl(url) : null
}

async function handOver(contents: Contents | null, isPlainPaste: boolean): Promise<void> {
  const { html, text, image } = contents ?? { html: '', text: '', image: null }
  const copy = await copyIn(html)
  const picture = image ?? pictureIn(html)
  const png = picture && (await asPng(picture).catch(() => null))
  const table = isPlainPaste && !copy ? rangeOfCells(html) : null
  const arrival: Arrival = {
    text,
    png: png && new Uint8Array(await png.arrayBuffer()),
    copy,
    table,
  }
  await ipcRenderer.askWorker('clipboard:arrived', [arrival])
}

let contentsOfPasteUnderWay: Contents | null = null
let isHandedOver = false

async function takeClipboard(isPlainPaste = false): Promise<void> {
  const fromPaste = contentsOfPasteUnderWay
  const justCopied = await copyUnderWay
  if (justCopied) return handOver({ html: justCopied, text: '', image: null }, isPlainPaste)
  const contents = fromPaste ?? (await readClipboard())
  if (!fromPaste && contents && isPlainPaste) sayIfPicturesAreLeftOut(contents)
  await handOver(contents, isPlainPaste)
}

const isPasteKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent) =>
  key.toLowerCase() === 'v' &&
  !altKey &&
  !shiftKey &&
  (onMac ? metaKey : ctrlKey) &&
  metaKey !== ctrlKey

/** GenOffice pastes on the key and keeps the browser from pasting, which is when a page may see the clipboard. */
function pasteWhenTheBrowserDoes(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || !isPasteKey(event) || isTextTarget(event.target)) return
      event.stopImmediatePropagation()
    },
    { capture: true },
  )
  window.addEventListener(
    'paste',
    (event) => {
      if (!event.isTrusted) return
      const contents = contentsOfEvent(event)
      if (isTextTarget(event.target)) {
        if (!hasAddressOnly(contents)) return
        event.preventDefault()
        insertAtCaret(contents)
        return
      }
      event.preventDefault()
      if (isDialogOpen()) return
      contentsOfPasteUnderWay = contents
      event.target!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'v',
          code: 'KeyV',
          metaKey: onMac,
          ctrlKey: !onMac,
          bubbles: true,
          cancelable: true,
        }),
      )
      contentsOfPasteUnderWay = null
    },
    { capture: true },
  )
}

async function runNativeOperation(operation: string): Promise<void> {
  if (operation === 'paste') await pasteAtFocus()
  else if (operation === 'pasteAndMatchStyle') await pasteAtFocus(true)
  else document.execCommand(operation)
}

/** The menu of Change Picture asks when it opens, which is no reason for the browser to ask the user. */
const isOnlyOffering = async () =>
  document.querySelector('.rb-menu:not(.rb-drop)') !== null && !(await mayReadUnasked())

export function connectSlidesClipboard(): void {
  watchPastesForPicturesLeftOut()
  answerEditorsThatRead()
  pasteWhenTheBrowserDoes()

  ipcRenderer.answerInPage('slides:native-clipboard', runNativeOperation)
  ipcRenderer.answerInPage('slides:copy-elements', (...args) =>
    copyOut('slides:copy-elements', args, 0),
  )
  ipcRenderer.answerInPage('slides:copy-slides', (...args) =>
    copyOut('slides:copy-slides', args, false),
  )
  ipcRenderer.answerInPage('slides:copy-elements-image', completeWithPicture)

  // Only a paste can tell what is there, so the commands for it stay on.
  ipcRenderer.answerInPage('slides:clipboard-probe', async () => true)
  ipcRenderer.answerInPage('slides:has-slide-clipboard', async () => true)
  ipcRenderer.answerInPage('slides:clipboard-contents', async () => {
    if (await isOnlyOffering()) return { source: 'external', image: true, text: false }
    await takeClipboard()
    return ipcRenderer.askWorker('slides:clipboard-contents', [])
  })
  ipcRenderer.answerInPage('slides:clipboard-external', async (only?: 'image' | 'text') => {
    await takeClipboard(only === undefined)
    const found = await ipcRenderer.askWorker('slides:clipboard-external', [only])
    isHandedOver = ['slide', 'internal'].includes((found as { kind: string }).kind)
    return found
  })
  for (const channel of ['slides:paste-slide', 'slides:paste-elements'])
    ipcRenderer.answerInPage(channel, async (op: unknown) => {
      if (!isHandedOver) await takeClipboard()
      isHandedOver = false
      return ipcRenderer.askWorker(channel, [op])
    })
}
