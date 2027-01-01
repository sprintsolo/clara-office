import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import type { RedactPattern } from '../../apps/pdf/src/renderer/redact-patterns'
import type { SearchIndex } from '../../apps/pdf/src/renderer/search'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import { lettersOfPages } from '../pdf/redact/letters'
import { ipcRenderer } from '../runtime/electron-renderer'
import {
  createSearchIndexCache,
  findPatternsInIndex,
  patternMarks,
  searchInIndex,
} from '../runtime/stub/pdf-search'
import { trueTypeOf } from './small-fonts'

const NUMBER = '010-1234-5678'
const ROOM = 1000

const documentOf = (file: Uint8Array) => getDocument({ data: file.slice(), verbosity: 0 }).promise
async function textsOf(file: Uint8Array): Promise<string[]> {
  const document = await documentOf(file)
  const pages = Array.from({ length: document.numPages }, async (_, index) => {
    const { items } = await (await document.getPage(index + 1)).getTextContent()
    const words = items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
    return words.join('').replace(/ +/g, ' ').trim()
  })
  return Promise.all(pages)
}

const answerFrom = (file: Uint8Array) =>
  vi
    .spyOn(ipcRenderer, 'invoke')
    .mockImplementation(async (_channel, from, to) =>
      lettersOfPages(file, from as number, to as number),
    )
async function indexOf(file: Uint8Array): Promise<SearchIndex> {
  answerFrom(file)
  return createSearchIndexCache().get(await documentOf(file))
}
async function redactFound(file: Uint8Array, ...patterns: RedactPattern[]) {
  const found = patternMarks(findPatternsInIndex(await indexOf(file), patterns), ROOM)
  const areas = found.marks.map(({ pageIndex, rect }) => ({ page: pageIndex, rect }))
  const { bytes } = await redactForGood(file, areas, {
    elsewhere: 'keep',
    unreadableFiles: 'refuse',
  })
  return { ...found, texts: await textsOf(bytes) }
}

function fontWith(letters: string, widthOf: (letter: string) => number) {
  const all = [...new Set(letters)]
  const codeOf = (letter: string) => (all.indexOf(letter) + 1).toString(16).padStart(4, '0')
  const program = trueTypeOf(
    all.map((letter, index) => ({
      name: `g${index + 1}`,
      code: 0xe000 + index,
      unicode: letter.charCodeAt(0),
      width: widthOf(letter),
      box: letter === ' ' ? [0, 0, 0, 0] : [50, 0, widthOf(letter) - 50, 700],
    })),
  )
  const said = all.map(
    (letter) => `<${codeOf(letter)}> <${letter.charCodeAt(0).toString(16).padStart(4, '0')}>`,
  )
  const objects = [
    '<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+W /Encoding /Identity-H /DescendantFonts [101 0 R] /ToUnicode 104 0 R >>',
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+W /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /W [1 [${all.map(widthOf).join(' ')}]] /CIDToGIDMap /Identity /FontDescriptor 102 0 R >>`,
    '<< /Type /FontDescriptor /FontName /AAAAAA+W /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent 0 /CapHeight 700 /StemV 80 /FontFile2 103 0 R >>',
    stream(program),
    stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <0000> <ffff> endcodespacerange
${said.length} beginbfchar
${said.join('\n')}
endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`),
  ]
  const draw = (words: string) =>
    `BT /W 12 Tf 20 200 Td <${[...words].map(codeOf).join('')}> Tj ET\n`
  return pdfOf([{ drawing: draw(letters), fonts: '/W 100 0 R' }], objects)
}
const wideInKorean = (letter: string) =>
  /[가-힣]/.test(letter) ? 1000 : letter === ' ' ? 250 : 550
const wideInHebrew = (letter: string) => (/[א-ת]/.test(letter) ? 400 : letter === ' ' ? 250 : 600)

const inItalics = (words: string) => `BT /I 12 Tf 20 200 Td (${words}) Tj ET\n`
const ITALIC = '/I << /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>'
const line = (operators: string) => ({ drawing: `BT /F 12 Tf 20 200 Td ${operators} ET\n` })

describe('all letters of a found number are redacted, and none beside them', () => {
  test.each([
    [
      'after narrow letters',
      [line(`(Illinois billing office: ${NUMBER}) Tj`)],
      ['Illinois billing office:'],
    ],
    [
      'before wide letters',
      [line(`(Call ${NUMBER} \\(WORKING HOURS ONLY, MONDAY\\)) Tj`)],
      ['Call (WORKING HOURS ONLY, MONDAY)'],
    ],
    [
      'between slanted letters',
      [{ drawing: inItalics(`fWf ${NUMBER} fjfj`), fonts: ITALIC }],
      ['fWf fjfj'],
    ],
    ['with letters set apart', [line(`1 Tc (WWW ${NUMBER} iiii) Tj`)], ['WWW iiii']],
    [
      'in pieces',
      [line('[(WWW ) -200 (010) 40 (-12) -30 (34-)] TJ (56) Tj [(78) -400 (iiii)] TJ')],
      ['WWW iiii'],
    ],
    [
      'close above another line',
      [{ drawing: text(`WWW ${NUMBER} ii`, 20, 200) + text('QUITE CLOSE UNDER IT', 20, 189) }],
      ['WWW ii\nQUITE CLOSE UNDER IT'],
    ],
    [
      'on a page that is turned',
      [{ ...line(`(WWW ${NUMBER} iiii) Tj`), entries: '/Rotate 90' }],
      ['WWW iiii'],
    ],
    [
      'on a page that is cut to a part of it',
      [{ ...line(`(WWW ${NUMBER} iiii) Tj`), entries: '/CropBox [10 100 300 250]' }],
      ['WWW iiii'],
    ],
    [
      'on several pages',
      [line(`(iii ${NUMBER} WW) Tj`), line('(nothing) Tj'), line(`(WWW ${NUMBER} ii) Tj`)],
      ['iii WW', 'nothing', 'WWW ii'],
    ],
  ])('%s', async (_, pages, left) => {
    expect((await redactFound(pdfOf(pages), 'phone')).texts).toEqual(left)
  })

  test('in an address', async () => {
    const file = pdfOf([line('(Mail: kim@example.com, WILLIAM) Tj')])
    expect((await redactFound(file, 'email')).texts).toEqual(['Mail: , WILLIAM'])
  })

  test('between Korean letters', async () => {
    const file = fontWith(`담당자 ${NUMBER} 입니다`, wideInKorean)
    expect((await redactFound(file, 'phone')).texts).toEqual(['담당자 입니다'])
  })

  test('on a line from the right', async () => {
    const file = fontWith(`םוי ${NUMBER} ונילא`, wideInHebrew)
    const [left] = (await redactFound(file, 'phone')).texts
    expect([...left!.replace(/ /g, '')].sort()).toEqual([...'םויונילא'].sort())
  })
})

test('each of many numbers on a page is redacted at its own place', async () => {
  const lines = Array.from({ length: 20 }, (_, index) =>
    text(`${'iW'.repeat(index)} ${NUMBER} ${'W'.repeat(index % 7)}`, 20, 280 - 13 * index),
  )
  const file = pdfOf([{ drawing: lines.join(''), size: [600, 300] }])
  const { texts, hits } = await redactFound(file, 'phone')
  expect(hits).toBe(20)
  expect(texts[0]).not.toMatch(/[\d-]/)
  expect(texts[0]!.match(/[iW]/g)).toHaveLength(lines.join('').match(/[iW]/g)!.length)
})

test('a number on a tilted line is left to the person, who is told', async () => {
  const tilted = pdfOf([{ drawing: text(`WWW ${NUMBER}`, 20, 100, '0.94 0.34 -0.34 0.94') }])
  expect(await redactFound(tilted, 'phone')).toMatchObject({ marks: [], hits: 0, rotated: 1 })
})

describe('on a scan, where nothing tells the places of letters', () => {
  const unseen = (words: string) => line(`3 Tr (${words}) Tj`)

  test('the whole word is redacted', async () => {
    const file = pdfOf([unseen(`WWW Tel:${NUMBER}/ILL now`)])
    expect((await redactFound(file, 'phone')).texts).toEqual(['WWW now'])
  })

  test('recognized words that are not saved yet are taken whole, too', async () => {
    const [page] = await indexOf(pdfOf([line('() Tj')]))
    const words = [
      { text: 'Call', x: 20, w: 30 },
      { text: `Tel:${NUMBER}`, x: 60, w: 100 },
      { text: 'now', x: 170, w: 30 },
    ]
    let said = ''
    const items = words.map(({ text, x, w }) => {
      const start = said.length
      said += `${text} `
      return { start, end: start + text.length, x, y: 200, w, h: 10 }
    })
    const recognized = { text: said, lower: said.toLowerCase(), items }
    expect(page).toMatchObject({ text: '' })
    const { marks } = patternMarks(findPatternsInIndex([recognized], ['phone']), ROOM)
    expect(marks).toEqual([{ pageIndex: 0, rect: [59, 200, 161, 210] }])
  })
})

describe('without the places of the letters', () => {
  const file = pdfOf([line(`(Call ${NUMBER}) Tj`)])
  async function indexWithout() {
    const invoke = vi.spyOn(ipcRenderer, 'invoke').mockRejectedValue(new Error('no connection'))
    const [cache, document] = [createSearchIndexCache(), await documentOf(file)]
    const index = await cache.get(document)
    return { index, again: () => (invoke.mockRestore(), answerFrom(file), cache.get(document)) }
  }

  test('a search still finds the words', async () => {
    const { index } = await indexWithout()
    expect(searchInIndex(index, NUMBER)).toHaveLength(1)
  })

  test('nothing is marked, and the reason is given', async () => {
    const { index } = await indexWithout()
    expect(() => findPatternsInIndex(index, ['phone'])).toThrow('no connection')
  })

  test('the next search asks for them again', async () => {
    const { again } = await indexWithout()
    expect(findPatternsInIndex(await again(), ['phone'])).toHaveLength(1)
  })
})

test('a search shows the letters that it found', async () => {
  const index = await indexOf(pdfOf([line('(iiiiiiii WWWW iiii) Tj')]))
  const [{ rects }] = searchInIndex(index, 'wwww') as [{ rects: number[][] }]
  const [left, , right] = rects[0]!
  const [NARROW, SPACE, WIDE] = [0.222 * 12, 0.278 * 12, 0.944 * 12]
  expect(left).toBeCloseTo(20 + 8 * NARROW + SPACE, 1)
  expect(right).toBeCloseTo(20 + 8 * NARROW + SPACE + 4 * WIDE, 1)
})
