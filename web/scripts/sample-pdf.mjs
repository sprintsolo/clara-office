/** Makes the PDF of the demo and of the browser tests. Every name and number in it is invented. */
import { createRequire } from 'node:module'

const { PDFDocument, PDFName, PDFString, StandardFonts, rgb } = createRequire(import.meta.url)(
  'pdf-lib',
)

const WHEN = new Date('2026-01-05T09:00:00Z')
const INK = rgb(0.13, 0.14, 0.18)
const QUIET = rgb(0.4, 0.42, 0.48)
const CRUST = rgb(0.72, 0.43, 0.16)
const PAPER = [595.28, 841.89]
const LEFT = 64

const CHAPTERS = ['Welcome', 'Flour and starters', 'The morning plan', 'Order form', 'Suppliers']
const TEXT = {
  'Flour and starters': [
    'Strong white flour is the base of every loaf. Keep it below 20 degrees',
    'and use each sack within eight weeks.',
    'Feed the starter at six in the evening. It has doubled by five in the morning.',
    'Rye flour takes more water: add thirty grams for each kilogram.',
  ],
  'The morning plan': [
    'The oven is on at half past four. The first trays go in one hour later.',
    'Croissants need eighteen minutes, a country loaf needs forty.',
    'The shop opens at seven. Two people are at the counter until ten.',
  ],
  'Order form': [
    'Fill in the form and leave it at the counter. We bake orders for the next morning.',
  ],
  Suppliers: ['The mill delivers on Monday. Butter and milk come every second day.'],
}
const TIMES = [
  ['04:30', 'Oven on, starter checked'],
  ['05:30', 'First bread'],
  ['06:10', 'Croissants and rolls'],
  ['07:00', 'The shop opens'],
]

export async function samplePdf() {
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle('How we run the bakery')
  pdf.setAuthor('Dana Reed')
  pdf.setCreationDate(WHEN)
  pdf.setModificationDate(WHEN)
  const plain = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const { context } = pdf

  const annotate = (page, annotation) => {
    const { Rect, ...rest } = annotation
    page.node.addAnnot(
      context.register(context.obj({ Type: 'Annot', Rect, F: 4, P: page.ref, ...rest })),
    )
  }
  const link = (page, x, y, words, action) => {
    page.drawText(words, { x, y, size: 12, font: plain, color: CRUST })
    const right = x + plain.widthOfTextAtSize(words, 12)
    annotate(page, {
      Subtype: 'Link',
      Rect: [x - 2, y - 4, right + 2, y + 12],
      Border: [0, 0, 0],
      ...action,
    })
  }
  const website = (address) => ({ A: { S: 'URI', URI: PDFString.of(address) } })

  const pages = CHAPTERS.map((chapter, index) => {
    const page = pdf.addPage(PAPER)
    page.drawText(chapter, { x: LEFT, y: 740, size: index ? 24 : 32, font: bold, color: INK })
    page.drawLine({
      start: { x: LEFT, y: 722 },
      end: { x: PAPER[0] - LEFT, y: 722 },
      thickness: 1.5,
      color: CRUST,
    })
    for (const [line, words] of (TEXT[chapter] ?? []).entries())
      page.drawText(words, { x: LEFT, y: 690 - line * 22, size: 12, font: plain, color: INK })
    page.drawText(`The bakery, ${index + 1}`, {
      x: LEFT,
      y: 40,
      size: 10,
      font: plain,
      color: QUIET,
    })
    return page
  })
  const [welcome, flour, morning, order, suppliers] = pages

  welcome.drawText('How we run the bakery', { x: LEFT, y: 690, size: 16, font: plain, color: INK })
  for (const [index, chapter] of CHAPTERS.slice(1).entries())
    link(welcome, LEFT, 630 - index * 26, chapter, {
      Dest: [pages[index + 1].ref, 'XYZ', null, 780, null],
    })

  for (const [row, [time, what]] of TIMES.entries()) {
    const y = 590 - row * 30
    morning.drawRectangle({ x: LEFT, y, width: 467, height: 30, borderColor: QUIET })
    morning.drawText(time, { x: LEFT + 10, y: y + 10, size: 12, font: bold, color: INK })
    morning.drawText(what, { x: LEFT + 90, y: y + 10, size: 12, font: plain, color: INK })
  }

  link(suppliers, LEFT, 640, 'The mill', website('https://example.com/mill'))
  link(suppliers, LEFT, 614, 'Write to the dairy', website('mailto:dairy@example.com'))

  const comment = { T: PDFString.of('Dana Reed'), M: PDFString.fromDate(WHEN) }
  const marked = plain.widthOfTextAtSize('Feed the starter at six in the evening.', 12)
  const [left, right, bottom, top] = [LEFT, LEFT + marked, 642, 657]
  annotate(flour, {
    ...comment,
    Subtype: 'Highlight',
    NM: PDFString.of('starter'),
    Contents: PDFString.of('Does this hold in winter?'),
    Rect: [left, bottom, right, top],
    QuadPoints: [left, top, right, top, left, bottom, right, bottom],
    C: [1, 0.84, 0.2],
  })
  annotate(morning, {
    ...comment,
    Subtype: 'Text',
    Name: 'Comment',
    NM: PDFString.of('counter'),
    Contents: PDFString.of('Three people on Saturday.'),
    Rect: [500, 640, 520, 660],
    C: [1, 0.84, 0.2],
  })

  const form = pdf.getForm()
  const field = (words, y) =>
    order.drawText(words, { x: LEFT, y, size: 12, font: plain, color: INK })
  const box = { x: 190, width: 300, height: 24, borderColor: QUIET, font: plain }
  field('Name', 640)
  form.createTextField('name').addToPage(order, { ...box, y: 632 })
  field('Bread', 600)
  const bread = form.createDropdown('bread')
  bread.setOptions(['Country loaf', 'Rye bread', 'Croissants'])
  bread.addToPage(order, { ...box, y: 592 })
  field('Sliced', 560)
  form
    .createCheckBox('sliced')
    .addToPage(order, { x: 190, y: 554, width: 18, height: 18, borderColor: QUIET })

  const outline = context.nextRef()
  const entries = CHAPTERS.map(() => context.nextRef())
  for (const [index, chapter] of CHAPTERS.entries())
    context.assign(
      entries[index],
      context.obj({
        Title: PDFString.of(chapter),
        Parent: outline,
        Dest: [pages[index].ref, 'XYZ', null, 780, null],
        ...(index && { Prev: entries[index - 1] }),
        ...(entries[index + 1] && { Next: entries[index + 1] }),
      }),
    )
  context.assign(
    outline,
    context.obj({ First: entries[0], Last: entries.at(-1), Count: entries.length }),
  )
  pdf.catalog.set(PDFName.of('Outlines'), outline)
  return pdf.save({ useObjectStreams: false })
}

/** One page that is only a picture, as a scanner makes it. */
export async function scannedPdf(jpeg) {
  const pdf = await PDFDocument.create({ updateMetadata: false })
  const picture = await pdf.embedJpg(jpeg)
  pdf.addPage(PAPER).drawImage(picture, { x: 0, y: 0, width: PAPER[0], height: PAPER[1] })
  return pdf.save({ useObjectStreams: false })
}
