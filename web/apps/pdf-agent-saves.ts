import type { SavePdfResult } from '../../apps/pdf/src/shared/ipc'
import type { Done } from './pdf-agent-changes'
import { startHearingPartsLeftOut, toldOfPartsLeftOut } from './pdf-left-out'

const WRITTEN_BEFORE =
  'Earlier changes became part of the document before that: undo_pdf no longer reaches them, and page numbers follow ' +
  'the present order. Read the PDF again.'

let written: SavePdfResult | null = null
const { save } = window.pdfApi
window.pdfApi.save = async (request) => (written = await save(request))

function leftOut(): string {
  if (!written?.ok) return ''
  const { skippedTextEdits, skippedTextInserts, skippedImageEdits, skippedStampMoves } = written
  return [skippedTextEdits, skippedTextInserts, skippedImageEdits, skippedStampMoves]
    .flatMap((skipped) => skipped ?? [])
    .map(({ pageIndex, reason }) => `page ${pageIndex + 1}: ${reason}`)
    .join('; ')
}

export async function hearingOfSave<T>(
  run: () => Promise<T>,
): Promise<{ value: T; error?: string; leftOut: string; notKept: string }> {
  written = null
  startHearingPartsLeftOut()
  const value = await run()
  const result = written as SavePdfResult | null
  const notKept = toldOfPartsLeftOut()
  return {
    value,
    leftOut: leftOut(),
    notKept,
    ...(result && !result.ok && { error: result.error }),
  }
}

const alsoLost = (): string =>
  leftOut() && ` These earlier changes could not be written and are gone: ${leftOut()}.`

/** GenOffice writes the earlier changes into the file before it does what the user agreed to. */
export async function afterEarlierChanges(run: () => Promise<Done>): Promise<Done> {
  written = null
  startHearingPartsLeftOut()
  try {
    const done = await run()
    return { ...done, output: `${done.output} ${toldOfPartsLeftOut()}`.trimEnd() + alsoLost() }
  } catch (error) {
    const { message } = error as Error
    const isToldAlready = message.includes('became part of the document')
    const isWritten = (written as SavePdfResult | null)?.ok
    const before = isWritten && !isToldAlready ? ` ${WRITTEN_BEFORE}` : ''
    const notKept = isWritten ? ` ${toldOfPartsLeftOut()}`.trimEnd() : ''
    throw new Error(message + before + notKept + alsoLost(), { cause: error })
  }
}
