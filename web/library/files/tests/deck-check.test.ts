import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { openPptx } from '@genoffice/pptx-engine'
import { elementDurableId, opNames } from '../../../../packages/pptx-ops/src/index'
import type { Edit, EditAnswer, FieldShape, Slide, SlidePlace } from '../contract'
import { withPart, words } from './decks'
import { everyEditAtOnce, LISTS } from './every-edit'
import { bytesOf, changedParts, inRepo, sample } from './library'
import { deckIn, openSession } from './session'

const { edit, read, capabilities } = openSession()
const deck = sample('plan.pptx')
const DECKS: Record<string, Uint8Array> = {
  'plan.pptx': deck,
  'korean.pptx': sample('korean.pptx'),
  'blank.pptx': inRepo('apps/shell/build/shell-new/blank.pptx'),
  '01_standard_business.pptx': inRepo(
    'packages/pptx-engine/tests/fixtures/01_standard_business.pptx',
  ),
  '05_unicode_cjk_emoji.pptx': inRepo(
    'packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx',
  ),
}

const title = { slide: 0, el: 'e_2' }
const setTitle: Edit = { op: 'setText', target: title, paragraphs: words('here') }

const without = (pattern: RegExp) => (xml: string) => xml.replace(pattern, '')

const contentOf = async (file: Uint8Array) => deckIn(await read(file))
const slidesOf = async (file: Uint8Array) => (await contentOf(file)).slides

async function objectsOf(file: Uint8Array) {
  const { deck } = await openPptx(file)
  return deck.slides.map(({ path, elements }) => ({
    path,
    objects: elements.map((element) => ({
      id: elementDurableId(element) ?? '',
      xml: element.anchor.originalXml,
    })),
  }))
}

async function expectTheRestAsItWas(source: Uint8Array, answer: EditAnswer): Promise<void> {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  const [first, now] = [await objectsOf(source), await objectsOf(answer.bytes)]
  const named = new Set<string>()
  const changed = new Set<string>()
  const taken = new Set<number>()
  for (const { before, after } of answer.changes)
    for (const [place, slides] of [
      [before, first],
      [after, now],
    ] as const) {
      if (!place) continue
      if ('part' in place) {
        named.add(place.part)
        continue
      }
      const { slide, el, group } = place as SlidePlace & { slide: number }
      named.add(slides[slide]!.path)
      if (place !== before) continue
      if (!el && !after) taken.add(slide)
      changed.add(`${slide} ${group ?? el}`)
    }
  const listsParts = /(?:^|\/)_rels\/|^\[Content_Types\]\.xml$/
  const rest = changedParts(source, answer.bytes)
  expect(rest.filter((name) => !named.has(name) && !listsParts.test(name))).toEqual([])
  for (const [slide, { path, objects }] of first.entries()) {
    if (taken.has(slide)) continue
    const left = objects.filter(({ id }) => !changed.has(`${slide} ${id}`))
    const after = now.find((each) => each.path === path)!.objects
    expect(after).toEqual(expect.arrayContaining(left))
  }
}

function editsOfItsOwn(slides: readonly Slide[]): Edit[] {
  const box = { x: 914400, y: 914400, cx: 2743200, cy: 914400 }
  return slides.flatMap(({ place, elements }) => [
    ...elements.flatMap(({ type, place: { group: _none, ...target } }): Edit[] => {
      const each: Edit[] = [
        { op: 'setElementAltText', target, text: 'Seen' },
        { op: 'reorderElement', target, dir: 'front' },
        { op: 'setTransform', target, box },
      ]
      if (type === 'text' || type === 'shape')
        each.push(
          { op: 'setText', target, paragraphs: words('Hello 안녕') },
          { op: 'setFont', target, font: { strike: false, fontSizePt: 31 } },
          { op: 'setText', target, paragraphs: words('Hello') },
        )
      if (type === 'table')
        each.push(
          { op: 'setTableCell', target, row: 0, col: 0, paragraphs: words('Hello') },
          {
            op: 'tableStructure',
            target,
            kind: 'insert-row',
            index: 0,
            as: `row of ${target.slide} ${target.el}`,
          },
          { op: 'tableStructure', target, kind: 'delete-row', index: 0 },
          {
            op: 'setTableCell',
            target,
            row: { created: `row of ${target.slide} ${target.el}` },
            col: 0,
            paragraphs: words('Hello'),
          },
        )
      if (type === 'chart') each.push({ op: 'setChart', target, patch: { title: 'Hello' } })
      if (type === 'picture')
        each.push({ op: 'formatPicture', target, patch: { transparent: '#FFFFFF' } })
      return each
    }),
    { op: 'setNotes', target: place, text: 'Hello' },
    { op: 'duplicateSlide', target: place },
    ...(place.slide === 0 ? [] : [{ op: 'moveSlide', target: place, to: 0 }]),
  ])
}

describe('the list of what is possible', () => {
  test('names every edit that GenOffice has and the one for a second file, each with its fields or the reason', async () => {
    const { pptx } = await capabilities()
    expect(pptx.map(({ op }) => op).sort()).toEqual([...opNames(), 'append_document'].sort())
    for (const each of pptx) {
      if (!each.supported) expect(each.reason).toMatch(/\w+ .*\.$/)
      else
        expect(each.fields).toMatchObject({
          type: 'object',
          required: expect.arrayContaining(['op']),
        })
    }
    const undescribed = pptx.filter((each) => !each.supported && /not described/.test(each.reason))
    expect(undescribed).toEqual([])
  })

  test('has an example here for every edit that is supported', async () => {
    const { pptx } = await capabilities()
    const supported = pptx.filter((each) => each.supported).map(({ op }) => op)
    expect(Object.keys(LISTS).sort()).toEqual(supported.sort())
  })

  test('says which fields are places', async () => {
    const { pptx } = await capabilities()
    const fieldsOf = (op: string) => {
      const found = pptx.find((each) => each.op === op)
      return found?.supported ? found.fields.properties! : {}
    }
    const place = (kind: string): FieldShape => expect.objectContaining({ place: kind })
    expect(fieldsOf('setTableCell')).toMatchObject({
      target: { properties: { slide: place('slide'), el: place('element') } },
      row: place('row'),
      col: place('column'),
    })
    expect(fieldsOf('moveSlide')).toMatchObject({ to: place('slide') })
  })
})

describe('reading', () => {
  test('gives each element with the place that an edit takes', async () => {
    const group = { op: 'groupElements', target: { slide: 1 }, els: ['e_2', 'e_3'] }
    const source = bytesOf(await edit(deck, [group]))
    for (const { elements } of await slidesOf(source))
      for (const element of elements.flatMap((each) => [each, ...(each.children ?? [])])) {
        const { slide, el, group } = element.place
        const hide = { op: 'setElementName', target: { slide, el }, name: 'Found', group }
        const slides = await slidesOf(bytesOf(await edit(source, [hide])))
        const after = slides[slide as number]!.elements.flatMap((each) => [
          each,
          ...(each.children ?? []),
        ])
        const named = after.filter(({ name }) => name === 'Found')
        expect(named.map(({ type, text }) => [type, text])).toEqual([[element.type, element.text]])
      }
  })

  test('gives notes, comments, layouts and sections', async () => {
    const source = bytesOf(
      await edit(deck, [
        { op: 'setNotes', target: { slide: 0 }, text: 'Speak slowly' },
        { op: 'addComment', target: { slide: 0 }, author: 'Kim', text: 'Good' },
        { op: 'addSection', atSlideIndex: 1, name: 'Main' },
      ]),
    )
    expect(await read(source)).toMatchObject({
      status: 'done',
      format: 'pptx',
      content: {
        slides: [
          {
            place: { slide: 0 },
            id: 's_1',
            notes: 'Speak slowly',
            comments: [{ author: 'Kim', text: 'Good' }],
          },
          {},
          {},
        ],
        sections: expect.arrayContaining([
          expect.objectContaining({ name: 'Main', slides: [1, 2] }),
        ]),
        layouts: expect.arrayContaining([expect.objectContaining({ index: 0 })]),
      },
    })
  })

  test('refuses what it can not read', async () => {
    expect(await read(Buffer.from('text'))).toMatchObject({ status: 'unsupported', edit: null })
    const broken = withPart(deck, 'ppt/presentation.xml', () => '<broken')
    expect(await read(broken)).toMatchObject({ status: 'failed', step: 'open' })
  })
})

describe('the check is silent', () => {
  test.each(Object.keys(LISTS))('on %s', async (op) => {
    await expectTheRestAsItWas(deck, await edit(deck, LISTS[op]!))
  })

  test.each(Object.keys(DECKS))('on every edit at once in %s', async (name) => {
    const source = DECKS[name]!
    await expectTheRestAsItWas(source, await edit(source, everyEditAtOnce(await contentOf(source))))
  })

  test.each(Object.keys(DECKS))('on edits of what %s has itself', async (name) => {
    const source = DECKS[name]!
    await expectTheRestAsItWas(source, await edit(source, editsOfItsOwn(await slidesOf(source))))
  })

  test('on a picture, a chart, notes and comments that an edit is there to delete', async () => {
    const full = bytesOf(
      await edit(deck, [
        { op: 'setNotes', target: { slide: 0 }, text: 'Speak slowly' },
        { op: 'addComment', target: { slide: 0 }, author: 'Kim', text: 'Good' },
      ]),
    )
    const answer = await edit(full, [
      { op: 'setNotes', target: { slide: 0 }, text: '' },
      { op: 'deleteComment', target: { slide: 0 }, authorId: 0, idx: 1 },
      { op: 'deleteElement', target: { slide: 1, el: 'e_4' } },
      { op: 'deleteSlide', target: { slide: 2 } },
    ])
    await expectTheRestAsItWas(full, answer)
    const slides = await slidesOf(bytesOf(answer))
    expect(slides.map(({ notes, comments }) => [notes, comments])).toEqual([
      ['', []],
      ['', []],
    ])
  })
})

describe('a file that is not what the edits left', () => {
  test('is refused when an edit was not saved', async () => {
    const original = strFromU8(unzipSync(deck)['ppt/slides/slide1.xml']!)
    const answer = await edit(deck, [setTitle], (saved) =>
      withPart(saved, 'ppt/slides/slide1.xml', () => original),
    )
    expect(answer).toEqual({
      status: 'failed',
      edit: 0,
      earlierEdit: null,
      step: 'check',
      reason: expect.stringContaining('slide 0 is not in the new file'),
      places: [{ slide: 0 }],
    })
  })

  const slide = (number: number) => `ppt/slides/slide${number}.xml`
  test.each([
    ['a picture', slide(2), without(/<p:pic>[\s\S]*?<\/p:pic>/), { slide: 1, el: 'e_4' }],
    [
      'a chart',
      slide(3),
      without(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/),
      { slide: 2, el: 'e_3' },
    ],
    ['the notes', 'ppt/notesSlides/notesSlide1.xml', without(/Speak slowly/), { slide: 0 }],
    [
      'the comment "Good"',
      'ppt/comments/comment1.xml',
      without(/<p:cm [\s\S]*<\/p:cm>/),
      { slide: 0 },
    ],
  ])('is refused when %s is missing', async (what, part, spoil, place) => {
    const full = bytesOf(
      await edit(deck, [
        { op: 'setNotes', target: { slide: 0 }, text: 'Speak slowly' },
        { op: 'addComment', target: { slide: 0 }, author: 'Kim', text: 'Good' },
      ]),
    )
    expect(await edit(full, [setTitle], (saved) => withPart(saved, part, spoil))).toEqual({
      status: 'failed',
      edit: null,
      earlierEdit: null,
      step: 'check',
      reason: expect.stringContaining(`has lost ${what}`),
      places: [place],
    })
  })

  test.each([
    ['another theme', 'ppt/theme/theme1.xml', (xml: string) => xml.replace('<a:', ' <a:')],
    ['no picture behind the element', 'ppt/media/image1.png', undefined],
  ])('is refused when it has %s', async (_, part, spoil) => {
    expect(await edit(deck, [setTitle], (saved) => withPart(saved, part, spoil))).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringMatching(/theme1\.xml|slide2\.xml/),
    })
  })
})
