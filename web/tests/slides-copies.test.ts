import { expect, test } from 'vitest'
import { pack, unpack, type Copied } from '../apps/slides-copies'

const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const picture = {
  xml: '<p:pic><a:blip r:embed="rId2"/></p:pic>',
  rels: [
    { rid: 'rId2', type: `${RELATIONSHIPS}/image`, target: 'ppt/media/image1.png' },
    {
      rid: 'rId3',
      type: `${RELATIONSHIPS}/hyperlink`,
      target: 'https://example.com/?a="1"&b=<2>',
      external: true,
    },
  ],
  parts: { 'ppt/media/image1.png': 'aGVsbG8=' },
  contentTypes: { png: 'image/png' },
}
const slide = {
  slideXml: '<?xml version="1.0"?><p:sld/>',
  rels: [
    {
      id: 'rId1',
      type: `${RELATIONSHIPS}/slideLayout`,
      target: 'ppt/slideLayouts/slideLayout1.xml',
      layout: true,
    },
  ],
  parts: {},
  contentTypes: {},
  layoutName: '제목 <슬라이드>',
  slideSize: { cx: 9144000, cy: 5143500 },
  chain: {
    layoutPath: 'ppt/slideLayouts/slideLayout1.xml',
    masterPath: 'ppt/slideMasters/slideMaster1.xml',
    parts: { 'ppt/slideMasters/slideMaster1.xml': 'QUJD'.repeat(1000) },
    contentTypes: {
      'ppt/slideMasters/slideMaster1.xml':
        'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
    },
  },
}
const objects: Copied = { kind: 'elements', items: [picture, picture] }
const slides: Copied = { kind: 'slides', bundles: [slide, slide, slide], pngs: ['aGVsbG8='] }

test('objects and slides arrive as they were copied', () => {
  expect(unpack(pack(objects)!)).toEqual(objects)
  expect(unpack(pack(slides)!)).toEqual(slides)
})

test('slides of one deck carry their master once', () => {
  expect(pack(slides)!.length).toBeLessThan(2 * 4000)
})

test('the place of an object in its group stays behind', () => {
  const member = { xml: '<p:sp/>', parent: '7', slidePath: 'ppt/slides/slide1.xml' }
  const copied = unpack(pack({ kind: 'elements', items: [{ ...picture, member }] })!)
  expect(copied).toEqual({ kind: 'elements', items: [picture] })
})

const altered = (alter: (item: Record<string, unknown>, all: Record<string, unknown>) => void) => {
  const all = JSON.parse(pack({ kind: 'elements', items: [picture] })!)
  alter(all.items[0], all)
  return JSON.stringify(all)
}
const rel = (change: object) => (item: Record<string, unknown>) =>
  void (item.rels = [{ ...picture.rels[0], ...change }])

test.each([
  ['an unknown kind', altered((_, all) => (all.kind = 'files'))],
  ['XML that is not a string', altered((item) => (item.xml = { toString: 'x' }))],
  ['a relationship that ends its own element', altered(rel({ type: 'x"/><Relationship Id="' }))],
  ['an id that ends its own attribute', altered(rel({ rid: 'rId1" Target="x' }))],
  ['a path that leaves the file', altered(rel({ target: 'ppt/../../../etc/passwd' }))],
  ['an absolute path', altered(rel({ target: '/etc/passwd' }))],
  ['a part that did not come along', altered((item) => (item.parts = ['ppt/media/other.png']))],
  ['a part of the prototype', altered((item) => (item.parts = ['constructor']))],
  ['bytes that are not base64', altered((_, all) => (all.parts = { 'ppt/a.png': '<x>' }))],
  ['a content type with markup', altered((item) => (item.contentTypes = { png: 'a"/><b c="' }))],
  ['nothing', 'null'],
])('a copy with %s is refused', (_, packed) => {
  expect(() => unpack(packed)).toThrow('no copy that this editor made')
})
