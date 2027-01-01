import type { Finder } from '../finder'
import type { Range } from '../text-ranges'
import { textsIn } from './cff'
import { fontOf, tablesOf } from './sfnt'

const COMMENTS_STRINGS_AND_NAME = /%[^\r\n]*|\((?:[^()\\]|\\[^])*\)|\/FontName\s*\/\S+/g
const [FIRST_OF_CFF, FIRST_OF_SEGMENT, SIZE_OF_SEGMENT_HEADER] = [1, 0x80, 6]

function masked(program: Buffer, texts: readonly Range[], finder: Finder): Buffer {
  const left = Buffer.from(program)
  for (const { start, end } of texts)
    for (const found of finder.find(program.toString('latin1', start, end)))
      left.fill('x', start + found.start, start + found.end)
  return left
}

export function withoutWordsInNames(
  program: Buffer,
  finder: Finder,
  isUnwanted: (table: Uint8Array) => boolean,
): Buffer {
  const maskedCff = (cff: Buffer) => masked(cff, textsIn(cff), finder)
  const tables = tablesOf(program)
  if (tables) {
    const [names, cff] = [tables.get('name'), tables.get('CFF ')]
    const left = new Map(tables)
    if (names && isUnwanted(names)) left.delete('name')
    if (cff) left.set('CFF ', maskedCff(cff))
    const isSame = left.size === tables.size && (!cff || left.get('CFF ')!.equals(cff))
    return isSame ? program : fontOf(left)
  }
  if (program[0] === FIRST_OF_CFF) return maskedCff(program)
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
  return masked(program, texts, finder)
}
