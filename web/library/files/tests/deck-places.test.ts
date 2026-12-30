import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Change, Edit, SlidePlace } from '../contract'
import { cellXml, groupXml, paragraphXml, shapeXml, tableXml, withObjects, words } from './decks'
import { sample } from './library'
import { deckIn, openSession } from './session'

const { edit, read } = openSession()
const deck = sample('plan.pptx')

const setText = (slide: SlidePlace['slide'], el: SlidePlace['el'], text: string): Edit => ({
  op: 'setText',
  target: { slide, el },
  paragraphs: words(text),
})

async function edited(source: Uint8Array, ...edits: Edit[]) {
  const answer = await edit(source, edits)
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  return answer
}

function textsOf(file: Uint8Array): string[][] {
  const parts = unzipSync(file)
  const xml = (name: string) => strFromU8(parts[name]!)
  const links = xml('ppt/_rels/presentation.xml.rels')
  const order = xml('ppt/presentation.xml').matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)
  return [...order].map(([, id]) => {
    const link = links.match(/<Relationship\b[^>]*>/g)!.find((each) => each.includes(`Id="${id}"`))
    const [, target] = /Target="([^"]+)"/.exec(link!)!
    const texts = xml(`ppt/${target}`).matchAll(/<a:t>([^<]*)<\/a:t>/g)
    return [...texts].map(([, text]) => text!)
  })
}

const TITLES = ['사업 계획', '올해 할 일', '분기 목표']
const titles = (file: Uint8Array) => textsOf(file).map(([title]) => title)

describe('a slide of the first file is found', () => {
  const add: Edit = { op: 'addBlankSlide', target: { slide: 0 } }
  const remove: Edit = { op: 'deleteSlide', target: { slide: 0 } }
  const move: Edit = { op: 'moveSlide', target: { slide: 2 }, to: 0 }
  test.each([
    ['one was inserted', [add], [TITLES[0], undefined, 'here', TITLES[2]]],
    ['one was deleted', [remove], ['here', TITLES[2]]],
    ['one was moved', [move], [TITLES[2], TITLES[0], 'here']],
    ['all three', [add, remove, { ...move, to: 1 }], [undefined, TITLES[2], 'here']],
  ] as [string, Edit[], unknown[]][])('after %s', async (_, before, expected) => {
    for (const place of [1, 's_2']) {
      const { bytes } = await edited(deck, ...before, setText(place, 'e_2', 'here'))
      expect(titles(bytes)).toEqual(expected)
    }
  })

  test('and its identifier never means the new slide that GenOffice gives it to', async () => {
    const list = [
      { op: 'deleteSlide', target: { slide: 2 } },
      { op: 'addBlankSlide', target: { slide: 1 }, as: 'new' },
    ]
    const { bytes } = await edited(deck, ...list)
    const { slides } = deckIn(await read(bytes))
    expect(slides.map(({ id }) => id)).toEqual(['s_1', 's_2', 's_3'])

    const notes: Edit = { op: 'setNotes', target: { slide: 's_3' }, text: 'x' }
    expect(await edit(deck, [...list, notes])).toMatchObject({
      status: 'failed',
      edit: 2,
      earlierEdit: 0,
      step: 'address',
      places: [{ slide: 's_3' }],
    })
  })
})

describe('an element of the first file is found', () => {
  test('after others were inserted, deleted and moved', async () => {
    const box = { x: 0, y: 0, cx: 914400, cy: 914400 }
    const { bytes } = await edited(
      deck,
      { op: 'addElement', target: { slide: 1 }, kind: 'rect', offset: box, paragraphs: words('a') },
      { op: 'deleteElement', target: { slide: 1, el: 'e_2' } },
      { op: 'reorderElement', target: { slide: 1, el: 'e_3' }, dir: 'front' },
      setText(1, 'e_3', 'here'),
    )
    expect(textsOf(bytes)[1]).toEqual(['a', 'here'])
  })

  test('on its slide only', async () => {
    const { bytes } = await edited(deck, setText(1, 'e_2', 'here'))
    expect(titles(bytes)).toEqual([TITLES[0], 'here', TITLES[2]])
  })

  test('on a copy of its slide, by the place it has in the first file', async () => {
    const { bytes } = await edited(
      deck,
      { op: 'duplicateSlide', target: { slide: 0 }, as: 'copy' },
      setText({ created: 'copy' }, 'e_2', 'on the copy'),
      setText(0, 'e_3', 'on the first'),
    )
    expect(textsOf(bytes).slice(0, 2)).toEqual([
      [TITLES[0], 'on the first'],
      ['on the copy', '기획팀'],
    ])
  })
})

test('elements with one shape id are told apart by what else identifies them', async () => {
  const ids = [1, 2, 3].map((each) => `{0000000${each}-0000-0000-0000-000000000000}`)
  const same = ids.map((id) => shapeXml(9, paragraphXml(`old ${id[8]}`), id))
  const source = withObjects(deck, ...same)
  const { bytes } = await edited(
    source,
    { op: 'deleteElement', target: { slide: 0, el: 'e_00000001' } },
    setText(0, 'e_00000002', 'here'),
  )
  expect(textsOf(bytes)[0]!.slice(-2)).toEqual(['here', 'old 3'])
})

test('several members of a group are deleted by one edit, in the group or out of it', async () => {
  const members = [10, 11, 12].map((id) => shapeXml(id, paragraphXml(`${id}`)))
  const source = withObjects(deck, groupXml(9, ...members))
  const remove = {
    op: 'deleteElement',
    target: { slide: 0, el: 'e_10' },
    group: 'e_9',
    els: ['e_10', 'e_11'],
  }
  const ungroup = { op: 'ungroupElement', target: { slide: 0, el: 'e_9' } }
  for (const before of [[], [ungroup]]) {
    const { bytes } = await edited(source, ...before, remove)
    expect(textsOf(bytes)[0]!.slice(2)).toEqual(['12'])
  }
})

test('a member of a group in a group is found after the outer group is gone', async () => {
  const [outer, inner] = [shapeXml(10, paragraphXml('outer')), shapeXml(12, paragraphXml('inner'))]
  const other = shapeXml(13, paragraphXml('other'))
  const source = withObjects(deck, groupXml(9, outer, groupXml(11, inner, other)))
  const member = { ...setText(0, 'e_12', 'here'), group: 'e_9' }
  const target = { slide: 0, el: 'e_9' }
  for (const before of [
    { op: 'ungroupElement', target },
    { op: 'deleteElement', target: { ...target, el: 'e_10' }, group: 'e_9' },
  ]) {
    const { bytes, changes } = await edited(source, before, member)
    expect(textsOf(bytes)[0]).toContain('here')
    const [found] = changes.filter(({ edit }) => edit === 1)
    expect(found!.before).toEqual({ slide: 0, el: 'e_12', group: 'e_9' })
  }
})

test('a member of a group that is gone is placed by its lengths on the slide', async () => {
  const [one, other] = [shapeXml(10, paragraphXml('one')), shapeXml(11, paragraphXml('other'))]
  const source = withObjects(deck, groupXml(9, one, other))
  const ungroup = { op: 'ungroupElement', target: { slide: 0, el: 'e_9' } }
  const box = { x: 1828800, y: 914400, cx: 914400, cy: 914400 }
  const move = { op: 'setTransform', target: { slide: 0, el: 'e_10' }, group: 'e_9' }
  const { bytes } = await edited(source, ungroup, { ...move, absBox: box })
  const { slides } = deckIn(await read(bytes))
  const moved = slides[0]!.elements.find(({ text }) => text === 'one')
  expect(moved!.box).toMatchObject(box)
  expect(await edit(source, [ungroup, { ...move, box }])).toMatchObject({
    status: 'failed',
    edit: 1,
    step: 'address',
  })
})

test('a link leads to the slide that is meant after slides moved', async () => {
  const link = (slideIndex: unknown): Edit => ({
    op: 'setText',
    target: { slide: 0, el: 'e_2' },
    paragraphs: [{ runs: [{ text: 'go', link: { kind: 'slide', slideIndex } }] }],
  })
  const { bytes: source } = await edited(deck, link(1))
  const add = { op: 'addBlankSlide', target: { slide: 0 }, as: 'new' }
  const leadsTo = async (...edits: Edit[]) => {
    const { bytes } = await edited(source, ...edits)
    const links = strFromU8(unzipSync(bytes)['ppt/slides/_rels/slide1.xml.rels']!)
    return links.match(/slides?\/?slide\d|"slide\d/g)!.map((each) => each.slice(-1))
  }
  expect(await leadsTo(add, link({ created: 'new' }))).toEqual(['4'])
  expect(await leadsTo(add, link(2))).toEqual(['3'])
  expect(await leadsTo(link(2), { op: 'moveSlide', target: { slide: 2 }, to: 0 })).toEqual(['3'])
})

test('what an edit made is found on a copy of its slide by its name', async () => {
  const { bytes } = await edited(
    deck,
    { op: 'groupElements', target: { slide: 0 }, els: ['e_2', 'e_3'], as: 'group' },
    { op: 'duplicateSlide', target: { slide: 0 }, as: 'copy' },
    { ...setText({ created: 'copy' }, 'e_2', 'here'), group: { created: 'group' } },
  )
  expect(titles(bytes).slice(0, 2)).toEqual([TITLES[0], 'here'])
})

test('animations that are alike are told apart by their place', async () => {
  const fade = { op: 'addAnimation', target: { slide: 0, el: 'e_2' }, effect: 'fade' }
  const { bytes: source } = await edited(deck, fade, fade)
  const remove = (seq: number) => ({ op: 'removeAnimation', target: { slide: 0 }, seq })
  await edited(source, remove(0), remove(1))
  expect(await edit(source, [remove(0), remove(0)])).toMatchObject({
    status: 'failed',
    edit: 1,
    earlierEdit: 0,
  })
})

test('a comment is found by its number or its name, and once deleted names the edit', async () => {
  const add = { op: 'addComment', target: { slide: 0 }, author: 'Kim', text: 'Good' }
  const { bytes: source } = await edited(deck, add)
  const remove = (authorId: unknown, idx: unknown) => ({
    op: 'deleteComment',
    target: { slide: 0 },
    authorId,
    idx,
  })
  expect(await edit(source, [remove(0, 1), add, remove(0, 1)])).toMatchObject({
    status: 'failed',
    edit: 2,
    earlierEdit: 0,
    step: 'address',
  })
  const named = { created: 'comment' }
  await edited(source, remove(0, 1), { ...add, as: 'comment' }, remove(named, named))
})

describe('a table', async () => {
  const offset = { x: 0, y: 0, cx: 5486400, cy: 1371600 }
  const cell = (row: unknown, col: unknown, text: string, target: object): Edit => ({
    op: 'setTableCell',
    target,
    row,
    col,
    paragraphs: words(text),
  })
  const made = { slide: 0, el: { created: 'table' } }
  const numbers = [0, 1, 2]
  const { bytes: withTable } = await edited(
    deck,
    { op: 'addTable', target: { slide: 0 }, rows: 3, cols: 3, offset, as: 'table' },
    ...numbers.flatMap((row) => numbers.map((col) => cell(row, col, `${row}${col}`, made))),
  )
  const tableOf = async (file: Uint8Array) => {
    const { slides } = deckIn(await read(file))
    return slides[0]!.elements.find(({ type }) => type === 'table')!
  }
  const { place: target } = await tableOf(withTable)
  const structure = (kind: string, index: number, more: object = {}): Edit => ({
    op: 'tableStructure',
    target,
    kind,
    index,
    ...more,
  })

  test('is read with a text for each cell', async () => {
    expect((await tableOf(withTable)).cells).toEqual([
      ['00', '01', '02'],
      ['10', '11', '12'],
      ['20', '21', '22'],
    ])
  })

  test.each([
    [
      'rows were inserted and deleted',
      [structure('insert-row', 0, { count: 2 }), structure('delete-row', 1)],
      [
        ['00', '01', '02'],
        ['', '', ''],
        ['', '', ''],
        ['20', '21', 'here'],
      ],
    ],
    [
      'columns were inserted and deleted',
      [structure('insert-col', 2, { before: true }), structure('delete-col', 0)],
      [
        ['01', '', '02'],
        ['11', '', '12'],
        ['21', '', 'here'],
      ],
    ],
    [
      'an insertion parted the rows that are deleted',
      [structure('insert-row', 0), structure('delete-row', 0, { count: 2 })],
      [
        ['', '', ''],
        ['20', '21', 'here'],
      ],
    ],
    [
      'a cell before it was split',
      [{ op: 'tableMerge', target, kind: 'split', row: 0, col: 0, cols: 2, rows: 2 }],
      [
        ['00', '', '01', '02'],
        ['', '', null, null],
        ['10', null, '11', '12'],
        ['20', null, '21', 'here'],
      ],
    ],
  ] as [string, Edit[], unknown[][]][])('has its cells after %s', async (_, before, expected) => {
    const { bytes } = await edited(withTable, ...before, cell(2, 2, 'here', target))
    expect((await tableOf(bytes)).cells).toEqual(expected)
  })

  test('that has an empty cell is found after a split', async () => {
    const source = withObjects(deck, tableXml(9, '<a:tc/>', cellXml('below')))
    const own = { slide: 0, el: 'e_9' }
    const { bytes } = await edited(
      source,
      { op: 'tableMerge', target: own, kind: 'split', row: 0, col: 0, cols: 1, rows: 2 },
      cell(1, 0, 'here', own),
    )
    expect(textsOf(bytes)[0]!.slice(-1)).toEqual(['here'])
  })

  test('merges a cell only with the one that is next to it in the file', async () => {
    const merge = { op: 'tableMerge', target, kind: 'merge-right', row: 0, col: 0 }
    const range = { ...merge, kind: 'merge-range', row2: 0, col2: 1 }
    const inserted = structure('insert-col', 0)
    expect(await edit(withTable, [inserted, merge])).toMatchObject({
      status: 'failed',
      edit: 1,
      reason: expect.stringContaining('merge-range'),
    })
    expect(await edit(withTable, [structure('delete-col', 1), merge])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
    })
    const { bytes } = await edited(withTable, inserted, range)
    expect((await tableOf(bytes)).cells![0]!.slice(1)).toEqual([null, null, '02'])
    await edited(withTable, merge, merge)
  })

  test('refuses to count on from a new row into those of the file', async () => {
    const list = [
      structure('insert-row', 0, { as: 'row' }),
      { ...structure('delete-row', 0, { count: 2 }), index: { created: 'row' } },
    ]
    expect(await edit(withTable, list)).toMatchObject({ status: 'failed', edit: 1 })
  })

  test('takes the name of a new row', async () => {
    const { bytes } = await edited(
      withTable,
      structure('insert-row', 1, { as: 'row' }),
      structure('delete-row', 0),
      cell({ created: 'row' }, 1, 'here', target),
    )
    expect((await tableOf(bytes)).cells![1]).toEqual(['', 'here', ''])
  })

  test('refuses a cell of a row that was deleted, and one that another cell covers', async () => {
    const deleted = [structure('delete-row', 1), cell(1, 1, 'x', target)]
    expect(await edit(withTable, deleted)).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      places: [{ ...target, row: 1, col: 1 }],
    })
    const merge = { op: 'tableMerge', target, kind: 'merge-right', row: 0, col: 0 }
    expect(await edit(withTable, [merge, cell(0, 1, 'x', target)])).toMatchObject({
      status: 'failed',
      edit: 1,
      reason: expect.stringContaining('covered'),
    })
  })
})

describe('what an edit makes', () => {
  const add: Edit = { op: 'addBlankSlide', target: { slide: 0 }, as: 'new' }

  test('is used by its name', async () => {
    const { bytes } = await edited(
      deck,
      { op: 'addSlideWithLayout', target: { slide: 0 }, layout: 0, as: 'new' },
      { op: 'moveSlide', target: { slide: 0 }, to: 2 },
      setText({ created: 'new' }, 'e_2', 'here'),
    )
    expect(titles(bytes)).toEqual(['here', TITLES[1], TITLES[2], TITLES[0]])
  })

  test.each([
    ['of nothing', [setText({ created: 'new' }, 'e_2', 'x')], 0],
    ['of a later edit', [setText({ created: 'new' }, 'e_2', 'x'), add], 0],
    ['of two things', [add, add], 1],
    ['of another kind', [add, setText(0, { created: 'new' }, 'x')], 1],
  ] as [string, Edit[], number][])('is not found by a name %s', async (_, edits, index) => {
    const answer = await edit(deck, edits)
    expect(answer).toMatchObject({ status: 'failed', step: 'address', edit: index })
  })
})

describe('an edit to what an earlier edit', () => {
  test('deleted names both', async () => {
    const edits = [{ op: 'deleteElement', target: { slide: 0, el: 'e_2' } }, setText(0, 'e_2', 'x')]
    expect(await edit(deck, edits)).toEqual({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(/Edit 1 \(setText\).*Edit 0 \(deleteElement\)/),
      places: [{ slide: 0, el: 'e_2' }],
    })
  })

  test('put into a group names both, and says to change the order', async () => {
    const group: Edit = { op: 'groupElements', target: { slide: 0 }, els: ['e_2', 'e_3'], as: 'g' }
    const change = setText(0, 'e_3', 'here')
    expect(await edit(deck, [group, change])).toEqual({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(
        /Edit 1 \(setText\).*Edit 0 \(groupElements\).*put Edit 1 \(setText\) before Edit 0/,
      ),
      places: [{ slide: 0, el: 'e_3' }],
    })
    const inGroup = { ...change, group: { created: 'g' } }
    for (const edits of [
      [change, group],
      [group, inGroup],
    ])
      expect(textsOf((await edited(deck, ...edits)).bytes)[0]).toEqual([TITLES[0], 'here'])
  })
})

test('the answer lists each changed place with its edit, as it was and as it is', async () => {
  const { bytes, changes } = await edited(
    deck,
    { op: 'addBlankSlide', target: { slide: 0 } },
    { op: 'deleteElement', target: { slide: 1, el: 'e_4' } },
    setText(1, 'e_3', 'here'),
    { op: 'moveSlide', target: { slide: 2 }, to: 0 },
  )
  const inSlides = changes.filter(({ before, after }) => 'slide' in (before ?? after)!)
  const el = expect.stringMatching(/^e_/)
  expect(inSlides).toEqual([
    { edit: 0, before: null, after: { slide: 2 } },
    { edit: 1, before: { slide: 1, el: 'e_4' }, after: null },
    { edit: 2, before: { slide: 1, el: 'e_3' }, after: { slide: 3, el } },
    { edit: 3, before: { slide: 2 }, after: { slide: 0 } },
  ] satisfies Change[])
  const { slide, el: id } = inSlides[2]!.after as { slide: number; el: string }
  const { bytes: again } = await edited(bytes, setText(slide, id, 'there'))
  expect(textsOf(again)[3]).toEqual([TITLES[1], 'there'])
})
