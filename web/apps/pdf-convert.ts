import { getUiLang } from '@genoffice/i18n'
import { flushPdfSave } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS, type PdfConvertFormat } from '../../apps/pdf/src/shared/ipc'
import { dialog, ipcMain, post } from '../runtime/electron-main'
import { makeDirs } from '../runtime/fs-tree'
import { handOverTogether, WORK } from '../runtime/host'
import { readFileSync } from '../runtime/node/fs'
import { basename, dirname } from '../runtime/node/path'
import { CONVERSION_PROGRESS, EXPORT_FROM_WORD, EXPORTED_FROM_WORD } from '../runtime/pdf-channels'
import { atomicWriteFile } from '../runtime/stub/atomic-write'
import {
  asFailure,
  ConversionError,
  isTextFormat,
  type ConversionState,
  type Converted,
  type ConverterJob,
  type ExportedFile,
  type FailureReason,
  type FromWord,
  type WordExport,
} from './pdf-conversion'
import { CONVERT_LABELS } from './pdf-convert-labels'
import { convertInWorker } from './pdf-converter'
import { shownPdf } from './pdf-document'
import { CannotUnlockError, unlockedForNewFile } from './pdf-unlocked-file'

type Labels = (typeof CONVERT_LABELS)['en']
const labelsNow = (): Labels => CONVERT_LABELS[getUiLang()]
const show = (state: ConversionState): void =>
  post({ type: 'event', channel: CONVERSION_PROGRESS, args: [state] })

interface Wording {
  failed: keyof Labels
  scanned: readonly [keyof Labels, keyof Labels]
  someScanned: readonly [keyof Labels, keyof Labels]
}
const AS_PICTURES = {
  scanned: ['scanned', 'scannedDetail'],
  someScanned: ['somePictures', 'somePicturesDetail'],
} as const
const WORDINGS: Record<PdfConvertFormat, Wording> = {
  docx: { failed: 'failedAsWord', ...AS_PICTURES },
  html: { failed: 'failedAsText', ...AS_PICTURES },
  pptx: {
    failed: 'failedAsPowerPoint',
    ...AS_PICTURES,
    scanned: ['scanned', 'scannedInPowerPoint'],
  },
  xlsx: {
    failed: 'failedAsExcel',
    scanned: ['scanned', 'scannedInExcel'],
    someScanned: ['someNotCells', 'someNotCellsDetail'],
  },
  md: {
    failed: 'failedAsText',
    scanned: ['missingInMarkdown', 'nothingInMarkdown'],
    someScanned: ['missingInMarkdown', 'missingPagesInMarkdown'],
  },
}

async function unlocked(pdf: Uint8Array): Promise<Uint8Array | null> {
  try {
    return await unlockedForNewFile(pdf, labelsNow().convert)
  } catch (error) {
    const reason = error instanceof CannotUnlockError ? 'unsupported-lock' : 'not-loaded'
    throw new ConversionError(asFailure(error, reason))
  }
}

async function askForPath(of: string, format: PdfConvertFormat): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: of.replace(/(\.pdf)?$/i, `.${format}`),
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  })
  return canceled ? null : filePath
}

async function exportFromWord(request: WordExport): Promise<ExportedFile[]> {
  const answer = await new Promise<FromWord>((resolve) => {
    ipcMain.once(EXPORTED_FROM_WORD, (_event, answer: FromWord) => resolve(answer))
    post({ type: 'event', channel: EXPORT_FROM_WORD, args: [request] })
  })
  if ('failure' in answer) throw new ConversionError(answer.failure)
  return answer.files
}

async function handOver(files: ExportedFile[], name: string): Promise<void> {
  const { ok, error } = await handOverTogether(
    async () => {
      for (const each of files) {
        const path = `${WORK}/${each.name}`
        makeDirs(dirname(path))
        await atomicWriteFile(path, Buffer.from(each.bytes))
      }
      return { ok: true }
    },
    () => name,
  )
  if (!ok) throw new Error(error)
}

async function sayWhatIsNoText(
  format: PdfConvertFormat,
  { pageResults, scannedDocument }: Converted,
): Promise<void> {
  const recognized = pageResults.filter(({ status }) => status === 'ocr')
  const noText = pageResults.filter(({ status }) => status !== 'ok' && status !== 'ocr')
  const areMostScans =
    format === 'md' ? pageResults.every(({ status }) => status === 'scanned') : scannedDocument
  const { someScanned, scanned } = WORDINGS[format]
  const facts = [
    { pages: noText, wording: areMostScans && recognized.length === 0 ? scanned : someScanned },
    { pages: recognized, wording: ['recognized', 'recognizedDetail'] as const },
  ].filter(({ pages }) => pages.length > 0)
  if (facts.length === 0) return
  const labels = labelsNow()
  await dialog.showMessageBox({
    type: 'info',
    message: labels[facts[0]!.wording[0]],
    detail: facts
      .map(({ pages, wording: [, detail] }) =>
        labels[detail].replace('{pages}', pages.map(({ page }) => page).join(', ')),
      )
      .join('\n\n'),
  })
}

function explain(error: unknown): string {
  const { reason, message } = asFailure(error)
  const labels = labelsNow()
  const reasons: Record<FailureReason, string> = {
    damaged: labels.damaged,
    'unsupported-lock': labels.unsupportedLock,
    'not-loaded': labels.notLoaded,
    'too-long': labels.tookTooLong,
    other: message,
  }
  return reasons[reason]
}

const convertShowingPages = (job: ConverterJob): Promise<Converted> =>
  convertInWorker(job, (done) => show({ done }))

/** The converter wants the text of a scan at once, and recognizing it takes a while. */
async function convertWithScans(job: ConverterJob): Promise<Converted> {
  const converted = await convertShowingPages(job)
  if (converted.scans.length === 0) return converted
  show('working')
  const { recognizeScans } = await import('../ocr/scans')
  const { scans, hasSavedWords } = converted
  const total = scans.length
  const recognized = await recognizeScans(scans, (read) => show({ read, scans: total }))
  if (recognized !== 'declined') return convertShowingPages({ ...job, recognized })
  return hasSavedWords ? convertShowingPages({ ...job, keepsSavedWords: true }) : converted
}

async function convertFile(path: string, format: PdfConvertFormat): Promise<void> {
  try {
    const pdf = await unlocked(readFileSync(path) as Uint8Array)
    const target = pdf && (await askForPath(path, format))
    if (!target) return
    show('working')
    const isText = isTextFormat(format)
    const converted = await convertWithScans({ pdf, format: isText ? 'docx' : format })
    show('working')
    const title = basename(target, `.${format}`)
    const files = isText
      ? await exportFromWord({
          docx: converted.file,
          pdfTitle: basename(path).replace(/\.pdf$/i, ''),
          title,
          format,
        })
      : [{ name: basename(target), bytes: converted.file }]
    await handOver(files, title)
    show('idle')
    await sayWhatIsNoText(format, converted)
  } catch (error) {
    show('idle')
    await dialog.showMessageBox({
      type: 'error',
      message: labelsNow()[WORDINGS[format].failed],
      detail: explain(error),
    })
  }
}

let isConverting = false
export async function convertPdf(format: PdfConvertFormat): Promise<void> {
  if (isConverting)
    return void (await dialog.showMessageBox({ type: 'info', message: labelsNow().busy }))
  isConverting = true
  try {
    if (await flushPdfSave(shownPdf().view, true)) await convertFile(shownPdf().path, format)
  } finally {
    isConverting = false
  }
}

ipcMain.handle(PDF_CHANNELS.convertOffice, (_event, format) =>
  convertPdf(format as PdfConvertFormat),
)
