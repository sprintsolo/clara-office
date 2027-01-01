import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as ort from 'onnxruntime-web/wasm'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createEngine, type Engine, type Pixels } from '../ocr/engine'
import { linesFrom } from '../ocr/words'

type Recognition = Awaited<ReturnType<Engine['recognize']>>
type Box = Recognition['lines'][number]['box']

interface Letter {
  text: string
  word: Box
  startsWord: boolean
  startsLine: boolean
}

const PIXELS_PER_POINT = 175 / 72
const PIXELS_PER_POINT_OF_SMALL_PRINT = 200 / 72

const local = (path: string) => readFileSync(new URL(path, import.meta.url))
const model = (name: string) => gunzipSync(local(`../ocr/models/${name}.onnx.gz`))

const words = local('./samples/ocr/words.tsv').toString().trimEnd().split('\n')

function page(name: string): Pixels {
  const { data, width, height } = PNG.sync.read(local(`./samples/ocr/${name}.png`))
  return { data: Uint8ClampedArray.from(data), width, height }
}

function drawnOn(name: string): Letter[] {
  let lastLine = ''
  return words
    .map((word) => word.split('\t'))
    .filter(([sample]) => sample === name)
    .flatMap(([, line, text, ...edges]) => {
      const [x0, y0, x1, y1] = edges.map(Number) as [number, number, number, number]
      const startsLine = line !== lastLine
      lastLine = line!
      return [...text!].map((letter, index) => ({
        text: letter,
        word: { x0, y0, x1, y1 },
        startsWord: index === 0,
        startsLine: startsLine && index === 0,
      }))
    })
}

function readOn({ lines }: Recognition, { width, height }: Pixels): Letter[] {
  return lines.flatMap(({ chars }) =>
    chars!.flatMap(({ text, box }, index) =>
      text === ' '
        ? []
        : {
            text,
            word: {
              x0: box.x0 * width,
              y0: (1 - box.y1) * height,
              x1: box.x1 * width,
              y1: (1 - box.y0) * height,
            },
            startsWord: index === 0 || chars![index - 1]!.text === ' ',
            startsLine: index === 0,
          },
    ),
  )
}

function compare(drawn: Letter[], read: Letter[]) {
  const cost = drawn.map(() => new Array<number>(read.length).fill(0))
  const costAt = (i: number, j: number) => (i < 0 ? j + 1 : j < 0 ? i + 1 : cost[i]![j]!)
  const changed = (i: number, j: number) => (drawn[i]!.text === read[j]!.text ? 0 : 1)
  for (let i = 0; i < drawn.length; i++) {
    for (let j = 0; j < read.length; j++) {
      cost[i]![j] = Math.min(
        costAt(i - 1, j - 1) + changed(i, j),
        costAt(i - 1, j) + 1,
        costAt(i, j - 1) + 1,
      )
    }
  }
  const readFor = new Map<Letter, Letter>()
  let i = drawn.length - 1
  let j = read.length - 1
  while (i >= 0 && j >= 0) {
    if (costAt(i, j) === costAt(i - 1, j - 1) + changed(i, j)) readFor.set(drawn[i--]!, read[j--]!)
    else if (costAt(i, j) === costAt(i - 1, j) + 1) i--
    else j--
  }
  return { wrongLetters: costAt(drawn.length - 1, read.length - 1), readFor }
}

function measure(name: string, recognition: Recognition, picture: Pixels) {
  const drawn = drawnOn(name)
  const { wrongLetters, readFor } = compare(drawn, readOn(recognition, picture))
  const insideLines = drawn.filter((letter) => !letter.startsLine && readFor.has(letter))
  const isWrongSpace = (letter: Letter) => letter.startsWord !== readFor.get(letter)!.startsWord
  return {
    wrongLetters: wrongLetters / drawn.length,
    wrongSpaces:
      insideLines.filter(isWrongSpace).length /
      insideLines.filter((letter) => letter.startsWord).length,
    boxes: drawn
      .filter((letter) => letter.startsWord && readFor.get(letter)?.startsWord)
      .map((letter) => ({ drawn: letter.word, read: readFor.get(letter)!.word })),
  }
}

const isInside = (box: Box, x: number, y: number) =>
  x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1
const middleOf = ({ y0, y1 }: Box) => (y0 + y1) / 2
const spreadOf = (values: number[]) => Math.max(...values) - Math.min(...values)

function painted(
  width: number,
  height: number,
  color: (x: number, y: number) => readonly [number, number, number],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(color(x, y), (y * width + x) * 4)
  }
  return { data, width, height }
}

function withGrain({ data, width, height }: Pixels, strength: number): Pixels {
  let seed = 1
  const grain = () => {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647 - 0.5) * 2 * strength
  }
  return painted(width, height, (x, y) => {
    const level = data[(y * width + x) * 4]! + grain()
    return [level, level, level]
  })
}

let engine: Engine

beforeAll(async () => {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = Uint8Array.from(
    local('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'),
  ).buffer
  engine = await createEngine(ort, {
    findText: model('find-text'),
    readKorean: model('read-korean'),
    letters: local('../ocr/models/letters.txt').toString().trimEnd().split('\n'),
  })
})

afterAll(() => engine.release())

describe('a scanned page', () => {
  test.each([
    ['notice', 'prose in Korean and English'],
    ['columns', 'two columns, one after the other'],
    ['columns-turned-left', 'a page that lay crooked on the scanner'],
    ['table', 'a ruled table, row by row'],
    ['small-print', 'letters of 8.5 points'],
  ])('%s: %s', async (name) => {
    const picture = page(name)
    const recognition = await engine.recognize(picture, 'seen')

    const { wrongLetters, wrongSpaces, boxes } = measure(name, recognition, picture)
    expect(wrongLetters).toBeLessThanOrEqual(0.01)
    expect(wrongSpaces).toBeLessThanOrEqual(0.03)

    const point = name === 'small-print' ? PIXELS_PER_POINT_OF_SMALL_PRINT : PIXELS_PER_POINT
    for (const { drawn, read } of boxes) {
      expect(isInside(drawn, (read.x0 + read.x1) / 2, middleOf(read))).toBe(true)
      expect(Math.abs(read.x0 - drawn.x0)).toBeLessThan(2 * point)
      expect(Math.abs(read.x1 - drawn.x1)).toBeLessThan(2 * point)
    }
    expect(recognition.paperShare).toBeGreaterThan(0.8)
  })

  test('can have blue letters', async () => {
    const { data, width, height } = page('small-print')
    const picture = painted(width, height, (x, y) => {
      const level = data[(y * width + x) * 4]!
      return [level, level, 255]
    })
    const recognition = await engine.recognize(picture, 'seen')

    const { wrongLetters, wrongSpaces } = measure('small-print', recognition, picture)
    expect(wrongLetters).toBeLessThanOrEqual(0.01)
    expect(wrongSpaces).toBeLessThanOrEqual(0.03)
  })

  test('can have the grain of a poor scanner', async () => {
    const picture = withGrain(page('small-print'), 45)
    const recognition = await engine.recognize(picture, 'seen')

    const { wrongLetters, wrongSpaces } = measure('small-print', recognition, picture)
    expect(wrongLetters).toBeLessThanOrEqual(0.02)
    expect(wrongSpaces).toBeLessThanOrEqual(0.05)
  })
})

test('a tilted table is levelled for the converter to Word', async () => {
  const picture = page('table-turned-right')
  const { lines } = await engine.recognize(picture, 'levelled')

  const [title, ...cells] = lines
  expect(title!.text).toBe('2026년 비품 구입 내역')
  const rows = Array.from({ length: 10 }, (_, row) => cells.slice(row * 4, row * 4 + 4))
  expect(rows.map((row) => row[3]?.text)).toEqual([
    '금액',
    '1,234,000',
    '2,790,000',
    '3,540,600',
    '987,500',
    '1,408,000',
    '513,900',
    '671,000',
    '260,800',
    '11,405,800',
  ])
  for (const row of rows) {
    expect(spreadOf(row.map(({ box }) => middleOf(box)))).toBeLessThan(0.0001)
  }
  const points = (share: number) => (share * picture.width) / PIXELS_PER_POINT
  expect(points(spreadOf(rows.map((row) => row[1]!.box.x0)))).toBeLessThan(2)
  expect(points(spreadOf(rows.slice(1).map((row) => row[3]!.box.x1)))).toBeLessThan(2)
})

test('each letter has the box of its word, and a space has a box of its own', async () => {
  const { lines } = await engine.recognize(page('small-print'), 'seen')

  for (const { text, chars, confidence } of lines) {
    expect(chars!.map((char) => char.text)).toEqual([...text])
    expect(confidence).toBeGreaterThan(0.5)
    expect(confidence).toBeLessThanOrEqual(1)
    const boxes = chars!.map((char) => JSON.stringify(char.box))
    chars!.forEach((char, index) => {
      if (char.text === ' ') expect(char.box).toEqual({ x0: 0, y0: 1, x1: 0, y1: 1 })
      else if (index && chars![index - 1]!.text !== ' ') expect(boxes[index]).toBe(boxes[index - 1])
    })
  }
})

describe('a letter that stands alone', () => {
  const [width, height] = [60, 48]
  function readAlone(column: number, rows: { from: number; to: number }) {
    const pixels = new Uint8Array(width * height)
    for (let row = rows.from; row < rows.to; row++) {
      pixels.fill(1, row * width + 30, row * width + 40)
    }
    const strip = { x: 0, y: 0, angle: 0, left: 0, right: width, top: 0, bottom: height }
    const letters = [{ text: '4', confidence: 1, column }]
    return linesFrom([{ strip, letters, ink: { width, height, pixels } }])[0]!
  }

  test.each([4, 35, 58])('has the width of its ink when it was seen at column %i', (column) => {
    const [word] = readAlone(column, { from: 12, to: 36 }).words
    expect(word).toEqual({ text: '4', left: 30, right: 40 })
  })

  test.each([1, 2, 7])('has the usual size when only %i rows have ink', (rows) => {
    const { em, baseline } = readAlone(35, { from: 20, to: 20 + rows })
    expect(em).toBeCloseTo(0.74 * height)
    expect(baseline).toBeGreaterThan(height / 2)
  })
})

describe('a picture without text', () => {
  test('of an empty page has no lines', async () => {
    const empty = painted(1446, 2048, () => [250, 250, 250])
    expect(await engine.recognize(empty, 'seen')).toEqual({ lines: [], paperShare: 1 })
  })

  test('that is a photo has little paper', async () => {
    const hills = painted(1200, 900, (x, y) => [
      90 + 60 * Math.sin(x / 70),
      120 + 50 * Math.sin(y / 50 + x / 200),
      140 - y / 12,
    ])
    expect((await engine.recognize(hills, 'levelled')).paperShare).toBeLessThan(0.1)
  })

  test.each([
    [1, 1],
    [20, 20],
    [6000, 30],
    [8, 3000],
  ])('can be %i x %i pixels', async (width, height) => {
    const picture = painted(width, height, (x) => (x % 7 ? [250, 250, 250] : [20, 20, 20]))
    const { lines } = await engine.recognize(picture, 'levelled')
    expect(Array.isArray(lines)).toBe(true)
  })
})
