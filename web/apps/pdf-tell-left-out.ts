import {
  PDF_CHANNELS,
  type RestoreFileRequest,
  type SnapshotFileResult,
} from '../../apps/pdf/src/shared/ipc'
import type { LostPart } from '../pdf/compose'
import { post, wrapHandler } from '../runtime/electron-main'
import { PARTS_LEFT_OUT, REDACTION_REPORT } from '../runtime/pdf-channels'
import { PAGE_EDITS, takePartsLeftOut, type PageEdit } from './pdf-pages'
import { takeRedactionReport } from './pdf-redaction'

type Event = { sender: object }
type Answer = { ok: boolean; canceled?: boolean }

const WRITE_INTO_THE_OPEN_FILE: PageEdit[] = [
  'insertPdf',
  'replacePages',
  'cropPages',
  'setPageSize',
]

const tell = (gone: readonly LostPart[], back: readonly LostPart[] = []): void =>
  post({ type: 'event', channel: PARTS_LEFT_OUT, args: [gone, back] })

const goneFromFileOf = new WeakMap<object, readonly LostPart[]>()
const goneFrom = (event: unknown): readonly LostPart[] =>
  goneFromFileOf.get((event as Event).sender) ?? []
const setGoneFrom = (event: unknown, parts: readonly LostPart[]): void =>
  void goneFromFileOf.set((event as Event).sender, parts)
const goneFromSnapshot = new Map<string, readonly LostPart[]>()
const without = (parts: readonly LostPart[], others: readonly LostPart[]): LostPart[] =>
  parts.filter((part) => !others.includes(part))

function tellWhatIsLostBy(edit: PageEdit): void {
  let inProgress = 0
  wrapHandler(PDF_CHANNELS[edit], (handler) => async (event, ...args) => {
    inProgress++
    const result = await (handler(event, ...args) as Promise<Answer>).finally(() => inProgress--)
    const isMade = result.ok && !result.canceled
    if (!isMade && inProgress) return result
    const parts = takePartsLeftOut(edit)
    const report = edit === 'save' ? takeRedactionReport() : null
    if (!isMade) return result
    if (parts.length) tell(parts)
    if (report) post({ type: 'event', channel: REDACTION_REPORT, args: [report] })
    if (WRITE_INTO_THE_OPEN_FILE.includes(edit))
      setGoneFrom(event, [...goneFrom(event), ...without(parts, goneFrom(event))])
    return result
  })
}

export function tellWhatPageEditsLeaveOut(): void {
  for (const edit of PAGE_EDITS) tellWhatIsLostBy(edit)
  wrapHandler(PDF_CHANNELS.snapshotFile, (keep) => async (event, path) => {
    const result = (await keep(event, path)) as SnapshotFileResult
    if (result.ok) goneFromSnapshot.set(result.snapshot, goneFrom(event))
    return result
  })
  wrapHandler(PDF_CHANNELS.restoreFile, (restore) => async (event, request) => {
    const result = (await restore(event, request)) as { ok: boolean }
    const gone = goneFromSnapshot.get((request as RestoreFileRequest).snapshot)
    if (!result.ok || !gone) return result
    tell(without(gone, goneFrom(event)), without(goneFrom(event), gone))
    setGoneFrom(event, gone)
    return result
  })
}
