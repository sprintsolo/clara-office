import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import type { RedactPattern } from '../../apps/pdf/src/renderer/redact-patterns'
import type { SearchIndex } from '../../apps/pdf/src/renderer/search'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import type { Rect } from '../pdf/redact/rects'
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

const cells = (y: number, ...words: [word: string, x: number][]) =>
  words.map(([word, x]) => text(word, x, y)).join('')

type Font = { widthOf: (letter: string) => number; box?: string; lead?: number; mode?: 0 | 3 }
function inFont(
  lines: readonly string[],
  { widthOf, box = '[0 0 1000 1000]', lead = 0, mode = 0 }: Font,
) {
  const all = [...new Set(lines.join(''))]
  const codeOf = (letter: string) => (all.indexOf(letter) + 1).toString(16).padStart(4, '0')
  const program = trueTypeOf(
    all.map((letter, index) => ({
      name: `g${index + 1}`,
      code: 0xe000 + index,
      unicode: letter.length > 1 ? 0xe800 + index : letter.charCodeAt(0),
      width: widthOf(letter),
      box: letter === ' ' ? [0, 0, 0, 0] : [50, 0, widthOf(letter) - 50, 700],
    })),
  )
  const said = all.map(
    (letter) => `<${codeOf(letter)}> <${Buffer.from(letter, 'utf16le').swap16().toString('hex')}>`,
  )
  const objects = [
    '<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+W /Encoding /Identity-H /DescendantFonts [101 0 R] /ToUnicode 104 0 R >>',
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+W /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /W [1 [${all.map(widthOf).join(' ')}]] /CIDToGIDMap /Identity /FontDescriptor 102 0 R >>`,
    `<< /Type /FontDescriptor /FontName /AAAAAA+W /Flags 4 /FontBBox ${box} /ItalicAngle 0 /Ascent 900 /Descent 0 /CapHeight 700 /StemV 80 /FontFile2 103 0 R >>`,
    stream(program),
    stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <0000> <ffff> endcodespacerange
${said.length} beginbfchar
${said.join('\n')}
endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`),
  ]
  const draw = (words: string, row: number) =>
    `BT /W 12 Tf ${mode} Tr 20 ${200 - lead * row} Td <${[...words].map(codeOf).join('')}> Tj ET\n`
  return pdfOf([{ drawing: lines.map(draw).join(''), fonts: '/W 100 0 R' }], objects)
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
      'in cells of their own that repeat digits',
      [
        {
          drawing: cells(200, ['Tel', 20], ['010', 60], ['5555', 100], ['5555', 140], ['Kim', 200]),
        },
      ],
      ['Tel Kim'],
    ],
    [
      'in a cell that begins like another line ends',
      [
        {
          drawing:
            text('Member since 2001', 20, 230) +
            cells(200, ['010', 100], ['1234', 140], ['5678', 180], ['Kim', 240]),
        },
      ],
      ['Member since 2001\nKim'],
    ],
    [
      'upside down and close to the same number',
      [
        {
          drawing:
            text(`iii ${NUMBER} WW`, 250, 200, '-1 0 0 -1') +
            text(`iii ${NUMBER} WW`, 250, 186, '-1 0 0 -1'),
        },
      ],
      ['iii WW\niii WW'],
    ],
    [
      'behind spaces, close under the same number',
      [{ drawing: text(NUMBER, 20, 200) + text(`      ${NUMBER} ii`, 20, 188) }],
      ['ii'],
    ],
    [
      'between italic letters that reach far over their places',
      [{ drawing: inItalics(`for ${NUMBER} if`), fonts: ITALIC }],
      ['for if'],
    ],
    [
      'in letters that are slanted without their line',
      [{ drawing: text(`fWf ${NUMBER} WfW`, 20, 200, '1 0 0.36 1') }],
      ['fWf\nWfW'],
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
    const file = inFont([`담당자 ${NUMBER} 입니다`], { widthOf: wideInKorean })
    expect((await redactFound(file, 'phone')).texts).toEqual(['담당자 입니다'])
  })

  test('whole under a narrow letter of a font that says it is very high', async () => {
    const file = inFont(['l', `${NUMBER} 번호로`], {
      widthOf: (letter) => (letter === 'l' ? 250 : wideInKorean(letter)),
      box: '[-1002 -1048 2928 1808]',
      lead: 15,
    })
    const [found] = searchInIndex(await indexOf(file), NUMBER)
    expect(found!.rects[0]![0]).toBeCloseTo(20, 1)
    expect((await redactFound(file, 'phone')).texts).toEqual(['l\n번호로'])
  })

  test('after a sign of two units', async () => {
    const file = inFont(['📞', `Tel ${NUMBER} 입니다`], { widthOf: wideInKorean, lead: 20 })
    expect((await redactFound(file, 'phone')).texts).toEqual(['📞\nTel 입니다'])
  })

  test.each([
    ['as anybody sees them', 0, '연락처 번호로'],
    ['as nobody sees them', 3, '연락처 번호로'],
  ] as const)('between lines of a font that says it is very high, %s', async (_, mode, left) => {
    const [above, below] = ['담당자 부장 서울 본사', '주소는 서울시 강남구 입니다']
    const file = inFont([above, `연락처 ${NUMBER} 번호로`, below], {
      widthOf: wideInKorean,
      box: '[-1002 -1048 2928 1808]',
      lead: 15,
      mode,
    })
    expect((await redactFound(file, 'phone')).texts).toEqual([`${above}\n${left}\n${below}`])
  })

  test.each([
    ['in the middle', `םוי ${NUMBER} ונילא`],
    ['at the start', `םוי ונילא ${NUMBER}`],
    ['at the end', `${NUMBER} םוי ונילא`],
  ])('on a line from the right, %s', async (_, words) => {
    const file = inFont([words], { widthOf: wideInHebrew })
    const [left] = (await redactFound(file, 'phone')).texts
    expect([...left!.replace(/\s/g, '')].sort()).toEqual([...'םויונילא'].sort())
  })

  test('under a stamp', async () => {
    const stamp = stream(
      new Uint8Array([255]),
      '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8',
    )
    const drawing = `${text(`Call(Kim/${NUMBER}/Seoul) now`, 20, 200)}q 40 0 0 40 130 190 cm /Stamp Do Q\n`
    const file = pdfOf([{ drawing, resources: '/XObject << /Stamp 100 0 R >>' }], [stamp])
    expect((await redactFound(file, 'phone')).texts).toEqual(['Call(Kim/ /Seoul) now'])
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

describe('text that lies so close over the same text that its letters are not known', () => {
  const words = `\\(Tel\\) ${NUMBER} [jg]`
  const wider = (share: number) => (words: string) =>
    `BT /F 12 Tf 3 Tr ${share} Tz 20 200 Td (${words}) Tj ET\n`
  const under = (words: string) => text(words, 20, 189) + text(words, 20, 178)
  test.each([
    ['under it', words, under, 2],
    ['under it, and ends in a space', `${words} `, under, 2],
    ['much wider, and nobody sees it', words, wider(115), 1],
    ['a little wider, and nobody sees it', words, wider(104), 1],
    ['wider and ends in a space', `${words} `, wider(115), 1],
  ])('is left to the person, who is told, %s', async (_, words, again, rotated) => {
    const index = await indexOf(pdfOf([{ drawing: text(words, 20, 200) + again(words) }]))
    const marks = patternMarks(findPatternsInIndex(index, ['phone']), ROOM)
    expect(marks).toMatchObject({ hits: 1, rotated })
  })
})

test('a document that lost pages meanwhile is not asked for them for ever', async () => {
  const index = async (left: number) => {
    const document = await documentOf(pdfOf([line('(a) Tj'), line('(b) Tj'), line('(c) Tj')]))
    const answer = await lettersOfPages(pdfOf([line('(a) Tj')]), 0, 1)
    const asked = vi.spyOn(ipcRenderer, 'invoke').mockReset()
    asked.mockResolvedValue([]).mockResolvedValueOnce(answer.slice(0, left))
    await createSearchIndexCache().get(document)
    return asked.mock.calls.length
  }
  expect([await index(0), await index(1)]).toEqual([1, 1])
})

describe('on a scan, where nothing tells the places of letters', () => {
  const unseen = (words: string) => line(`3 Tr (${words}) Tj`)

  test('the whole word is redacted', async () => {
    const file = pdfOf([unseen(`WWW Tel:${NUMBER}/ILL now`)])
    expect((await redactFound(file, 'phone')).texts).toEqual(['WWW now'])
  })

  test('recognized words that are not saved yet are taken whole, too', async () => {
    const [page] = await indexOf(pdfOf([line('() Tj')]))
    expect(page).toMatchObject({ text: '' })
    const marksOf = (word: string, [x, y, w, h]: Rect, other: Rect) => {
      const text = `${word} Tel:${NUMBER}`
      const items = [
        { start: 0, end: word.length, x: other[0], y: other[1], w: other[2], h: other[3] },
        { start: word.length + 1, end: text.length, x, y, w, h },
      ]
      const recognized = { text, lower: text.toLowerCase(), items }
      const patterns: RedactPattern[] = ['phone', 'date']
      const { marks } = patternMarks(findPatternsInIndex([recognized], patterns), ROOM)
      return marks.map(({ rect }) => rect)
    }
    const long: Rect = [60, 200, 100, 10]
    expect(marksOf('Call', long, [20, 200, 30, 10])).toEqual([[59, 200, 161, 210]])
    expect(marksOf('5 May 2024', long, [20, 180, 6, 10])[0]).toEqual([59, 200, 161, 210])
    expect(marksOf('5 May 2024', long, [20, 180, 6, 10])[1]).toEqual([19, 180, 27, 190])
    expect(marksOf('I', long, [20, 20, 40, 140])).toEqual([[59, 200, 161, 210]])
    const upright: Rect = [200, 60, 10, 100]
    expect(marksOf('Call', upright, [200, 20, 10, 30])).toEqual([[200, 59, 210, 161]])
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
