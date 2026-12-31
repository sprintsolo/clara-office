import type { DesktopApi } from '../../apps/docs/src/shared/ipc'
import { EmbedError, embedEditor, type SavedFile, type SavedFiles } from '../embed/embed'
import { ipcRenderer } from '../runtime/electron-renderer'
import { language } from '../runtime/language'
import { EXPORT_FROM_WORD, EXPORTED_FROM_WORD } from '../runtime/pdf-channels'
import {
  asFailure,
  ConversionError,
  LONGEST_WAIT_MS,
  type ExportedFile,
  type FromWord,
  type WordExport,
} from './pdf-conversion'
import { keepTimersSteady } from './pdf-steady-timers'
import './pdf-hidden-word.css'

const LOOK_AGAIN_MS = 100

type Target = NonNullable<Awaited<ReturnType<DesktopApi['consumeHeadlessExport']>>>
type Report = Parameters<DesktopApi['headlessExportDone']>[0]
type WordWindow = Window & typeof globalThis & { desktop?: DesktopApi }

function giveExportOrder(word: WordWindow, target: Target, done: (report: Report) => void) {
  let orders: Target | null = target
  let desktop: DesktopApi | undefined
  Object.defineProperty(word, 'desktop', {
    get: () => desktop,
    set(given: DesktopApi) {
      desktop = {
        ...given,
        async consumeHeadlessExport() {
          const once = orders
          orders = null
          return once
        },
        headlessExportDone: done,
      }
    },
  })
}

const filesIn = (saved: SavedFile | SavedFiles): ExportedFile[] =>
  'files' in saved ? saved.files : [saved]
const asConversionError = (error: unknown) => {
  const didNotStart =
    error instanceof EmbedError && (error.code === 'no-editor' || error.code === 'failed')
  return new ConversionError(asFailure(error, didNotStart ? 'not-loaded' : 'other'))
}

/** Chrome gives the focus to a frame whose script asks for it, also when the frame is inert and hidden. */
function leaveFocusToPerson(word: WordWindow): void {
  word.focus = word.HTMLElement.prototype.focus = () => {}
}

/** An application may hide the editor with `display: none`, and Word then measures nothing. */
const isLaidOut = () => document.body.checkVisibility()

/**
 * The browser lays out and draws a frame that is `visibility: hidden` as if it were seen, which Word needs to number
 * its pages. In a frame that is not displayed or is out of sight it stops.
 */
async function exportFromWord({
  docx,
  pdfTitle,
  title,
  format,
}: WordExport): Promise<{ files: ExportedFile[]; wasLaidOut: boolean }> {
  const files: ExportedFile[] = []
  let wasLaidOut = true
  const box = document.createElement('div')
  box.className = 'co-hidden-word'
  box.inert = true
  box.ariaHidden = 'true'
  document.body.append(box)
  const word = embedEditor(box, {
    editor: 'word',
    from: './',
    document: { name: `${pdfTitle}.docx`, bytes: docx },
    settings: { language, autoSave: false },
    personal: { items: {}, onChange() {} },
    onSave: (saved) => void files.push(...filesIn(saved)),
  })
  let limit: ReturnType<typeof setTimeout> | undefined
  let onHello: ((message: MessageEvent) => void) | undefined
  let endTimers = () => {}
  try {
    const { ok, error } = await new Promise<Report>((resolve, reject) => {
      const { contentWindow } = word.frame
      onHello = ({ source, data }) => {
        if (source !== contentWindow || data?.type !== 'clara-office:hello') return
        const hidden = contentWindow as WordWindow
        endTimers = keepTimersSteady(hidden, () =>
          reject(new ConversionError({ reason: 'not-loaded', message: 'no timers' })),
        )
        hidden.setInterval(() => (wasLaidOut &&= isLaidOut()), LOOK_AGAIN_MS)
        leaveFocusToPerson(hidden)
        giveExportOrder(hidden, { outPath: `/work/${title}.${format}`, format }, resolve)
      }
      window.addEventListener('message', onHello)
      word.opened.catch((error: unknown) => reject(asConversionError(error)))
      limit = setTimeout(
        () => reject(new ConversionError({ reason: 'too-long', message: 'Word did not answer' })),
        LONGEST_WAIT_MS,
      )
    })
    if (!ok) throw new Error(error)
    return { files, wasLaidOut: wasLaidOut && isLaidOut() }
  } finally {
    clearTimeout(limit)
    endTimers()
    window.removeEventListener('message', onHello!)
    word.remove()
    box.remove()
  }
}

async function exportWhileLaidOut(request: WordExport): Promise<ExportedFile[]> {
  while (!isLaidOut()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
  const { files, wasLaidOut } = await exportFromWord(request)
  return wasLaidOut ? files : exportWhileLaidOut(request)
}

const answer = (request: WordExport): Promise<FromWord> =>
  exportWhileLaidOut(request).then(
    (files) => ({ files }),
    (error: unknown) => ({ failure: asFailure(error) }),
  )
export function exportFromWordWhenAsked(): void {
  ipcRenderer.on(EXPORT_FROM_WORD, async (_event: unknown, request: WordExport) =>
    ipcRenderer.send(EXPORTED_FROM_WORD, await answer(request)),
  )
}
