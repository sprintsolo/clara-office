import {
  PDF_CHANNELS,
  type RestoreFileRequest,
  type SnapshotFileResult,
} from '../../apps/pdf/src/shared/ipc'
import type { LostPart } from '../pdf/compose'
import { post, wrapHandler, wrapHandlers } from '../runtime/electron-main'
import { PARTS_LEFT_OUT, REDACTION_REPORT } from '../runtime/pdf-channels'
import { takePartsLeftOut } from './pdf-pages'
import { takeRedactionReport } from './pdf-redaction'

const COMPOSE_PAGES: string[] = [
  PDF_CHANNELS.save,
  PDF_CHANNELS.insertPdf,
  PDF_CHANNELS.replacePages,
  PDF_CHANNELS.extractPages,
  PDF_CHANNELS.splitPdf,
  PDF_CHANNELS.mergePdf,
]
const WRITE_INTO_THE_OPEN_FILE: string[] = [PDF_CHANNELS.insertPdf, PDF_CHANNELS.replacePages]

const tell = (gone: readonly LostPart[], back: readonly LostPart[] = []): void =>
  post({ type: 'event', channel: PARTS_LEFT_OUT, args: [gone, back] })

let goneFromOpenFile: readonly LostPart[] = []
const goneFromSnapshot = new Map<string, readonly LostPart[]>()
const without = (parts: readonly LostPart[], others: readonly LostPart[]): LostPart[] =>
  parts.filter((part) => !others.includes(part))

export function tellWhatPageEditsLeaveOut(): void {
  wrapHandlers(
    (channel) => COMPOSE_PAGES.includes(channel),
    (channel, handler) =>
      async (...args) => {
        const result = (await handler(...args)) as { ok: boolean }
        const parts = takePartsLeftOut()
        const report = takeRedactionReport()
        if (result.ok && parts.length) tell(parts)
        if (result.ok && WRITE_INTO_THE_OPEN_FILE.includes(channel))
          goneFromOpenFile = [...goneFromOpenFile, ...without(parts, goneFromOpenFile)]
        if (result.ok && report) post({ type: 'event', channel: REDACTION_REPORT, args: [report] })
        return result
      },
  )
  wrapHandler(PDF_CHANNELS.snapshotFile, (keep) => async (...args) => {
    const result = (await keep(...args)) as SnapshotFileResult
    if (result.ok) goneFromSnapshot.set(result.snapshot, goneFromOpenFile)
    return result
  })
  wrapHandler(PDF_CHANNELS.restoreFile, (restore) => async (event, request) => {
    const result = (await restore(event, request)) as { ok: boolean }
    const gone = goneFromSnapshot.get((request as RestoreFileRequest).snapshot)
    if (!result.ok || !gone) return result
    tell(without(gone, goneFromOpenFile), without(goneFromOpenFile, gone))
    goneFromOpenFile = gone
    return result
  })
}
