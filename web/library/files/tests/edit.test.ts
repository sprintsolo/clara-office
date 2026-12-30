import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, test } from 'vitest'
import { encryptOoxml } from '../../../../packages/electron-utils/src/ooxml-encryption'
import type { Edit } from '../contract'
import {
  answerTo,
  bytesOf,
  changedParts,
  editingProcesses,
  edits,
  inRepo,
  installed,
  ownFolder,
  project,
  run,
  sample,
  xmlOf,
} from './library'

const deck = sample('plan.pptx')
const setText = (text: string, target: Record<string, unknown> = {}): Edit => ({
  op: 'setText',
  target: { slide: 0, el: 'e_2', ...target },
  paragraphs: [{ runs: [{ text }] }],
})

const CORE = 'docProps/core.xml'

const shapes = (xml: string) =>
  [...xml.matchAll(/<p:(sp|pic|graphicFrame)>[\s\S]*?<\/p:\1>/g)].map(([shape]) => shape)
/** The sample deck with both shapes of its first slide in the group `e_77`. */
function withGroup(): Uint8Array {
  const parts = unzipSync(deck)
  const slide = 'ppt/slides/slide1.xml'
  const [first, second] = shapes(strFromU8(parts[slide]!))
  const group =
    '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="77" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="6858000"/><a:chOff x="0" y="0"/>' +
    `<a:chExt cx="9144000" cy="6858000"/></a:xfrm></p:grpSpPr>${first}${second}</p:grpSp>`
  const xml = strFromU8(parts[slide]!)
    .replace(first!, group)
    .replace(`</p:grpSp>${second}`, '</p:grpSp>')
  return zipSync({ ...parts, [slide]: strToU8(xml) })
}
const withParts = (parts: Record<string, Uint8Array>) => zipSync({ ...unzipSync(deck), ...parts })
const ENTRY = Buffer.from('PK\x01\x02', 'latin1')
const everyFile = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const { mtimeMs, size } = statSync(join(folder, name))
      return `${name} ${size} ${mtimeMs}`
    })

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('an edited deck', () => {
  test('has the new text, and the rest is as it was', async () => {
    const after = bytesOf(await edits(deck, setText('Changed')))
    const slide = 'ppt/slides/slide1.xml'
    expect(changedParts(deck, after)).toEqual([slide])
    const [before, now] = [deck, after].map((each) => shapes(xmlOf(each, slide)))
    expect(now![0]).toContain('<a:t>Changed</a:t>')
    expect(now!.slice(1)).toEqual(before!.slice(1))
  })

  test('has every edit of the list', async () => {
    const source = sample('korean.pptx')
    const after = bytesOf(await edits(source, setText('첫째'), setText('둘째', { slide: 's_2' })))
    expect(changedParts(source, after)).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'])
    expect(xmlOf(after, 'ppt/slides/slide1.xml')).toContain('첫째')
    expect(xmlOf(after, 'ppt/slides/slide2.xml')).toContain('둘째')
  })

  test('has the new text of a shape in a group', async () => {
    const source = withGroup()
    const after = bytesOf(await edits(source, { ...setText('Changed'), group: 'e_77' }))
    expect(changedParts(source, after)).toEqual(['ppt/slides/slide1.xml'])
    const [before, now] = [source, after].map((each) =>
      shapes(xmlOf(each, 'ppt/slides/slide1.xml')),
    )
    expect(now![0]).toContain('<a:t>Changed</a:t>')
    expect(now!.slice(1)).toEqual(before!.slice(1))
  })

  test('is the same deck when the list is empty', async () => {
    expect(changedParts(deck, bytesOf(await edits(deck)))).toEqual([])
  })

  test('is made without writing to the disk', async () => {
    const places = mkdtempSync(join(ownFolder, 'places-'))
    const [home, temporary] = [join(places, 'home'), join(places, 'tmp')]
    for (const folder of [home, temporary]) mkdirSync(folder)
    const look = () => [...everyFile(project), ...everyFile(places)]
    const before = look()
    const env = { HOME: home, TMPDIR: temporary }
    bytesOf(await answerTo({ request: { source: deck, edits: [setText('Changed')] }, env }))
    expect(look()).toEqual(before)
  })
})

describe('an edit that does not work', () => {
  test('gives its number, the step, the reason and the place, and no file', async () => {
    const missing = setText('Changed', { el: 'e_999' })
    expect(await edits(deck, setText('Changed'), missing)).toEqual({
      status: 'failed',
      edit: 1,
      step: 'address',
      earlierEdit: null,
      reason: expect.stringContaining('no element "e_999"'),
      places: [{ slide: 0, el: 'e_999' }],
    })
  })

  test('says the same of a large file to append as of a small one', async () => {
    const appended = (length: number) =>
      edits(deck, { op: 'append_document', bytes: new Uint8Array(length) })
    const small = await appended(50)
    expect(small).toMatchObject({ status: 'unsupported', edit: 0 })
    expect(await appended(50 * 2 ** 20)).toEqual(small)
  })

  test.each([
    ['a slide', setText('x', { slide: 9 }), { slide: 9, el: 'e_2' }],
    ['a slide by its identifier', setText('x', { slide: 's_9' }), { slide: 's_9', el: 'e_2' }],
    ['a group', { ...setText('x'), group: 'e_77' }, { slide: 0, el: 'e_2', group: 'e_77' }],
  ])('says that %s is not there', async (_, edit, place) => {
    expect(await edits(deck, edit)).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'address',
      places: [place],
    })
  })

  test('says that a shape is not in the group', async () => {
    const edit = { ...setText('x', { el: 'e_99' }), group: 'e_77' }
    const place = { slide: 0, el: 'e_99', group: 'e_77' }
    expect(await edits(withGroup(), edit)).toMatchObject({ step: 'address', places: [place] })
  })

  test('says that the shape was left out', async () => {
    const edit = setText('x', { el: undefined })
    expect(await edits(deck, edit)).toMatchObject({
      step: 'address',
      reason: expect.stringContaining('"target.el"'),
      places: [{ slide: 0 }],
    })
  })

  test('is told apart from a place that is not there', async () => {
    const { paragraphs: _, ...withoutText } = setText('x')
    expect(await edits(deck, withoutText)).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'apply',
      reason: expect.stringContaining('"paragraphs"'),
    })
  })
})

describe('what is not supported', () => {
  const endless = strToU8('<Relationship Type="/officeDocument" '.repeat(5_000))
  test.each([
    ['another edit', { op: 'pasteSlide' }, 'pasteSlide'],
    ['a name that every object has', { op: 'constructor' }, 'constructor'],
    [
      'a master',
      setText('x', { slide: undefined, part: 'ppt/slideMasters/slideMaster1.xml' }),
      'Masters',
    ],
  ])('%s is named by its number', async (_, edit, reason) => {
    expect(await edits(deck, setText('Changed'), edit)).toEqual({
      status: 'unsupported',
      edit: 1,
      reason: expect.stringContaining(reason),
    })
  })

  test.each([
    ['a deck with a password', () => encryptOoxml(Buffer.from(deck), 'secret'), 'password'],
    ['.doc', () => inRepo('packages/file-parse/tests/fixtures/legacy-sample.doc'), 'older'],
    ['.xls', () => inRepo('apps/sheets/tests/fixtures/password-to-open.xls'), 'older'],
    ['.ppt', () => inRepo('packages/file-parse/tests/fixtures/legacy-sample.ppt'), 'older'],
    ['text', () => Buffer.from('not an Office file'), 'not recognised'],
    ['another archive', () => zipSync({ 'a.txt': strToU8('a') }), 'not recognised'],
    ['an empty file', () => Buffer.alloc(0), 'not recognised'],
    ['a list of parts without an end', () => zipSync({ '_rels/.rels': endless }), 'not recognised'],
  ])('%s is the reason itself', async (_, source, reason) => {
    expect(await edits(source(), setText('x'))).toEqual({
      status: 'unsupported',
      edit: null,
      reason: expect.stringContaining(reason),
    })
  })
})

test('a deck is recognised by its main part, whatever else it holds', async () => {
  const source = withParts({
    'xl/workbook.xml': strToU8('<w/>'),
    'word/document.xml': strToU8('<d/>'),
  })
  expect(changedParts(source, bytesOf(await edits(source, setText('x'))))).toHaveLength(1)
})

test('a deck with an encrypted part is not supported', async () => {
  const source = Buffer.from(deck)
  const flags = source.lastIndexOf(ENTRY) + 8
  source.writeUInt16LE(source.readUInt16LE(flags) | 1, flags)
  expect(await edits(source, setText('x'))).toEqual({
    status: 'unsupported',
    edit: null,
    reason: expect.stringContaining('encrypted'),
  })
})

test('a deck with a damaged part is not too large', async () => {
  const name = 'ppt/media/speed limit 50.bin'
  const source = Buffer.from(withParts({ [name]: Buffer.alloc(5000, 'text') }))
  source.fill(0xff, source.indexOf(name) + name.length, source.indexOf(name) + name.length + 8)
  expect(await edits(source, setText('x'))).toMatchObject({ status: 'failed', step: 'open' })
})

test('a deck that can not be read is a failure of its own step', async () => {
  const broken = withParts({ 'ppt/presentation.xml': strToU8('<broken') })
  expect(await edits(broken, setText('x'))).toMatchObject({
    status: 'failed',
    edit: null,
    step: 'open',
  })
})

function withPartThatSaysItIsTooLarge(source: Uint8Array): Buffer {
  const file = Buffer.from(zipSync(unzipSync(source), { level: 0 }))
  file.writeUInt32LE(600 * 1024 * 1024, file.lastIndexOf(ENTRY) + 24)
  return file
}

describe('a deck that GenOffice does not open for its size is too large', () => {
  test('with too many parts', async () => {
    const parts = Array.from({ length: 10_001 }, (_, index) => [`${index}.bin`, new Uint8Array()])
    const source = withParts(Object.fromEntries(parts))
    expect(await edits(source, setText('x'))).toMatchObject({ status: 'tooLarge', limit: 'size' })
  })

  test('with a part that says it is too large', async () => {
    const source = withPartThatSaysItIsTooLarge(deck)
    expect(await edits(source, setText('x'))).toMatchObject({ status: 'tooLarge', limit: 'size' })
  })
})

describe('inside a process that is locked down already', () => {
  const flags = ['--permission', `--allow-fs-read=${join(installed, '*')}`]
  const list: [string, Edit[]][] = [
    ['an edited deck', [setText('Changed')]],
    ['a failed edit', [setText('Changed', { el: 'e_999' })]],
    ['an unsupported edit', [{ op: 'pasteSlide' }]],
  ]
  test.each(list)('the answer is the same for %s', async (_, edits) => {
    const request = { source: deck, edits }
    const entry = 'clara-office-files/in-process'
    const [apart, here] = [await answerTo({ request }), await answerTo({ request, entry, flags })]
    if (apart.status !== 'done') return expect(here).toEqual(apart)
    const slide = 'ppt/slides/slide1.xml'
    expect(changedParts(bytesOf(apart), bytesOf(here)).filter((name) => name !== slide)).toEqual([])
    expect(shapes(xmlOf(bytesOf(here), slide))[0]).toContain('<a:t>Changed</a:t>')
  })

  test('a Word file is edited as in a process of its own', async () => {
    const source = sample('report.docx')
    const style = { op: 'setFont', target: { blockIndexes: [3] }, bold: true }
    const request = { source, edits: [style] }
    const entry = 'clara-office-files/in-process'
    const [apart, here] = [await answerTo({ request }), await answerTo({ request, entry, flags })]
    const main = 'word/document.xml'
    expect(changedParts(bytesOf(apart), bytesOf(here)).filter((name) => name !== CORE)).toEqual([])
    expect(changedParts(source, bytesOf(here)).filter((name) => name !== CORE)).toEqual([main])
    expect(xmlOf(bytesOf(here), main)).toMatch(/<w:b\/>(?:(?!<w:t).)*<w:t[^>]*>상반기에는/)
  })

  test('a file in the bytes of the one before it is looked at as well', async () => {
    const workbook = zipSync(unzipSync(sample('sales.xlsx')), { level: 0 })
    const files = [workbook, withPartThatSaysItIsTooLarge(workbook)]
    const call = `(async () => {
      const same = Buffer.alloc(request.source.length)
      const answers = []
      for (const file of request.edits) {
        same.set(file)
        answers.push(await library.read({ source: same }))
      }
      return answers
    })()`
    const request = { source: workbook, edits: files as unknown as Edit[] }
    const { answer } = await run({ request, entry: 'clara-office-files/in-process', call })
    expect(answer).toMatchObject([{ status: 'done' }, { status: 'tooLarge', limit: 'size' }])
  })

  test('a Word file brings the names of a browser window, and a deck brings none', async () => {
    const call = `(async () => {
      const names = () => Object.getOwnPropertyDescriptors(globalThis)
      const newSince = (before, after) => Object.keys(after).filter((name) =>
        !(name in before) || !Object.is(before[name].value, after[name].value) || before[name].get !== after[name].get)
      const first = names()
      await library.edit(request)
      const afterDeck = names()
      await library.edit({ source: request.edits.document, edits: [] })
      const added = newSince(afterDeck, names())
      return { deck: newSince(first, afterDeck), hadBefore: added.filter((name) => name in afterDeck), added }
    })()`
    const edits = Object.assign([], { document: sample('report.docx') })
    const entry = 'clara-office-files/in-process'
    expect((await run({ request: { source: deck, edits }, entry, call })).answer).toEqual({
      deck: [],
      hadBefore: ['navigator'],
      added: expect.arrayContaining(['window', 'document', 'DOMParser', 'matchMedia']),
    })
  })

  test('no second process can start', async () => {
    const { error } = await run({ request: { source: deck, edits: [] }, flags })
    expect(error).toContain('--allow-child-process')
  })
})

test('an earlier version of Node.js is refused', async () => {
  for (const entry of ['clara-office-files', 'clara-office-files/in-process']) {
    const { answer, stderr } = await run({
      request: { source: deck, edits: [] },
      entry,
      runtime: process.execPath,
    })
    expect(answer).toBeUndefined()
    expect(stderr).toContain(`needs Node.js 26 or later, and this is ${process.version}`)
  }
})

const read = (name: string) => readFileSync(join(installed, name), 'utf8')

test('the package unpacks and packs with the zlib of Node.js', () => {
  const program = read('in-process.cjs')
  expect(program).toContain('node_modules/jszip/lib/')
  expect(program).not.toMatch(/node_modules\/jszip\/lib\/(?:flate|crc32)\.js/)
})

test('the package names its origin and brings the licences', () => {
  expect(read('README.md')).toContain('https://github.com/genspark-ai/genoffice')
  expect(read('NOTICE')).toContain('GenOffice')
  expect(read('LICENSE')).toContain('Apache License')
  const notices = read('THIRD-PARTY-NOTICES.txt')
  for (const name of [
    'jszip',
    'fast-xml-parser',
    'fflate',
    'cfb',
    'libeot',
    'jsdom',
    'prosemirror-model',
  ])
    expect(notices).toMatch(new RegExp(`^${name}\\b`, 'm'))
})
