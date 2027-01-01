import { PDFArray, PDFRawStream, type PDFObject } from 'pdf-lib'
import { at, name } from '../compose/objects'
import { unpacked } from './content'
import type { Range } from './text-ranges'

/** ITU-T T.81, table B.1. */
const [MARK, RESTART, LAST_RESTART, END_OF_PICTURE, START_OF_SCAN] = [0xff, 0xd0, 0xd7, 0xd9, 0xda]
const [FIRST_APP, ADOBE, LAST_APP, COMMENT] = [0xe0, 0xee, 0xef, 0xfe]
const isNote = (marker: number) =>
  marker === COMMENT || (marker > FIRST_APP && marker <= LAST_APP && marker !== ADOBE)
const isPixels = (byte: number) => byte === 0 || (byte >= RESTART && byte <= LAST_RESTART)

function notesOfJpeg(file: Buffer): Range[] {
  const notes: Range[] = []
  let start = 2
  while (start + 4 <= file.length && file[start] === MARK) {
    const marker = file[start + 1]!
    if (marker === MARK) {
      start++
      continue
    }
    if (marker === END_OF_PICTURE) return [...notes, { start: start + 2, end: file.length }]
    let end = start + 2 + file.readUInt16BE(start + 2)
    if (isNote(marker)) notes.push({ start, end })
    if (marker === START_OF_SCAN)
      while (end < file.length && (file[end] !== MARK || isPixels(file[end + 1]!))) end++
    start = end
  }
  return notes
}

/** ISO/IEC 15444-1, annex I. */
const [SIZE_OF_HEADER, HAS_LARGE_SIZE] = [8, 1]
const NOTES = new Set(['xml ', 'uuid', 'uinf', 'ipr ', 'asoc'])

function notesOfJpeg2000(file: Buffer): Range[] {
  const notes: Range[] = []
  let start = 0
  while (start + 2 * SIZE_OF_HEADER <= file.length) {
    const given = file.readUInt32BE(start)
    const size = given === HAS_LARGE_SIZE ? Number(file.readBigUInt64BE(start + 8)) : given
    const end = size < SIZE_OF_HEADER ? file.length : start + size
    if (NOTES.has(file.toString('latin1', start + 4, start + SIZE_OF_HEADER)))
      notes.push({ start, end })
    start = end
  }
  return notes
}

const KINDS = new Map<PDFObject | undefined, (file: Buffer) => Range[]>([
  [name('DCTDecode'), notesOfJpeg],
  [name('DCT'), notesOfJpeg],
  [name('JPXDecode'), notesOfJpeg2000],
])

const listed = (object: PDFObject | undefined): (PDFObject | undefined)[] =>
  object instanceof PDFArray ? object.asArray().map((_, index) => object.lookup(index)) : [object]

export function pictureWithoutNotes(
  stream: PDFRawStream,
  isUnwanted: (note: Uint8Array) => boolean,
): PDFRawStream | undefined {
  const { context } = stream.dict
  const filters = listed(at(stream.dict, 'Filter'))
  const last = filters.pop()
  const notesOf = KINDS.get(last)
  if (!notesOf) return undefined
  const dict = stream.dict.clone(context)
  dict.set(name('Filter'), context.obj(filters.map((filter) => filter!)))
  const file = filters.length ? unpacked(PDFRawStream.of(dict, stream.contents)) : stream.contents
  const picture = Buffer.from(file.buffer, file.byteOffset, file.length)
  const gone = notesOf(picture).filter(({ start, end }) => isUnwanted(picture.subarray(start, end)))
  if (!gone.length) return undefined

  const starts = [0, ...gone.map(({ end }) => end)]
  const ends = [...gone.map(({ start }) => start), picture.length]
  const left = Buffer.concat(starts.map((start, index) => picture.subarray(start, ends[index])))
  dict.set(name('Filter'), last!)
  const parameters = listed(at(dict, 'DecodeParms'))[filters.length]
  if (parameters) dict.set(name('DecodeParms'), parameters)
  else dict.delete(name('DecodeParms'))
  return PDFRawStream.of(dict, Uint8Array.from(left))
}
