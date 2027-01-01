import type { PDFRawStream } from 'pdf-lib'
import { name } from '../../compose/objects'
import { fill, unpacked } from '../content'
import type { Range } from '../text-ranges'
import { textsIn } from './cff'
import { fontOf, tablesOf } from './sfnt'

const COMMENTS_STRINGS_AND_NAME = /%[^\r\n]*|\((?:[^()\\]|\\[^])*\)|\/FontName\s*\/\S+/g
const [FIRST_OF_CFF, FIRST_OF_SEGMENT, SIZE_OF_SEGMENT_HEADER] = [1, 0x80, 6]

/** Keeps the length of a text. */
type Change = (text: string) => string

function changedAt(program: Buffer, texts: readonly Range[], change: Change): Buffer {
  const left = Buffer.from(program)
  for (const { start, end } of texts)
    left.write(change(program.toString('latin1', start, end)), start, 'latin1')
  return left
}

function changedIn(
  program: Buffer,
  change: Change,
  isUnwanted: (table: Uint8Array) => boolean,
): Buffer {
  const changedCff = (cff: Buffer) => changedAt(cff, textsIn(cff), change)
  const tables = tablesOf(program)
  if (tables) {
    const [names, cff] = [tables.get('name'), tables.get('CFF ')]
    const left = new Map(tables)
    if (names && isUnwanted(names)) left.delete('name')
    if (cff) left.set('CFF ', changedCff(cff))
    const isSame = left.size === tables.size && (!cff || left.get('CFF ')!.equals(cff))
    return isSame ? program : fontOf(left)
  }
  if (program[0] === FIRST_OF_CFF) return changedCff(program)
  const start = program[0] === FIRST_OF_SEGMENT ? SIZE_OF_SEGMENT_HEADER : 0
  if (program.toString('latin1', start, start + 2) !== '%!') return program
  const clear = program.toString('latin1', 0, Math.max(0, program.indexOf('eexec')))
  const texts = Array.from(
    clear.matchAll(COMMENTS_STRINGS_AND_NAME),
    ({ 0: { length }, index }) => ({
      start: index,
      end: index + length,
    }),
  )
  return changedAt(program, texts, change)
}

/** Answers whether anything was changed. */
export function changeNames(
  program: PDFRawStream,
  change: Change,
  isUnwanted: (table: Uint8Array) => boolean,
): boolean {
  const bytes = Buffer.from(unpacked(program))
  const left = changedIn(bytes, change, isUnwanted)
  if (left.equals(bytes)) return false
  fill(program, left)
  if (program.dict.has(name('Length1')) && left.length !== bytes.length)
    program.dict.set(name('Length1'), program.dict.context.obj(left.length))
  return true
}
