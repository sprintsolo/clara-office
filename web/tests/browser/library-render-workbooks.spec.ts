import type {} from '@univerjs/sheets-ui/facade'
import { expect, type Page } from '@playwright/test'
import { PNG } from 'pngjs'
import type { Place, SheetPlace } from '../../library/render/contract'
import { open } from './editor'
import { everythingLoaded, letTestsReadCells, SHEET } from './grid'
import { read } from './printed'
import { changed, type Library, nothing, sample, test } from './render-package'

test.beforeEach(() => test.slow())
test.afterEach(({ library }) => expect(library.left()).toEqual(nothing))

for (const [name, sheets, texts] of [
  ['sales.xlsx', ['매출', '요약', '요약'], ['12월', '9,720,000', '지점별 매출']],
  ['moves.xlsx', ['Sales', 'Sales', 'Sum'], ['Chart Title', '190', '150']],
  ['marks.xlsx', ['Marks', 'Marks', 'Marks', 'Marks', 'Wide'], ['Shop 39', '9.6', '153']],
] as const)
  test(`${name} becomes a PDF with every sheet that is not hidden`, async ({ library }) => {
    const source = sample(name)
    const { files } = await library.rendered({ source, as: 'pdf' })
    const printed = await read(Buffer.from(files[0]!.bytes))
    expect(printed.sizes).toHaveLength(sheets.length)
    for (const text of texts) expect(printed.texts.join('\n')).toContain(text)
    const sheetsShown = files[0]!.shows.flatMap((place) => ('sheet' in place ? [place.sheet] : []))
    expect([...new Set(sheetsShown)]).toEqual([...new Set(sheets)])
  })

const placesOf = async (library: Library, source: Uint8Array, places: 'all' | readonly Place[]) =>
  (await library.rendered({ source, as: { pictures: places } })).files.map(({ page, shows }) => ({
    page,
    shows,
  }))

test('only the pages that hold a place become pictures, and each says its cells', async ({
  library,
}) => {
  const source = sample('marks.xlsx')
  const [first, second, , , wide] = await placesOf(library, source, 'all')
  const cells = (...ranges: string[]) => ranges.map((range) => ({ sheet: 'Marks', range }))
  expect(first!.shows).toEqual(cells('A1:H4', 'J1:M4', 'A6:H20', 'J6:M20'))
  expect(second!.shows).toEqual(cells('A1:H1', 'J1:M1', 'A21:H40', 'J21:M40'))
  expect(await placesOf(library, source, [{ sheet: 'Marks', range: 'B22' }])).toEqual([second])
  const repeated: Place = { sheet: 'Marks', range: 'B1' }
  expect(await placesOf(library, source, [repeated])).toEqual([first, second])
  expect(await placesOf(library, source, [{ sheet: 'Marks', range: 'C19' }])).toEqual([
    first,
    second,
  ])
  const hidden: Place[] = [{ sheet: 'Marks', range: 'B5' }, { sheet: 'Not shown' }]
  const part = { part: 'xl/worksheets/sheet2.xml' }
  expect(await placesOf(library, source, [...hidden, part])).toEqual([wide])
})

test('the places that a workbook does not have are named', async ({ library }) => {
  const missing: Place[] = [
    { sheet: 'marks' },
    { sheet: 'Marks', range: 'A0' },
    { sheet: 'Marks', range: 'XFE1' },
    { part: 'xl/worksheets/sheet9.xml' },
    { slide: 0 },
  ]
  expect(
    await library.answer({
      source: sample('marks.xlsx'),
      as: { pictures: [{ sheet: 'Marks', range: 'A1:B2' }, ...missing] },
    }),
  ).toMatchObject({ status: 'failed', step: 'address', places: missing })
})

type Tile = { redOverGreen: number; greenOverBlue: number; colour: number }

function tilesOf(picture: Uint8Array, rowsOfSheet: number, across: number): Tile[] {
  const { width, height, data } = PNG.sync.read(Buffer.from(picture))
  const chroma = (x: number, y: number): [redOverGreen: number, greenOverBlue: number] => {
    const at = 4 * (y * width + x)
    const [red, green, blue] = [data[at]!, data[at + 1]!, data[at + 2]!]
    return [red - green, green - blue]
  }
  let [left, right, top, bottom] = [width, 0, height, 0]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (chroma(x, y).some((each) => Math.abs(each) > 60)) {
        ;[left, right] = [Math.min(left, x), Math.max(right, x)]
        ;[top, bottom] = [Math.min(top, y), Math.max(bottom, y)]
      }
  const edges = (from: number, to: number, count: number) =>
    Array.from({ length: count + 1 }, (_, index) =>
      Math.round(from + ((to + 1 - from) * index) / count),
    )
  const [columns, rows] = [edges(left, right, across), edges(top, bottom, rowsOfSheet)]
  return rows.slice(1).flatMap((end, row) =>
    columns.slice(1).map((edge, column) => {
      const tile: Tile = { redOverGreen: 0, greenOverBlue: 0, colour: 0 }
      const [startX, startY] = [columns[column]!, rows[row]!]
      const share = 1 / ((end - startY) * (edge - startX))
      for (let y = startY; y < end; y++)
        for (let x = startX; x < edge; x++) {
          const [redOverGreen, greenOverBlue] = chroma(x, y)
          tile.redOverGreen += share * redOverGreen
          tile.greenOverBlue += share * greenOverBlue
          tile.colour += share * (Math.abs(redOverGreen) + Math.abs(greenOverBlue))
        }
      return tile
    }),
  )
}

function differences(screen: Uint8Array, printed: Uint8Array, rowsOfSheet: number) {
  const most = (across: number, between: (screen: Tile, printed: Tile) => number) => {
    const other = tilesOf(printed, rowsOfSheet, across)
    return Math.max(
      ...tilesOf(screen, rowsOfSheet, across).map((tile, index) => between(tile, other[index]!)),
    )
  }
  const NEARLY_GREY = 4
  return {
    ofPlaceAndHue: most(30, (a, b) =>
      Math.max(
        Math.abs(a.redOverGreen - b.redOverGreen),
        Math.abs(a.greenOverBlue - b.greenOverBlue),
      ),
    ),
    ofAmount: most(10, (a, b) => Math.abs(a.colour - b.colour) / (a.colour + NEARLY_GREY)),
  }
}

async function screenOf(page: Page, sheet: string, first: string, last: string) {
  const clip = await page.evaluate(
    ([sheet, first, last]) => {
      const active = window
        .__genofficeDebug!.univerAPI.getActiveWorkbook()!
        .getSheetByName(sheet!)!
        .activate()
      active.getRange('J1').activate()
      const from = active.getRange(first!).getCellRect()
      const to = active.getRange(last!).getCellRect()
      const grid = document
        .querySelector('canvas[id^=univer-sheet-main-canvas]')!
        .getBoundingClientRect()
      const zoom = active.getZoom()
      return {
        x: grid.left + from.left * zoom,
        y: grid.top + from.top * zoom,
        width: (to.right - from.left) * zoom,
        height: (to.bottom - from.top) * zoom,
      }
    },
    [sheet, first, last],
  )
  return page.screenshot({ clip })
}

test('what is drawn in the cells is the same as on the screen', async ({ library, page }) => {
  await page.setViewportSize({ width: 1440, height: 1200 })
  await letTestsReadCells(page)
  await open(page, 'sheets', 'marks.xlsx')
  await everythingLoaded(page)
  const { files } = await library.rendered({
    source: sample('marks.xlsx'),
    as: { pictures: 'all' },
  })
  for (const [index, sheet, first, last, rows] of [
    [0, 'Marks', 'B2', 'H20', 18],
    [1, 'Marks', 'B21', 'H40', 20],
    [4, 'Wide', 'A2', 'C6', 5],
  ] as const) {
    await expect(async () => {
      const screen = await screenOf(page, sheet, first, last)
      const { ofPlaceAndHue, ofAmount } = differences(screen, files[index]!.bytes, rows)
      expect(ofPlaceAndHue).toBeLessThan(40)
      expect(ofAmount).toBeLessThan(0.5)
    }).toPass()
  }
})

const withoutResults = (parts: Record<string, string>) => {
  parts[SHEET] = parts[SHEET]!.replace(/(<\/f>)<v>[^<]*<\/v>/g, '$1')
}
const countFrom1904 = (parts: Record<string, string>) => {
  parts['xl/workbook.xml'] = parts['xl/workbook.xml']!.replace(
    '<workbookPr',
    '<workbookPr date1904="1"',
  )
}

const extension = (uri: string, content: string) =>
  `<ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" uri="${uri}">${content}</ext></extLst></worksheet>`

test('what no page shows is named with its cells', async ({ library }) => {
  const namesOf = async (change: Parameters<typeof changed>[1]) => {
    const { leftOut } = await library.rendered({ source: changed('marks.xlsx', change), as: 'pdf' })
    return leftOut.map(({ place, what }) => {
      const { sheet, range } = place as SheetPlace
      return range ? `${what} ${sheet}!${range}` : `${what} ${sheet}`
    })
  }
  const always = [
    'hidden row Marks!A5:O5',
    'hidden column Marks!I1:I2',
    'comment Marks!A3',
    'hidden sheet Not shown',
    'sparkline Marks!F5',
    'sparkline Marks!G5',
    'sparkline Marks!H5',
  ]
  expect(await namesOf(() => {})).toEqual(always)
  expect(await namesOf(withoutResults)).toEqual(always)
  const others = await namesOf((parts) => {
    withoutResults(parts)
    countFrom1904(parts)
    parts[SHEET] = parts[SHEET]!.replace(
      '</ext></extLst></worksheet>',
      `</ext>${extension('{78C0D931-6437-407d-A8EE-F0AAD7539E65}', newerIcons)}`,
    )
    parts['xl/workbook.xml'] = parts['xl/workbook.xml']!.replace(
      '<definedNames>',
      '<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Marks!$A$1:$H$30</definedName>',
    )
  })
  expect(others).toEqual(
    expect.arrayContaining([
      'cells outside the print area Marks',
      'data bar Marks!B2:B40',
      'icon set Marks!J2:J9',
      'sparkline Marks!F31',
    ]),
  )
  expect(others).not.toContain('data bar Marks!C2:C40')

  const barsWithIcons = await namesOf((parts) => {
    withoutResults(parts)
    countFrom1904(parts)
    parts[SHEET] = parts[SHEET]!.replace(
      '<conditionalFormatting ',
      `${arrowsOverBars}<conditionalFormatting `,
    )
  })
  expect(barsWithIcons).toContain('data bar Marks!B2:B40')
  expect(barsWithIcons).not.toContain('icon set Marks!B2:B40')

  const newerBars = await namesOf((parts) => {
    parts[SHEET] = parts[SHEET]!.replace(
      /<conditionalFormatting sqref="B2:B40">.*?<\/conditionalFormatting>/s,
      '',
    )
  })
  expect(newerBars).toEqual([...always, 'data bar Marks!B2:B40'])

  const formatted = await namesOf((parts) => {
    const styles = 'xl/styles.xml'
    const [, count] = /<cellXfs count="(\d+)"/.exec(parts[styles]!)!
    parts[styles] = parts[styles]!.replace(
      '</cellXfs>',
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment textRotation="90"/></xf></cellXfs>',
    )
    const wide = 'xl/worksheets/sheet2.xml'
    parts[wide] = parts[wide]!.replaceAll('<row ', '<row hidden="1" ')
    parts[SHEET] = parts[SHEET]!.replace('<sheetView ', '<sheetView rightToLeft="1" ').replace(
      '</sheetData>',
      `<row r="41"><c r="A41" s="${count}" t="inlineStr"><is><t>up</t></is></c><c r="B41" t="inlineStr"><is><r><t>one </t></r><r><rPr><b/></rPr><t>word</t></r></is></c></row></sheetData>`,
    )
  })
  expect(formatted).toEqual(
    expect.arrayContaining([
      'direction of the text Marks!A41',
      'formatting of a part of the text Marks!B41',
      'order from right to left Marks',
      'sheet Wide',
    ]),
  )
})

test('a formula that was saved without its result is calculated, or named', async ({ library }) => {
  const source = changed('marks.xlsx', (parts) => {
    parts['xl/workbook.xml'] = parts['xl/workbook.xml']!.replace(
      '<definedNames>',
      '<definedNames><definedName name="Rate">Marks!$B$41</definedName><definedName name="Npv">0.3</definedName>',
    )
    const formula = (cell: string, text: string, rest = '') =>
      `<c r="${cell}"${rest && ' t="e"'}><f>${text}</f>${rest}</c>`
    const cells = [
      '<c r="A41"><v>7000</v></c><c r="B41"><v>0.5</v></c>',
      formula('C41', 'A41*(1+Rate)'),
      formula('D41', 'C41*2'),
      formula('E41', 'IFERROR(A41*Rate,0)'),
      formula('F41', 'A41*Npv'),
      formula('G41', 'A41*Rate', '<v>#NAME?</v>'),
      '<c r="H41"><f t="array" ref="H41:H42">A41:A42*3</f><v></v></c>',
    ]
    parts[SHEET] = parts[SHEET]!.replace(
      '</sheetData>',
      `<row r="41">${cells.join('')}</row><row r="42"><c r="A42"><v>8000</v></c></row></sheetData>`,
    )
  })
  const { files, leftOut } = await library.rendered({ source, as: 'pdf' })
  const text = (await read(Buffer.from(files[0]!.bytes))).texts.join('\n')
  expect(text).toContain('7000 0.5 10500 21000 3500 #NAME? #NAME? 21000')
  expect(text).toContain('8000 24000')
  expect(leftOut.filter(({ what }) => what === 'result of a formula')).toEqual([
    { place: { sheet: 'Marks', range: 'F41' }, what: 'result of a formula' },
  ])
})

const arrowsOverBars =
  '<conditionalFormatting sqref="B2:B40"><cfRule type="iconSet" priority="50"><iconSet iconSet="3Arrows"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>'

const newerIcons =
  '<x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="iconSet" priority="9" id="{00000000-0001-4000-8000-0000000000aa}"><x14:iconSet iconSet="3Stars"><x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="percent"><xm:f>33</xm:f></x14:cfvo><x14:cfvo type="percent"><xm:f>67</xm:f></x14:cfvo></x14:iconSet></x14:cfRule><xm:sqref>J2:J9</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings>'

test('names and addresses are read however XML writes them', async ({ library }) => {
  const source = changed('marks.xlsx', (parts) => {
    for (const part of [SHEET, 'xl/worksheets/sheet2.xml', 'xl/workbook.xml'])
      parts[part] = parts[part]!.replace(/'?Marks'?!/g, "'Kim''s &#xD55C;>'!")
    parts['xl/workbook.xml'] = parts['xl/workbook.xml']!.replace(
      'name="Marks"',
      'name="Kim\'s &#xD55C;>"',
    )
    parts[SHEET] = parts[SHEET]!.replaceAll('<x14:sparkline>', '<x14:sparkline >').replace(
      /<xm:sqref>([FGH])(\d+)</g,
      '<xm:sqref >$$$1$$$2<',
    )
  })
  const sheet = "Kim's 한>"
  const { files, leftOut } = await library.rendered({ source, as: { pictures: [{ sheet }] } })
  expect(files.map(({ page }) => page)).toEqual([0, 1, 2, 3])
  const sparklines = leftOut.filter(({ what }) => what === 'sparkline')
  expect(sparklines.map(({ place }) => place)).toEqual(
    ['F5', 'G5', 'H5'].map((range) => ({ sheet, range })),
  )
})

test('the sparklines after the most that GenOffice shows are named', async ({ library }) => {
  const source = changed('marks.xlsx', (parts) => {
    const all = Array.from(
      { length: 201 },
      (_, index) =>
        `<x14:sparkline><xm:f>Marks!J2:O2</xm:f><xm:sqref>P${index + 1}</xm:sqref></x14:sparkline>`,
    )
    parts[SHEET] = parts[SHEET]!.replace('<x14:sparklines>', `<x14:sparklines>${all.join('')}`)
  })
  const { leftOut } = await library.rendered({ source, as: 'pdf' })
  expect(leftOut).toContainEqual({ place: { sheet: 'Marks', range: 'F2' }, what: 'sparkline' })
})

test('a font of a workbook that is not here is named', async ({ library }) => {
  const source = changed('sales.xlsx', (parts) => {
    parts['xl/styles.xml'] = parts['xl/styles.xml']!.replaceAll(
      '"Calibri"',
      '"No Such Font"',
    ).replace(/<scheme [^>]*>/g, '')
  })
  const { substitutedFonts } = await library.rendered({ source, as: 'pdf' })
  expect(substitutedFonts.map(({ wanted }) => wanted)).toContain('No Such Font')
})

test('a workbook that is too large to print says so', async ({ library }) => {
  const source = changed('moves.xlsx', (parts) => {
    parts['xl/worksheets/sheet2.xml'] = parts['xl/worksheets/sheet2.xml']!.replace(
      '</sheetData>',
      '<row r="1048576"><c r="C1048576"><v>1</v></c></row></sheetData>',
    )
  })
  expect(await library.answer({ source, as: 'pdf' })).toMatchObject({
    status: 'tooLarge',
    limit: 'size',
    reason: expect.stringContaining('print'),
  })
})
