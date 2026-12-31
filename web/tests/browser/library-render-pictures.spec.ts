import { expect } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import type { Place, Rendered } from '../../library/render/contract'
import { type Library, nothing, sample, test } from './render-package'

test.beforeEach(() => test.slow())
test.afterEach(({ library }) => expect(library.left()).toEqual(nothing))

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NOT_DRAWN = 'picture that is linked from another place or can not be drawn'

type Color = [red: number, green: number, blue: number]

const DAMAGES = {
  'random bytes': (picture: Uint8Array) => picture.map((_, index) => (index * 151 + 89) % 256),
  'a file that is cut off': (picture: Uint8Array) => picture.slice(0, 40),
  'an empty file': () => new Uint8Array(),
  'a missing part': () => undefined,
}
type Defect = keyof typeof DAMAGES | 'a link to another place' | 'no relationship'

type Holder = {
  put: (parts: Parts, blip: string) => void
  part: string
  page: number
  place: Place
  what?: string
  color: Color
  defect: Defect
}

class Parts {
  private readonly parts: Record<string, Uint8Array>
  constructor(name: string) {
    this.parts = unzipSync(sample(name))
  }
  edit(part: string, change: (text: string) => string, before = ''): void {
    const text = this.parts[part] ? strFromU8(this.parts[part]) : before
    const after = change(text)
    if (after === text) throw new Error(`${part} did not change.`)
    this.parts[part] = strToU8(after)
  }
  put(part: string, bytes: Uint8Array): void {
    this.parts[part] = bytes
  }
  relate(part: string, relationship: string): void {
    this.edit(
      part.replace(/([^/]+)$/, '_rels/$1.rels'),
      (text) => text.replace('</Relationships>', `${relationship}</Relationships>`),
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>',
    )
  }
  has = (part: string) => part in this.parts
  file = () => zipSync(this.parts)
}

function pictureOf([red, green, blue]: Color): Uint8Array {
  const picture = new PNG({ width: 64, height: 64 })
  for (let at = 0; at < picture.data.length; at += 4) picture.data.set([red, green, blue, 255], at)
  return new Uint8Array(PNG.sync.write(picture))
}

function open(name: string): Parts {
  const parts = new Parts(name)
  parts.edit('[Content_Types].xml', (types) =>
    types.replace(
      /(<Types[^>]*>)/,
      '$1<Default Extension="emf" ContentType="image/x-emf"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>',
    ),
  )
  return parts
}

function addPicture(
  parts: Parts,
  { put, part }: Pick<Holder, 'put' | 'part'>,
  file: string,
  defect?: Defect,
): void {
  const id = `picture-${file.replace('.', '-')}`
  const isLink = defect === 'a link to another place'
  put(parts, `<a:blip xmlns:r="${OFFICE}" r:${isLink ? 'link' : 'embed'}="${id}"/>`)
  const target = isLink
    ? 'Target="https://pictures.invalid/a.png" TargetMode="External"'
    : `Target="../media/${file}"`
  if (defect !== 'no relationship')
    parts.relate(part, `<Relationship Id="${id}" Type="${OFFICE}/image" ${target}/>`)
}

function fileWith(
  name: string,
  holders: readonly Holder[],
  isDamaged: (holder: Holder) => boolean,
) {
  const parts = open(name)
  for (const [index, holder] of holders.entries()) {
    const { part, color } = holder
    const defect = isDamaged(holder) ? holder.defect : undefined
    addPicture(parts, holder, `${index}.png`, defect)
    const picture = pictureOf(color)
    const bytes =
      defect && defect in DAMAGES ? DAMAGES[defect as keyof typeof DAMAGES](picture) : picture
    if (bytes) parts.put(`${part.split('/')[0]}/media/${index}.png`, bytes)
  }
  return parts.file()
}

const pixelsOf = ({ files }: Rendered, { page, color }: Holder): number => {
  const { data } = PNG.sync.read(Buffer.from(files.find((file) => file.page === page)!.bytes))
  let count = 0
  for (let at = 0; at < data.length; at += 4)
    if (color.every((value, channel) => Math.abs(data[at + channel]! - value) < 6)) count++
  return count
}

const picturesLeftOut = ({ leftOut }: Rendered, before: Rendered) => {
  const known = before.leftOut.map((each) => JSON.stringify(each))
  return leftOut.filter((each) => !known.includes(JSON.stringify(each)))
}

async function expectTruth(library: Library, name: string, holders: readonly Holder[]) {
  const render = (source: Uint8Array) =>
    library.rendered({ source, as: { pictures: 'all' } }, { timeMs: 120_000 })
  const before = await render(sample(name))
  for (const isDamaged of [
    () => false,
    () => true,
    (holder: Holder) => holder === holders[0],
    (holder: Holder) => holder !== holders[0],
  ]) {
    const rendered = await render(fileWith(name, holders, isDamaged))
    const missing = holders.filter((holder) => pixelsOf(rendered, holder) < 500)
    expect(missing.map(({ place }) => place)).toEqual(
      holders.filter(isDamaged).map(({ place }) => place),
    )
    const named = picturesLeftOut(rendered, before)
    expect(named).toHaveLength(missing.length)
    expect(named).toEqual(
      expect.arrayContaining(missing.map(({ place, what = NOT_DRAWN }) => ({ place, what }))),
    )
  }
}

const frame = (x: number, y: number) =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="900000" cy="900000"/></a:xfrm>`
const RECTANGLE = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
const STRETCHED = '<a:stretch><a:fillRect/></a:stretch>'

const inTree = (part: string, drawn: (blip: string) => string) => (parts: Parts, blip: string) =>
  parts.edit(part, (text) => text.replace('</p:spTree>', () => `${drawn(blip)}</p:spTree>`))

const asBackground = (part: string) => (parts: Parts, blip: string) =>
  parts.edit(part, (text) =>
    text
      .replace(/<p:bg>[\s\S]*?<\/p:bg>/, '')
      .replace(
        /<p:cSld[^>]*>/,
        (start) =>
          `${start}<p:bg><p:bgPr><a:blipFill>${blip}${STRETCHED}</a:blipFill><a:effectLst/></p:bgPr></p:bg>`,
      ),
  )

const names = (kind: string, id: number, more = '') =>
  `<p:nv${kind}Pr><p:cNvPr id="${id}" name="${kind} ${id}"/><p:cNv${kind}Pr/><p:nvPr${more}/></p:nv${kind}Pr>`

const picture = (id: number, x: number, y: number) => (blip: string) =>
  `<p:pic>${names('Pic', id, ' userDrawn="1"')}<p:blipFill>${blip}${STRETCHED}</p:blipFill><p:spPr>${frame(x, y)}${RECTANGLE}</p:spPr></p:pic>`

const shape = (id: number, x: number, y: number) => (blip: string) =>
  `<p:sp>${names('Sp', id)}<p:spPr>${frame(x, y)}${RECTANGLE}<a:blipFill>${blip}${STRETCHED}</a:blipFill></p:spPr></p:sp>`

const group = (id: number, x: number, y: number) => (blip: string) => {
  const child = frame(x, y).replace(
    '</a:xfrm>',
    `<a:chOff x="${x}" y="${y}"/><a:chExt cx="900000" cy="900000"/></a:xfrm>`,
  )
  return `<p:grpSp>${names('GrpSp', id)}<p:grpSpPr>${child}</p:grpSpPr>${picture(id + 1, x, y)(blip)}</p:grpSp>`
}

const table = (id: number, x: number, y: number) => (blip: string) =>
  `<p:graphicFrame>${names('GraphicFrame', id)}<p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="900000" cy="900000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="900000"/></a:tblGrid><a:tr h="900000"><a:tc><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr><a:blipFill>${blip}${STRETCHED}</a:blipFill></a:tcPr></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`

const inThemeListUsedBy =
  (list: 'fillStyleLst' | 'bgFillStyleLst', part: string, drawn: (text: string) => string) =>
  (parts: Parts, blip: string) => {
    parts.edit(THEME, (text) =>
      text.replace(
        `</a:${list}>`,
        () => `<a:blipFill>${blip}${STRETCHED}</a:blipFill></a:${list}>`,
      ),
    )
    parts.edit(part, drawn)
  }

const withNumbers = (put: Holder['put']) => (parts: Parts, blip: string) => {
  put(parts, blip)
  parts.edit(MASTER, (text) =>
    text.replace('<p:txStyles>', '<p:hf hdr="0" ftr="0" dt="0" sldNum="1"/>$&'),
  )
}

const slide = (index: number) => `ppt/slides/slide${index + 1}.xml`
const THEME = 'ppt/theme/theme1.xml'
const LAYOUT_OF_THE_FIRST = 'ppt/slideLayouts/slideLayout1.xml'
const LAYOUT_OF_THE_LAST = 'ppt/slideLayouts/slideLayout6.xml'
const LAYOUT_OF_THE_SECOND = 'ppt/slideLayouts/slideLayout2.xml'
const MASTER = 'ppt/slideMasters/slideMaster1.xml'

test('each picture of a deck that no slide shows is named, and no other', async ({ library }) => {
  const [right, middle, low] = [7_800_000, 3_000_000, 5_600_000]
  await expectTruth(library, 'plan.pptx', [
    {
      put: inTree(slide(0), picture(90, right, middle)),
      part: slide(0),
      page: 0,
      place: { slide: 0, el: 'e_90' },
      color: [255, 0, 255],
      defect: 'random bytes',
    },
    {
      put: inTree(slide(0), group(91, right, low)),
      part: slide(0),
      page: 0,
      place: { slide: 0, el: 'e_91' },
      color: [255, 0, 0],
      defect: 'a file that is cut off',
    },
    {
      put: inTree(slide(2), shape(93, right, middle)),
      part: slide(2),
      page: 2,
      place: { slide: 2, el: 'e_93' },
      color: [0, 255, 0],
      defect: 'no relationship',
    },
    {
      put: inTree(slide(2), table(94, right, low)),
      part: slide(2),
      page: 2,
      place: { slide: 2, el: 'e_94' },
      color: [0, 0, 255],
      defect: 'an empty file',
    },
    {
      put: asBackground(slide(2)),
      part: slide(2),
      page: 2,
      place: { slide: 2 },
      color: [255, 255, 0],
      defect: 'random bytes',
    },
    {
      put: asBackground(LAYOUT_OF_THE_SECOND),
      part: LAYOUT_OF_THE_SECOND,
      page: 1,
      place: { part: LAYOUT_OF_THE_SECOND },
      color: [0, 255, 255],
      defect: 'a missing part',
    },
    {
      put: inTree(LAYOUT_OF_THE_LAST, shape(95, 100_000, 100_000)),
      part: LAYOUT_OF_THE_LAST,
      page: 2,
      place: { part: LAYOUT_OF_THE_LAST },
      color: [255, 128, 0],
      defect: 'random bytes',
    },
    {
      put: inTree(MASTER, picture(96, 100_000, 5_800_000)),
      part: MASTER,
      page: 1,
      place: { part: MASTER },
      color: [128, 0, 255],
      defect: 'a link to another place',
    },
    {
      put: withNumbers(inTree(LAYOUT_OF_THE_FIRST, picture(98, 100_000, 100_000))),
      part: LAYOUT_OF_THE_FIRST,
      page: 0,
      place: { part: LAYOUT_OF_THE_FIRST },
      color: [0, 128, 255],
      defect: 'a link to another place',
    },
    {
      put: inThemeListUsedBy('bgFillStyleLst', slide(0), (text) =>
        text.replace(
          '<p:cSld>',
          '$&<p:bg><p:bgRef idx="1004"><a:schemeClr val="bg1"/></p:bgRef></p:bg>',
        ),
      ),
      part: THEME,
      page: 0,
      place: { part: THEME },
      color: [128, 255, 0],
      defect: 'a link to another place',
    },
    {
      put: inThemeListUsedBy('fillStyleLst', slide(1), (text) =>
        text.replace(
          '</p:spTree>',
          `<p:sp>${names('Sp', 99)}<p:spPr>${frame(right, middle)}${RECTANGLE}</p:spPr><p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="4"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"/></p:style></p:sp>$&`,
        ),
      ),
      part: THEME,
      page: 1,
      place: { slide: 1, el: 'e_99' },
      color: [255, 0, 128],
      defect: 'no relationship',
    },
  ])
})

/** An EMF that was cut off after the 108 bytes of its header. */
function cutOffMetafile(): Uint8Array {
  const header = Buffer.alloc(108)
  const [KIND, LENGTH] = [1, 108]
  const numbers = [KIND, LENGTH, 0, 0, 200, 150, 0, 0, 5292, 3969]
  for (const [index, value] of numbers.entries()) header.writeInt32LE(value, 4 * index)
  header.write(' EMF', 40)
  for (const [at, value] of [
    [44, 0x10000],
    [48, 5000],
    [52, 20],
    [56, 2],
    [72, 1920],
    [76, 1080],
    [80, 508],
    [84, 286],
  ] as const)
    header.writeInt32LE(value, at)
  return header
}

const textFilled = (id: number) => (blip: string) =>
  `<p:sp>${names('Sp', id)}<p:spPr>${frame(7_800_000, 1_000_000)}${RECTANGLE}</p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="4000"><a:blipFill>${blip}${STRETCHED}</a:blipFill></a:rPr><a:t>W</a:t></a:r></a:p></p:txBody></p:sp>`

const CHART = 'ppt/charts/chart1.xml'

test('a deck is printed whatever its parts are like', async ({ library }) => {
  const parts = open('plan.pptx')
  parts.put('ppt/media/good.png', pictureOf([255, 0, 0]))
  const nested = (blip: string) => {
    let inside = picture(900, 7_800_000, 3_000_000)(blip)
    for (let id = 901; id < 1000; id++)
      inside = `<p:grpSp>${names('GrpSp', id)}<p:grpSpPr/>${inside}</p:grpSp>`
    return inside
  }
  addPicture(parts, { part: slide(0), put: inTree(slide(0), nested) }, 'good.png')
  parts.edit(
    CHART,
    (text) => `${text.replace('</c:chartSpace>', '')}<c:spPr><a:blipFill><a:blip r:embed="rId`,
  )
  const { leftOut } = await library.rendered({ source: parts.file(), as: 'pdf' })
  expect(leftOut).toEqual([])
})

const text = (id: number, paragraphs: string, styles = '') =>
  `<p:sp>${names('Sp', id)}<p:spPr>${frame(7_800_000, 1_000_000)}${RECTANGLE}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle>${styles}</a:lstStyle>${paragraphs}</p:txBody></p:sp>`

test('a picture that nothing on the slide uses is not named', async ({ library }) => {
  const parts = open('plan.pptx')
  parts.put('ppt/media/damaged.png', DAMAGES['random bytes'](pictureOf([255, 0, 0])))
  const WORDS = '<a:p><a:r><a:rPr lang="en-US"/><a:t>Words</a:t></a:r></a:p>'
  const bullet = (blip: string) => `<a:buBlip>${blip}</a:buBlip>`
  const filled = (blip: string) => `<a:blipFill>${blip}${STRETCHED}</a:blipFill>`
  const unused: ((blip: string) => string)[] = [
    (blip) => text(90, WORDS, `<a:lvl3pPr>${bullet(blip)}</a:lvl3pPr>`),
    (blip) => text(91, `${WORDS}<a:p><a:pPr>${bullet(blip)}</a:pPr></a:p>`),
    (blip) =>
      text(
        92,
        WORDS.replace('</a:p>', `<a:endParaRPr lang="en-US">${filled(blip)}</a:endParaRPr></a:p>`),
      ),
    (blip) => text(93, WORDS.replace('Words', ' ').replace('"/>', `">${filled(blip)}</a:rPr>`)),
    (blip) =>
      `<p:grpSp>${names('GrpSp', 94)}<p:grpSpPr>${filled(blip)}</p:grpSpPr>${text(95, WORDS)}</p:grpSp>`,
    (blip) =>
      table(
        96,
        7_800_000,
        3_000_000,
      )(blip)
        .replace('<a:gridCol w="900000"/>', '<a:gridCol w="450000"/><a:gridCol w="450000"/>')
        .replace(
          '<a:tc>',
          '<a:tc gridSpan="2"><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr/></a:tc><a:tc hMerge="1">',
        ),
  ]
  for (const drawn of unused)
    addPicture(parts, { part: slide(0), put: inTree(slide(0), drawn) }, 'damaged.png')
  const { leftOut } = await library.rendered({ source: parts.file(), as: 'pdf' })
  expect(leftOut).toEqual([])
})

const USER_SHAPES = 'ppt/drawings/drawing1.xml'

const inUserShapes = (parts: Parts, blip: string) => {
  parts.put(
    USER_SHAPES,
    strToU8(
      `<c:userShapes xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><cdr:relSizeAnchor xmlns:cdr="http://schemas.openxmlformats.org/drawingml/2006/chartDrawing"><cdr:from><cdr:x>0.2</cdr:x><cdr:y>0.2</cdr:y></cdr:from><cdr:to><cdr:x>0.6</cdr:x><cdr:y>0.6</cdr:y></cdr:to><cdr:pic><cdr:nvPicPr><cdr:cNvPr id="2" name="Picture"/><cdr:cNvPicPr/></cdr:nvPicPr><cdr:blipFill>${blip}${STRETCHED}</cdr:blipFill><cdr:spPr>${frame(0, 0)}${RECTANGLE}</cdr:spPr></cdr:pic></cdr:relSizeAnchor></c:userShapes>`,
    ),
  )
  parts.relate(
    CHART,
    `<Relationship Id="drawing" Type="${OFFICE}/chartUserShapes" Target="../drawings/drawing1.xml"/>`,
  )
  parts.edit(CHART, (text) =>
    text.replace('</c:chartSpace>', `<c:userShapes xmlns:r="${OFFICE}" r:id="drawing"/>$&`),
  )
}

const equation = (id: number) =>
  text(
    id,
    '<a:p><a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath></a14:m></a:p>',
  )

test('a picture that GenOffice can not draw is named wherever it is, and not one that the deck hides', async ({
  library,
}) => {
  const parts = open('plan.pptx')
  const damaged = DAMAGES['random bytes'](pictureOf([255, 0, 0]))
  parts.put('ppt/media/good.png', pictureOf([255, 0, 0]))
  parts.put('ppt/media/damaged.png', damaged)
  parts.put('ppt/media/hidden.png', damaged)
  parts.put('ppt/media/cut.emf', cutOffMetafile())
  const add = (part: string, file: string, put: Holder['put']) =>
    addPicture(parts, { put, part }, file)
  inTree(slide(0), () => equation(99))(parts, '')
  add(slide(0), 'good.png', inTree(slide(0), textFilled(90)))
  add(slide(0), 'cut.emf', inTree(slide(0), picture(91, 7_800_000, 3_000_000)))
  add(slide(0), 'damaged.png', inTree(slide(0), picture(92, 7_800_000, 5_000_000)))
  add(slide(1), 'damaged.png', inTree(slide(1), picture(93, 7_800_000, 5_000_000)))
  add(
    slide(2),
    'hidden.png',
    inTree(slide(2), (blip) =>
      picture(94, 7_800_000, 3_000_000)(blip).replace('name=', 'hidden="1" name='),
    ),
  )
  add(MASTER, 'hidden.png', inTree(MASTER, picture(95, 100_000, 100_000)))
  add(LAYOUT_OF_THE_SECOND, 'hidden.png', asBackground(LAYOUT_OF_THE_SECOND))
  for (const index of [0, 1, 2])
    parts.edit(slide(index), (text) => text.replace('<p:sld ', '<p:sld showMasterSp="0" '))
  parts.edit(slide(1), (text) =>
    text.replace(
      '<p:cSld>',
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
    ),
  )
  addPicture(parts, { part: USER_SHAPES, put: inUserShapes }, 'good.png')
  const source = parts.file()
  for (const as of ['pdf', { pictures: [{ slide: 2 }] }] as const) {
    const { leftOut } = await library.rendered({ source, as })
    expect(leftOut).toEqual(
      [
        { slide: 0, el: 'e_90' },
        { slide: 0, el: 'e_91' },
        { slide: 0, el: 'e_92' },
        { slide: 1, el: 'e_93' },
        { slide: 2, el: 'e_3' },
      ].map((place) => ({ place, what: NOT_DRAWN })),
    )
  }
})

test('a picture is named where GenOffice draws something else instead', async ({ library }) => {
  const parts = open('plan.pptx')
  parts.put('ppt/media/good.png', pictureOf([255, 0, 0]))
  const bulleted = (blip: string) =>
    `<a:p><a:pPr><a:buClr><a:srgbClr val="00FF00"/></a:buClr><a:buBlip>${blip}</a:buBlip></a:pPr><a:r><a:rPr lang="en-US"/><a:t>W</a:t></a:r></a:p>`
  const vertical = (id: number, direction: string) => (blip: string) =>
    text(id, bulleted(blip)).replace('<a:bodyPr/>', `<a:bodyPr vert="${direction}"/>`)
  const inTable = (id: number, change: (table: string, blip: string) => string) => (blip: string) =>
    change(table(id, 7_800_000, 3_000_000)(blip).replace(/<a:tcPr>.*<\/a:tcPr>/, '<a:tcPr/>'), blip)
  const behindCells = (id: number) =>
    inTable(id, (table, blip) =>
      table.replace(
        '<a:tblPr/>',
        `<a:tblPr><a:blipFill>${blip}${STRETCHED}</a:blipFill></a:tblPr>`,
      ),
    )
  const inVerticalCell = inTable(95, (table, blip) =>
    table.replace('<a:p/>', bulleted(blip)).replace('<a:tcPr/>', '<a:tcPr vert="eaVert"/>'),
  )
  const drawings: [drawn: (blip: string) => string, defect?: Defect][] = [
    [vertical(90, 'eaVert'), 'a link to another place'],
    [vertical(91, 'wordArtVert'), 'a link to another place'],
    [behindCells(92), 'a link to another place'],
    [vertical(93, 'eaVert')],
    [behindCells(94)],
    [inVerticalCell],
    [vertical(96, 'horz')],
  ]
  for (const [drawn, defect] of drawings)
    addPicture(parts, { part: slide(0), put: inTree(slide(0), drawn) }, 'good.png', defect)
  const inSlice = (parts: Parts, blip: string) =>
    parts.edit(CHART, (text) =>
      text.replace(
        /<c:barChart>[\s\S]*<\/c:barChart>/,
        `<c:pieChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:dPt><c:idx val="0"/><c:spPr><a:blipFill>${blip}${STRETCHED}</a:blipFill></c:spPr></c:dPt><c:val><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numLit></c:val></c:ser></c:pieChart>`,
      ),
    )
  addPicture(parts, { part: CHART, put: inSlice }, 'good.png')
  const { leftOut } = await library.rendered({ source: parts.file(), as: 'pdf' })
  expect(leftOut).toEqual(
    [
      ...[90, 91, 92, 93, 94, 95].map((id) => ({ slide: 0, el: `e_${id}` })),
      { slide: 2, el: 'e_3' },
    ].map((place) => ({ place, what: NOT_DRAWN })),
  )
})

const sheetPart = (number: number) => `xl/worksheets/sheet${number}.xml`
const NEW_DRAWING = 'xl/drawings/drawing9.xml'
const DRAWING_NAMESPACES =
  'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'

const overCells =
  (firstRow: number, drawn: (blip: string) => string) => (parts: Parts, blip: string) => {
    const corner = (name: string, row: number, column: number) =>
      `<xdr:${name}><xdr:col>${column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${name}>`
    const isFirst = !parts.has(NEW_DRAWING)
    parts.edit(
      NEW_DRAWING,
      (text) =>
        text.replace(
          '</xdr:wsDr>',
          () =>
            `<xdr:twoCellAnchor>${corner('from', firstRow, 1)}${corner('to', firstRow + 3, 2)}${drawn(blip)}<xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
        ),
      `<xdr:wsDr ${DRAWING_NAMESPACES}></xdr:wsDr>`,
    )
    if (!isFirst) return
    parts.edit('[Content_Types].xml', (types) =>
      types.replace(
        '</Types>',
        `<Override PartName="/${NEW_DRAWING}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
      ),
    )
    parts.relate(
      sheetPart(1),
      `<Relationship Id="drawing" Type="${OFFICE}/drawing" Target="../drawings/drawing9.xml"/>`,
    )
    parts.edit(sheetPart(1), (text) =>
      text.replace(
        /(<legacyDrawingHF[^>]*>)?<\/worksheet>/,
        `<drawing xmlns:r="${OFFICE}" r:id="drawing"/>$1</worksheet>`,
      ),
    )
  }

const inSheet = (kind: 'pic' | 'sp', id: number) => (blip: string) => {
  const filled = `${blip}${STRETCHED}`
  const look = (fill = '') => `<xdr:spPr>${frame(0, 0)}${RECTANGLE}${fill}</xdr:spPr>`
  return kind === 'pic'
    ? `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Picture"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill>${filled}</xdr:blipFill>${look()}</xdr:pic>`
    : `<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Shape"/><xdr:cNvSpPr/></xdr:nvSpPr>${look(`<a:blipFill>${filled}</a:blipFill>`)}</xdr:sp>`
}

const vmlPart = (number: number) => `xl/drawings/vmlDrawing${number}.vml`

const inHeader =
  (number: number, slot: string, headerFooter: string) => (parts: Parts, blip: string) => {
    const [, id] = /r:(?:embed|link)="([^"]+)"/.exec(blip)!
    parts.edit(
      vmlPart(number),
      (text) => `${text}</xml>`,
      `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><v:shape id="${slot}" type="#_x0000_t75" style="position:absolute;width:60pt;height:40pt"><v:imagedata o:relid="${id}"/></v:shape>`,
    )
    parts.relate(
      sheetPart(number),
      `<Relationship Id="header" Type="${OFFICE}/vmlDrawing" Target="../drawings/vmlDrawing${number}.vml"/>`,
    )
    parts.edit(sheetPart(number), (text) =>
      text
        .replace(/(<pageMargins[^>]*>)/, `$1<headerFooter>${headerFooter}</headerFooter>`)
        .replace(
          '</worksheet>',
          `<legacyDrawingHF xmlns:r="${OFFICE}" r:id="header"/></worksheet>`,
        ),
    )
  }

test('each picture of a workbook that no page shows is named, and no other', async ({
  library,
}) => {
  await expectTruth(library, 'sales.xlsx', [
    {
      put: overCells(1, inSheet('pic', 2)),
      part: NEW_DRAWING,
      page: 0,
      place: { sheet: '매출', range: 'B2:C5' },
      color: [255, 0, 255],
      defect: 'random bytes',
    },
    {
      put: overCells(7, inSheet('pic', 3)),
      part: NEW_DRAWING,
      page: 0,
      place: { sheet: '매출', range: 'B8:C11' },
      color: [255, 0, 0],
      defect: 'a missing part',
    },
    {
      put: overCells(13, inSheet('sp', 4)),
      part: NEW_DRAWING,
      page: 0,
      place: { sheet: '매출', range: 'B14:C17' },
      color: [0, 255, 0],
      defect: 'a file that is cut off',
    },
    {
      put: overCells(19, inSheet('pic', 5)),
      part: NEW_DRAWING,
      page: 0,
      place: { sheet: '매출', range: 'B20:C23' },
      color: [0, 0, 255],
      defect: 'no relationship',
    },
    {
      put: inHeader(1, 'LH', '<oddHeader>&amp;L&amp;G</oddHeader>'),
      part: vmlPart(1),
      page: 0,
      place: { sheet: '매출' },
      what: 'picture in the header or footer',
      color: [0, 255, 255],
      defect: 'random bytes',
    },
    {
      put: inHeader(2, 'CF', '<oddFooter>&amp;C&amp;G</oddFooter>'),
      part: vmlPart(2),
      page: 1,
      place: { sheet: '요약' },
      what: 'picture in the header or footer',
      color: [255, 128, 0],
      defect: 'a missing part',
    },
  ])
})

test('a picture of a workbook that GenOffice never prints is named, and not one that the workbook hides', async ({
  library,
}) => {
  const parts = open('sales.xlsx')
  parts.put('xl/media/good.png', pictureOf([255, 0, 0]))
  parts.put('xl/media/damaged.png', DAMAGES['random bytes'](pictureOf([255, 0, 0])))
  const before = await library.rendered({ source: parts.file(), as: 'pdf' })
  const chart = 'xl/charts/chart1.xml'
  addPicture(
    parts,
    {
      part: chart,
      put: (parts, blip) =>
        parts.edit(chart, (text) =>
          text.replace(
            /(<\/(?:c:)?chart>)/,
            `$1<spPr xmlns="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:blipFill>${blip}${STRETCHED}</a:blipFill></spPr>`,
          ),
        ),
    },
    'good.png',
  )
  addPicture(
    parts,
    {
      part: NEW_DRAWING,
      put: overCells(1, (blip) => inSheet('pic', 2)(blip).replace('name=', 'hidden="1" name=')),
    },
    'damaged.png',
  )
  parts.edit(sheetPart(1), (text) =>
    text.replace(
      /<\/row><\/sheetData>/,
      '<c r="H37" t="str"><f>_xlfn.DISPIMG("ID_1",1)</f><v>=DISPIMG("ID_1",1)</v></c>$&',
    ),
  )
  const { leftOut } = await library.rendered({
    source: parts.file(),
    as: { pictures: [{ sheet: '요약' }] },
  })
  expect(picturesLeftOut({ leftOut } as Rendered, before)).toEqual([
    { place: { sheet: '매출', range: 'H37' }, what: 'picture in a cell' },
    { place: { sheet: '요약', range: 'D2' }, what: NOT_DRAWN },
  ])
})

const inView = (headerFooter: string) =>
  `<customSheetViews><customSheetView guid="{9F2B0E5C-0000-4000-8000-000000000001}"><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><headerFooter>${headerFooter}</headerFooter></customSheetView></customSheetViews>`

test('a view that is kept in a workbook does not change what is named', async ({ library }) => {
  const parts = open('sales.xlsx')
  const before = await library.rendered({ source: parts.file(), as: 'pdf' })
  parts.put('xl/media/good.png', pictureOf([255, 0, 0]))
  parts.put('xl/media/damaged.png', DAMAGES['random bytes'](pictureOf([255, 0, 0])))
  const PICTURE = '<oddHeader>&amp;L&amp;G</oddHeader>'
  const WORDS = '<oddHeader>&amp;LWords</oddHeader>'
  for (const [number, file, own, kept] of [
    [1, 'damaged.png', PICTURE, WORDS],
    [2, 'good.png', WORDS, PICTURE],
  ] as const) {
    addPicture(parts, { part: vmlPart(number), put: inHeader(number, 'LH', own) }, file)
    parts.edit(sheetPart(number), (text) => text.replace(/<pageMargins/, `${inView(kept)}$&`))
  }
  const rendered = await library.rendered({ source: parts.file(), as: 'pdf' })
  expect(picturesLeftOut(rendered, before)).toEqual([
    { place: { sheet: '매출' }, what: 'picture in the header or footer' },
  ])
})

test('a picture without a color, a very wide one and the fill of a line are not named', async ({
  library,
}) => {
  const parts = open('sales.xlsx')
  const before = await library.rendered({ source: parts.file(), as: 'pdf' })
  const [clear, wide] = [new PNG({ width: 1, height: 1 }), new PNG({ width: 70_000, height: 8 })]
  parts.put('docProps/thumbnail.emf', cutOffMetafile())
  parts.put('xl/media/clear.png', new Uint8Array(PNG.sync.write(clear)))
  parts.put('xl/media/wide.png', new Uint8Array(PNG.sync.write(wide)))
  const add = (row: number, file: string, drawn: (blip: string) => string) =>
    addPicture(parts, { part: NEW_DRAWING, put: overCells(row, drawn) }, file)
  add(1, 'clear.png', inSheet('pic', 2))
  add(7, 'wide.png', inSheet('pic', 3))
  add(13, 'clear.png', (blip) => inSheet('sp', 4)(blip).replace('prst="rect"', 'prst="line"'))
  const rendered = await library.rendered({ source: parts.file(), as: 'pdf' })
  expect(picturesLeftOut(rendered, before)).toEqual([])
})
