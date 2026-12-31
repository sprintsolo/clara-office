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

type Target = NonNullable<Awaited<ReturnType<DesktopApi['consumeHeadlessExport']>>>
type Report = Parameters<DesktopApi['headlessExportDone']>[0]
type WordWindow = Window & { desktop?: DesktopApi }

/** Gives GenOffice's export without a window its orders, in the place of the command line. */
function order(word: WordWindow, target: Target, done: (report: Report) => void) {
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
  const isAbsent = error instanceof EmbedError && error.code === 'no-editor'
  return new ConversionError(asFailure(error, isAbsent ? 'not-loaded' : 'other'))
}

/**
 * The browser lays out and draws a frame that is `visibility: hidden` as if it were seen, which Word needs to number
 * its pages. In a frame that is not displayed or is out of sight it stops.
 */
async function exportFromWord({ docx, source, name, format }: WordExport): Promise<ExportedFile[]> {
  const files: ExportedFile[] = []
  const box = document.createElement('div')
  box.className = 'co-hidden-word'
  box.inert = true
  box.ariaHidden = 'true'
  document.body.append(box)
  const word = embedEditor(box, {
    editor: 'word',
    from: './',
    document: { name: `${source}.docx`, bytes: docx },
    settings: { language, autoSave: false },
    personal: { items: {}, onChange() {} },
    onSave: (saved) => void files.push(...filesIn(saved)),
  })
  let limit: ReturnType<typeof setTimeout> | undefined
  let greeted: ((message: MessageEvent) => void) | undefined
  let endTimers = () => {}
  try {
    const { ok, error } = await new Promise<Report>((resolve, reject) => {
      const { contentWindow } = word.frame
      greeted = ({ source, data }) => {
        if (source !== contentWindow || data?.type !== 'clara-office:hello') return
        endTimers = keepTimersSteady(contentWindow!)
        order(contentWindow as WordWindow, { outPath: `/work/${name}.${format}`, format }, resolve)
      }
      window.addEventListener('message', greeted)
      word.opened.catch((error: unknown) => reject(asConversionError(error)))
      limit = setTimeout(
        () => reject(new ConversionError({ reason: 'too-long', message: 'Word did not answer' })),
        LONGEST_WAIT_MS,
      )
    })
    if (!ok) throw new Error(error)
    return files
  } finally {
    clearTimeout(limit)
    endTimers()
    window.removeEventListener('message', greeted!)
    word.remove()
    box.remove()
  }
}

const answer = (request: WordExport): Promise<FromWord> =>
  exportFromWord(request).then(
    (files) => ({ files }),
    (error: unknown) => ({ failure: asFailure(error) }),
  )
export function exportFromWordWhenAsked(): void {
  ipcRenderer.on(EXPORT_FROM_WORD, async (_event: unknown, request: WordExport) =>
    ipcRenderer.send(EXPORTED_FROM_WORD, await answer(request)),
  )
}
