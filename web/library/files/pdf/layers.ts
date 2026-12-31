import { PDFArray, PDFDict, PDFName, type PDFDocument } from 'pdf-lib'
import { EditRefused } from '../editing'

const name = (text: string) => PDFName.of(text)
const SHOWS_THEM =
  'The file has layers that are switched off, and what is on them would be seen in the new file.'

/** The catalog says which layers are off (ISO 32000-2, 8.11.4), and pages that are copied leave it behind. */
export function assertHidesNoLayers({ catalog }: PDFDocument): void {
  const shown = catalog.lookupMaybe(name('OCProperties'), PDFDict)?.lookupMaybe(name('D'), PDFDict)
  const off = shown?.lookupMaybe(name('OFF'), PDFArray)
  if (off?.size() || shown?.lookup(name('BaseState')) === name('OFF'))
    throw new EditRefused({ status: 'unsupported', edit: 0, reason: SHOWS_THEM })
}
