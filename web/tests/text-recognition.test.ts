import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import { applyTextInserts, loadPdfium } from '../../apps/pdf/src/main/text-edit'
import { buildOcrBakeInserts as textOfLines } from '../../apps/pdf/src/renderer/ocr-bake'
import {
  renderPageForOcr as drawLikeOnScreen,
  runAutoOcr as recognizeScans,
  type OcrWord,
} from '../../apps/pdf/src/renderer/ocr-layer'
import type { TextInsertInput } from '../../apps/pdf/src/shared/ipc'
import { convertPdfToDocx } from '../../packages/pdf2docx/src'
import { ocrLinesToChars, type OcrLine } from '../../packages/pdf2docx/src/ocr'
import { buildOcrBakeInserts } from '../ocr/ocr-bake'
import { goOnWith } from '../ocr/interrupted-pass'
import { renderPageForOcr, runAutoOcr } from '../ocr/ocr-layer'
import { ipcRenderer } from '../runtime/electron-renderer'
import { MAY_RECOGNIZE } from '../runtime/pdf-channels'
import { createSearchIndexCache } from '../runtime/stub/pdf-search'
import { linesOn, scanOf, tablesIn, type DrawnWord } from './scans'

vi.mock('../../apps/pdf/src/main/font-locate', () => import('../runtime/stub/pdf-font-locate'))
vi.mock('../runtime/fetch-sync', () => ({
  fetchSync: (url: string) =>
    readFileSync(
      url.startsWith('/@fs/')
        ? new URL(`file://${url.slice('/@fs'.length)}`)
        : new URL(`..${url}`, import.meta.url),
    ),
}))

/** Without a canvas, GenOffice takes half of the font size for the width of a letter. */
const createElement = vi.fn((): unknown => ({ getContext: () => null }))
vi.stubGlobal('document', { createElement })

const PAGE = { pw: 400, ph: 200, rot: 0 }
const word = (text: string, left: number, right: number): OcrWord => ({
  text,
  rect: [left, 100, right, 112],
  spaceAfter: true,
})
const IN_TWO_COLUMNS = [word('first', 20, 60), word('column', 66, 110), word('second', 250, 300)]

async function startsInFile(write: typeof textOfLines): Promise<Record<string, number>> {
  const document = await PDFDocument.create()
  document.addPage([PAGE.pw, PAGE.ph])
  const inserts = write(0, IN_TWO_COLUMNS, PAGE).map((insert) => ({ ...insert, font: 'arial' }))
  const { bytes } = await applyTextInserts(await document.save(), inserts)
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const { items } = await (await (await loading.promise).getPage(1)).getTextContent()
  await loading.destroy()
  return Object.fromEntries(
    items.flatMap((item) => ('str' in item ? [[item.str.trim(), item.transform[4]]] : [])),
  )
}

test('each recognized word is saved where it is on the page', async () => {
  const starts = await startsInFile(buildOcrBakeInserts)
  expect(starts).toMatchObject({ first: 20, column: 66, second: 250 })

  const inLargerUnits = buildOcrBakeInserts(0, IN_TWO_COLUMNS, { ...PAGE, userUnit: 2 })
  expect(inLargerUnits).toEqual(buildOcrBakeInserts(0, IN_TWO_COLUMNS, PAGE))
})

/** A browser asks for no picture of a tab behind another one. */
async function drawnBehindAnotherTab(draw: typeof drawLikeOnScreen): Promise<string | null> {
  const loading = getDocument({ data: new Uint8Array(await scanOf('table')), verbosity: 0 })
  const document = await loading.promise
  const page = await document.getPage(1)
  const [, , width, height] = page.view
  const factory = document.canvasFactory as { create(width: number, height: number): object }
  createElement.mockImplementationOnce(() => Object(factory.create(1, 1)).canvas)
  const waits = new Promise<string>((resolve) => {
    const requestAnimationFrame = () => (resolve('waits for the screen'), 0)
    vi.stubGlobal('window', { requestAnimationFrame })
  })
  return Promise.race([draw(document, 0, { pw: width!, ph: height!, rot: 0 }), waits])
}

test('a page is drawn while the tab is behind another one', async () => {
  const picture = await drawnBehindAnotherTab(renderPageForOcr)
  expect(Buffer.from(picture!, 'base64').subarray(1, 4).toString()).toBe('PNG')
})

type Pass = Parameters<typeof recognizeScans>[0]
async function passOver(ocrPage: Pass['ocrPage']): Promise<Pass> {
  const loading = getDocument({ data: new Uint8Array(await scanOf('table')), verbosity: 0 })
  return {
    doc: await loading.promise,
    cache: createSearchIndexCache(),
    fromPage: () => 0,
    signal: new AbortController().signal,
    limit: Infinity,
    geom: () => PAGE,
    render: async () => 'a picture',
    ocrPage,
    onPage: () => {},
    onProgress: () => {},
  }
}
const broken = () => Promise.reject(new Error('the engine broke'))

test('an engine that breaks at every page is no page without text', async () => {
  vi.spyOn(ipcRenderer, 'invoke').mockResolvedValue(true)
  expect(await runAutoOcr(await passOver(broken))).toMatchObject({ stop: 'noEngine', done: 0 })
})

test('the places of letters are not asked for, which would download PDFium', async () => {
  const asked = vi.spyOn(ipcRenderer, 'invoke').mockReset().mockResolvedValue(true)
  await runAutoOcr(await passOver(async () => []))
  expect(asked.mock.calls).toEqual([[MAY_RECOGNIZE]])
})

test('pages that were read are not read again, and still count as recognized', async () => {
  vi.spyOn(ipcRenderer, 'invoke').mockResolvedValue(true)
  const line = { text: '합계', confidence: 1, box: [0.1, 0.5, 0.2, 0.6] }
  const read = vi.fn().mockResolvedValue([line])
  const pass = await passOver(read)
  const recognized = { stop: 'complete', done: 1, total: 1 }
  expect(await runAutoOcr(pass)).toMatchObject(recognized)
  expect(await runAutoOcr(pass)).toMatchObject(recognized)
  expect(read).toHaveBeenCalledTimes(1)
})

describe('a pass whose document is replaced', () => {
  const line = { text: '합계', confidence: 1, box: [0.1, 0.5, 0.2, 0.6] }
  async function isStartedAgain({ isSaving, isOver }: { isSaving: boolean; isOver: boolean }) {
    vi.spyOn(ipcRenderer, 'invoke').mockResolvedValue(true)
    const again = vi.fn()
    goOnWith(again, false)
    const shown = new AbortController()
    let isRead = () => {}
    const reading = new Promise<void>((resolve) => (isRead = resolve))
    const pass = await passOver(() => {
      goOnWith(again, isSaving)
      isRead()
      return isOver ? Promise.resolve([line as never]) : new Promise(() => {})
    })
    const ended = runAutoOcr({ ...pass, signal: shown.signal })
    await (isOver ? ended : reading)
    shown.abort()
    await runAutoOcr({ ...pass, limit: undefined })
    await new Promise((resolve) => setTimeout(resolve))
    return again.mock.calls.length === 1
  }

  test('by a save goes on, also when it ended while the file was written', async () => {
    expect(await isStartedAgain({ isSaving: true, isOver: false })).toBe(true)
    expect(await isStartedAgain({ isSaving: true, isOver: true })).toBe(true)
  })

  test('by a signed copy does not go on, and one that is over does not either', async () => {
    expect(await isStartedAgain({ isSaving: false, isOver: false })).toBe(false)
    expect(await isStartedAgain({ isSaving: false, isOver: true })).toBe(false)
  })
})

async function withWords(scan: Buffer, inserts: TextInsertInput[]): Promise<Uint8Array> {
  const { bytes, skipped } = await applyTextInserts(scan, inserts)
  expect(skipped).toEqual([])
  return bytes
}

async function rowsInWord(name: string, isSavedBefore = false): Promise<number> {
  const scan = await scanOf(name)
  const { width, height } = (await PDFDocument.load(scan)).getPage(0).getSize()
  const boxOf = (words: DrawnWord[]) => ({
    x0: Math.min(...words.map(({ left }) => left)) / width,
    x1: Math.max(...words.map(({ right }) => right)) / width,
    y0: 1 - Math.max(...words.map(({ bottom }) => bottom)) / height,
    y1: 1 - Math.min(...words.map(({ top }) => top)) / height,
  })
  const lines = linesOn(name).map((words) => ({
    text: words.map(({ text }) => text).join(' '),
    confidence: 1,
    box: boxOf(words),
  }))
  const recognized = linesOn(name)
    .flat()
    .map(({ text, left, top, right, bottom }): OcrWord => ({
      text,
      rect: [left, height - bottom, right, height - top],
      spaceAfter: true,
    }))
  const inserts = buildOcrBakeInserts(0, recognized, { pw: width, ph: height, rot: 0 })
  const file = isSavedBefore ? await withWords(scan, inserts) : scan
  const { docx } = await convertPdfToDocx(file, {
    pdfium: await loadPdfium(),
    ocr: () => ({ lines, paperShare: 0.9 }),
  })
  return tablesIn(docx)
    .flat()
    .filter((cells) => cells.filter(Boolean).length === 4).length
}

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('a word of the second column is saved beside its place', async () => {
    expect(await startsInFile(textOfLines)).not.toHaveProperty('second', 250)
  })

  test('a page is not drawn while the tab is behind another one', async () => {
    expect(await drawnBehindAnotherTab(drawLikeOnScreen)).toBe('waits for the screen')
  })

  test('an engine that breaks at every page counts as pages without text', async () => {
    expect(await recognizeScans(await passOver(broken))).toMatchObject({
      stop: 'complete',
      done: 0,
      total: 1,
    })
  })

  test('a redaction leaves out the recognized words that are not saved yet, and asks for no save', () => {
    const app = readFileSync(
      new URL('../../apps/pdf/src/renderer/App.tsx', import.meta.url),
      'utf8',
    )
    const [, guard] = app.match(/const requestRedactionSaveAs = (.*?)redactSaveFirst/s)!
    const [, request] = app.match(/const edits = applyingRedactions\s*\?(.*?)redactions:/s)!
    expect(guard).toContain('textInserts.length > 0')
    expect(guard).not.toMatch(/ocr/i)
    expect(request).toContain('textInserts: []')
  })

  test('recognized Korean text has a font without Korean letters', () => {
    const line: OcrLine = {
      text: '합계 금액',
      confidence: 1,
      box: { x0: 0.1, y0: 0.5, x1: 0.5, y1: 0.55 },
    }
    const fonts = ocrLinesToChars([line], 595, 842).map(({ fontFamily }) => fontFamily)
    expect(new Set(fonts)).toEqual(new Set(['SimSun']))
  })

  test('a tilted table is taken apart', async () => {
    const rows = linesOn('table').length / 4
    expect(await rowsInWord('table')).toBeGreaterThan(rows * 0.8)
    expect(await rowsInWord('table-turned-right')).toBeLessThan(rows / 2)
    expect(await rowsInWord('table', true)).toBeGreaterThan(rows * 0.8)
    expect(await rowsInWord('table-turned-right', true)).toBeLessThan(rows / 2)
  })
})
