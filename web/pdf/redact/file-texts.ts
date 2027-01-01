import { unzipSync } from 'fflate'
import { PDFStream, type PDFDocument } from 'pdf-lib'
import { at, name } from '../compose/objects'
import { unpacked } from './content'
import { saidByMarkup } from './markup'
import { open, versionsOf } from './open'
import { kindOfStream, placesIn, saidIn } from './said'
import { readPages } from './shown-pages'
import { decoded, markedCodeOf, OLD_CODES, readingsOf } from './text-bytes'
import { hidesText, readUnseen } from './unseen'

type TextsOfFile = { texts: readonly string[]; isWhole: boolean }
const UNREADABLE: TextsOfFile = { texts: [], isWhole: false }

type Room = { bytes: number }
const MOST_BYTES = 256 * 2 ** 20
const MOST_FILES_INSIDE = 4

const CONTROLS = /[^\P{Cc}\t-\r]|[\ufffe\uffff]/u
const [UTF_8, UTF_16] = ['utf-8', ['utf-16le', 'utf-16be']]
const PACKED_INSIDE =
  /(?!([+/])\1{9})[\da-z+/]{76}|content-transfer-encoding:|quoted-printable|=\?[\w-]+\?[bq]\?|^\s*\{\\rtf|^%!PS|^%FDF/i

const startsWith = (bytes: Uint8Array, start: string) =>
  Array.from(start).every((sign, index) => bytes[index] === sign.charCodeAt(0))

function textsOfText(bytes: Uint8Array): TextsOfFile {
  const readableIn = (codes: readonly string[]) =>
    codes.flatMap((code) => {
      const text = decoded(bytes, code)
      return text === undefined || CONTROLS.test(text) ? [] : text
    })
  const usual = readableIn([markedCodeOf(bytes) ?? UTF_8])
  const mayBePicture = !usual.length && bytes.includes(0)
  const texts = usual.length ? usual : readableIn(mayBePicture ? UTF_16 : OLD_CODES)
  const isWhole = texts.length > 0 && !texts.some((text) => PACKED_INSIDE.test(text))
  return { texts: texts.flatMap(saidByMarkup), isWhole: isWhole && !mayBePicture }
}

async function textsOfAll(
  files: Iterable<Uint8Array>,
  textsOf: (file: Uint8Array) => Promise<TextsOfFile>,
): Promise<TextsOfFile> {
  const texts: string[] = []
  let isWhole = true
  for (const file of files) {
    const inside = await textsOf(file)
    texts.push(...inside.texts)
    isWhole &&= inside.isWhole
  }
  return { texts, isWhole }
}

async function textsOfZip(bytes: Uint8Array, room: Room, depth: number): Promise<TextsOfFile> {
  let [count, isTooLarge] = [0, false]
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: ({ originalSize }) => {
        count++
        room.bytes -= originalSize
        isTooLarge ||= room.bytes < 0
        return !isTooLarge
      },
    })
  } catch {
    return UNREADABLE
  }
  const names = Object.keys(files)
  const inside = await textsOfAll(Object.values(files), (file) =>
    textsOfFile(file, room, depth + 1),
  )
  return {
    texts: [
      ...names.flatMap((each) => [each, ...readingsOf(Buffer.from(each, 'latin1'))]),
      ...inside.texts,
    ],
    isWhole: inside.isWhole && !isTooLarge && names.length === count,
  }
}

function filesIn(document: PDFDocument): { files: Uint8Array[]; hasPictures: boolean } {
  const streams = new Set<PDFStream>()
  let hasPictures = false
  for (const place of placesIn(document)) {
    const { value } = place
    if (!(value instanceof PDFStream)) continue
    hasPictures ||= at(value.dict, 'Subtype') === name('Image')
    if (kindOfStream(place, value) === 'attached') streams.add(value)
  }
  return { files: Array.from(streams, unpacked), hasPictures }
}

async function textsOfPdf(bytes: Uint8Array, room: Room, depth: number): Promise<TextsOfFile> {
  try {
    const document = await open(bytes)
    const pages = await readPages(bytes, document)
    const unseen = await readUnseen(document)
    const drawn = [...pages, ...unseen.map(({ text }) => text)].flatMap(({ readings }) =>
      readings.map(({ text }) => text),
    )
    const said = Array.from(saidIn(document), ({ texts }) => texts).flat()
    const { files, hasPictures } = filesIn(document)
    const inside = await textsOfAll(files, (file) => textsOfFile(file, room, depth + 1))
    const isRead =
      pages.every(({ letters }) => letters.every(({ isReadable }) => isReadable)) &&
      !unseen.some(hidesText)
    return {
      texts: [...drawn, ...said, ...inside.texts],
      isWhole: inside.isWhole && isRead && !hasPictures,
    }
  } catch {
    return UNREADABLE
  }
}

export async function textsOfFile(
  bytes: Uint8Array,
  room: Room = { bytes: MOST_BYTES },
  depth = 0,
): Promise<TextsOfFile> {
  if (depth > MOST_FILES_INSIDE || bytes.length > MOST_BYTES) return UNREADABLE
  if (!bytes.length) return { texts: [], isWhole: true }
  if (startsWith(bytes, '%PDF-')) {
    const earlier = versionsOf(bytes).slice(0, -1)
    return textsOfAll([bytes, ...earlier], (version) => textsOfPdf(version, room, depth))
  }
  if (startsWith(bytes, 'PK')) return textsOfZip(bytes, room, depth)
  return textsOfText(bytes)
}
