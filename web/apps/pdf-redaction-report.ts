import { ipcRenderer } from '../runtime/electron-renderer'
import { REDACTION_REPORT, SHOW_ANOTHER_PDF } from '../runtime/pdf-channels'
import { REDACTION_LABELS } from './pdf-redaction-labels'

export interface RedactionReport {
  seen: readonly number[]
  unseen: readonly number[]
  unread: readonly number[]
  lookOtherwise: readonly number[]
  removedFiles: number
}

let unread: RedactionReport | null = null
const listeners = new Set<() => void>()
function change(next: RedactionReport | null): void {
  unread = next
  listeners.forEach((listener) => listener())
}
export const redactionReport = (): RedactionReport | null => unread
export const forgetRedactionReport = (): void => change(null)
export function onRedactionReport(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

ipcRenderer.on(REDACTION_REPORT, (_event: unknown, report: RedactionReport) => change(report))
ipcRenderer.on(SHOW_ANOTHER_PDF, forgetRedactionReport)

function rangesOf(pages: readonly number[]): string {
  const ranges: [first: number, last: number][] = []
  for (const page of pages) {
    const latest = ranges.at(-1)
    if (latest?.[1] === page - 1) latest[1] = page
    else ranges.push([page, page])
  }
  return ranges
    .map(([first, last]) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`))
    .join(', ')
}

export function sentencesOf(
  { seen, unseen, unread, lookOtherwise, removedFiles }: RedactionReport,
  language: keyof typeof REDACTION_LABELS,
): string[] {
  const labels = REDACTION_LABELS[language]
  const onPages = (sentence: string, pages: readonly number[]) =>
    pages.length ? [sentence.replace('{pages}', rangesOf(pages))] : []
  return [
    ...onPages(labels.stillSeen, seen),
    ...onPages(labels.stillUnseen, unseen),
    ...onPages(labels.unreadable, unread),
    ...onPages(labels.looksOtherwise, lookOtherwise),
    ...(removedFiles ? [labels.filesRemoved.replace('{count}', String(removedFiles))] : []),
  ]
}
