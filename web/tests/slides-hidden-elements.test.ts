import { describe, expect, test } from 'vitest'
import type { Slide, SlideElement } from '@genoffice/pptx-engine'
import { hidesSomething, slidesAsAgentSees, whyOpsAreRefused } from '../apps/slides-hidden-elements'

const body = (...runs: { text: string; redact?: string }[]) => ({ paragraphs: [{ runs }] })
const element = (id: string, rest: object) => ({ id, ...rest }) as unknown as SlideElement
const hidden = body(
  { text: 'call ' },
  { text: '010-', redact: 'phone' },
  { text: '1234', redact: 'phone' },
)
const deck = (...slides: SlideElement[][]) =>
  slides.map((elements, index) => ({
    path: `ppt/slides/slide${index + 1}.xml`,
    elements,
  })) as unknown as Slide[]

const open = element('open', { type: 'text', text: body({ text: 'open words' }) })
const secret = element('secret', { type: 'text', text: hidden })
const table = element('table', {
  type: 'table',
  rows: [[{ text: body({ text: 'cell' }) }, { text: hidden }, {}]],
})
const picture = element('picture', { type: 'picture', redact: 'face' })
const group = element('group', {
  type: 'group',
  children: [
    element('open in group', { type: 'text', text: body({ text: 'open words' }) }),
    element('secret in group', { type: 'text', text: hidden }),
  ],
})

test.each([
  ['a text box', secret, true],
  ['a table', table, true],
  ['a picture', picture, true],
  ['a group', group, true],
  ['a text box with nothing hidden', open, false],
])('%s says whether it hides something', (_name, each, hides) => {
  expect(hidesSomething(each)).toBe(hides)
})

test('an agent sees a placeholder once in the place of hidden words, wherever they are', () => {
  const seen = JSON.stringify(slidesAsAgentSees(deck([secret, table, group])))
  expect(seen).not.toMatch(/010-|1234/)
  expect(seen.match(/\{\{phone\}\}/g)).toHaveLength(3)
  expect(seen).toContain('open words')
})

describe('while something is hidden on the first slide', () => {
  const slides = deck([open, secret, table, picture, group], [open])
  const refused = (...ops: object[]) => whyOpsAreRefused(ops, slides)

  test.each([
    ['a search of the whole deck', { op: 'findReplace', find: 'x', replace: 'y' }],
    ['a search of that slide', { op: 'findReplace', slideIndex: 0, find: 'x', replace: 'y' }],
    ['a search of that text', { op: 'findReplace', elementId: 'secret', find: 'x', replace: 'y' }],
    [
      'a search of a text without a name',
      { op: 'findReplace', elementId: '', find: 'x', replace: 'y' },
    ],
    [
      'a search of a slide by its id',
      { op: 'findReplace', slideIndex: 's_2', find: 'x', replace: 'y' },
    ],
    ['new text over it', { op: 'setText', target: { slide: 0, el: 'secret' }, text: 'x' }],
    ['new text over it in a group', { op: 'setText', target: { slide: 0, el: 'group' } }],
    [
      'new text over it by its own name',
      { op: 'setText', target: { slide: 0, el: 'secret in group' } },
    ],
    ['its deletion', { op: 'deleteElement', target: { slide: 0, el: 'picture' } }],
    ['the deletion of its slide', { op: 'deleteSlide', target: { slide: 0 } }],
    ['another mark', { op: 'setRedaction', target: { slide: 1, el: 'open' }, label: null }],
  ])('%s is refused', (_name, op) => expect(refused(op)).toBeTruthy())

  test.each([
    ['a search of another slide', { op: 'findReplace', slideIndex: 1, find: 'x', replace: 'y' }],
    ['new text elsewhere', { op: 'setText', target: { slide: 0, el: 'open' }, text: 'x' }],
    ['new text beside it', { op: 'setText', target: { slide: 0, el: 'open in group' }, text: 'x' }],
    ['moving it', { op: 'setTransform', target: { slide: 0, el: 'secret' } }],
    ['the deletion of another slide', { op: 'deleteSlide', target: { slide: 1 } }],
  ])('%s is not refused', (_name, op) => expect(refused(op)).toBeUndefined())

  test('a search gets the same answer whether or not the hidden words hold what it looks for', () => {
    const search = (find: string) => refused({ op: 'findReplace', find, replace: find })
    expect(search('010')).toBe(search('nowhere'))
  })

  test('what is hidden is not put into a new group that the next op deletes', () => {
    const together = { op: 'groupElements', target: { slide: 0 }, els: ['open', 'secret'] }
    expect(refused(together, { op: 'deleteElement', target: { slide: 0, el: 'e_9' } })).toBeTruthy()
    expect(refused(together)).toBeUndefined()
  })

  test('slides are not renumbered in front of an op that names its slide by number', () => {
    const swap = { op: 'moveSlide', target: { slide: 1 }, to: 0 }
    expect(refused(swap, { op: 'deleteSlide', target: { slide: 1 } })).toBeTruthy()
    expect(refused(swap)).toBeUndefined()
  })
})

test('with nothing hidden only the mark itself is refused', () => {
  const slides = deck([open])
  expect(whyOpsAreRefused([{ op: 'findReplace', find: 'a', replace: 'b' }], slides)).toBeUndefined()
  expect(whyOpsAreRefused([{ op: 'setRedaction', target: { slide: 0 } }], slides)).toBeTruthy()
})
