import { PDFHexString, type PDFDocument } from 'pdf-lib'
import { at, name } from './objects'

type FillRecord = { id: string; pageIndex: number; text?: string }
const RECORDS = 'GenOfficeStaticFormFills'

const isRecord = (value: Partial<FillRecord> | null): value is FillRecord =>
  typeof value?.id === 'string' && Number.isInteger(value.pageIndex)

export function readFillRecords({ catalog }: PDFDocument): FillRecord[] {
  const written = at(catalog, RECORDS)
  if (!(written instanceof PDFHexString)) return []
  try {
    const records: unknown = JSON.parse(written.decodeText())
    return Array.isArray(records) ? records.filter(isRecord) : []
  } catch {
    return []
  }
}

export function writeFillRecords(
  { catalog }: PDFDocument,
  onEachPage: readonly (readonly FillRecord[])[],
): void {
  const records = onEachPage.flatMap((records, pageIndex) =>
    records.map((record) => ({ ...record, pageIndex })),
  )
  if (records.length) catalog.set(name(RECORDS), PDFHexString.fromText(JSON.stringify(records)))
  else catalog.delete(name(RECORDS))
}
