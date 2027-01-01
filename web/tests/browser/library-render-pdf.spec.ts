import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { PNG } from 'pngjs'
import {
  blackPictureOf,
  freeTextOf,
  inFontWithoutFile,
  pdfOf,
  text,
} from '../../library/files/tests/pdfs'
import type { RenderAnswer } from '../../library/render/contract'
import { nothing, sample, test } from './render-package'

test.afterEach(({ library }) => expect(library.left()).toEqual(nothing))

const NO_CHROMIUM = { chromium: undefined }
const all = { pictures: 'all' } as const

const pictureIn = (file: Uint8Array) => PNG.sync.read(Buffer.from(file))
function inkIn(file: Uint8Array, [left, bottom, right, top]: readonly number[]) {
  const { width, height, data } = pictureIn(file)
  const pixels = (points: number) => Math.round((points * 192) / 72)
  let [ink, count] = [0, 0]
  for (let y = height - pixels(top!); y < height - pixels(bottom!); y++)
    for (let x = pixels(left!); x < pixels(right!); x++) {
      count++
      if (data[4 * (y * width + x) + 1]! < 128) ink++
    }
  return ink / count
}

test('every page of a PDF becomes a picture, and no Chromium is needed', async ({ library }) => {
  const { format, files, leftOut } = await library.rendered(
    { source: sample('contract.pdf'), as: all },
    NO_CHROMIUM,
  )
  expect(format).toBe('pdf')
  expect(files.map(({ page, shows }) => ({ page, shows }))).toEqual(
    [0, 1, 2, 3].map((page) => ({ page, shows: [{ page }] })),
  )
  const sizes = files
    .map(({ bytes }) => pictureIn(bytes))
    .map(({ width, height }) => [width, height])
  expect(sizes).toEqual([
    [1587, 2245],
    [1587, 2245],
    [1587, 2245],
    [1013, 1280],
  ])
  expect(leftOut).toEqual([])
})

test('only the pages that are asked for are drawn', async ({ library }) => {
  const pictures = [{ page: 3 }, { page: 1, rect: [0, 0, 9, 9] as const }, { page: 3 }]
  const { files } = await library.rendered(
    { source: sample('contract.pdf'), as: { pictures } },
    NO_CHROMIUM,
  )
  expect(files.map(({ page }) => page)).toEqual([1, 3])
})

test('a page that is not in the PDF, and a place of another kind, is named', async ({
  library,
}) => {
  const wrong = [{ page: 4 }, { page: -1 }, { page: 0.5 }, { slide: 0 }, { field: 'name' }]
  const as = { pictures: [{ page: 0 }, ...wrong] }
  expect(await library.answer({ source: sample('contract.pdf'), as }, NO_CHROMIUM)).toEqual({
    status: 'failed',
    edit: null,
    step: 'address',
    earlierEdit: null,
    reason: 'The PDF does not have every page that was asked for.',
    places: wrong,
  })
})

test('comments and the values of a form are drawn', async ({ library }) => {
  const draw = async (name: string) => {
    const { files } = await library.rendered({ source: sample(name), as: all }, NO_CHROMIUM)
    return files[0]!.bytes
  }
  const contract = await draw('contract.pdf')
  expect(inkIn(contract, [500, 760, 520, 780])).toBeGreaterThan(0.05)
  const form = await draw('form.pdf')
  const [korean, latin] = [
    [100, 290, 136, 315],
    [138, 290, 170, 315],
  ] as const
  const [chosen, notChosen] = [
    [160, 215, 180, 235],
    [100, 215, 120, 235],
  ] as const
  for (const place of [korean, latin, chosen]) expect(inkIn(form, place)).toBeGreaterThan(0.02)
  expect(inkIn(form, [100, 173, 140, 192])).toBeGreaterThan(0.02)
  expect(inkIn(form, notChosen)).toBeLessThan(inkIn(form, chosen))
})

test('Korean text in a font that the file does not have is drawn', async ({ library }) => {
  const named = (words: string, font: string, order: string, encoding: string) =>
    library.rendered(
      { source: inFontWithoutFile(words, font, order, encoding), as: all },
      NO_CHROMIUM,
    )
  const korean = await named('계약서', 'HYGoThic-Medium', 'Korea1', 'UniKS-UCS2-H')
  for (const start of [20, 60, 100])
    expect(inkIn(korean.files[0]!.bytes, [start, 90, start + 40, 140])).toBeGreaterThan(0.05)
  expect(korean.leftOut).toEqual([])
  expect(korean.substitutedFonts).toEqual([{ wanted: 'HYGoThic-Medium', used: 'Clara Sans KR' }])

  const missing = [{ place: { page: 0 }, what: 'text in a font that the file does not have' }]
  for (const [words, leftOut] of [
    ['똠뷁', []],
    ['契約', []],
    ['龘', missing],
  ] as const)
    expect(
      (await named(words, 'HYGoThic-Medium', 'Korea1', 'UniKS-UCS2-H')).leftOut,
      words,
    ).toEqual(leftOut)
  const cp949 = await named('굴림', '#B1#BC#B8#B2', 'Korea1', 'UniKS-UCS2-H')
  expect(cp949.substitutedFonts).toEqual([{ wanted: '굴림', used: 'Clara Sans KR' }])
  const japanese = await named('日本', 'HeiseiMin-W3', 'Japan1', 'UniJIS-UCS2-H')
  expect(japanese.leftOut).toEqual(missing)
  const comment = (words: string, more?: Parameters<typeof freeTextOf>[1]) =>
    library.rendered({ source: freeTextOf(words, more), as: all }, NO_CHROMIUM)
  expect((await comment('Checked')).leftOut).toEqual([])
  expect((await comment('Checked 확인')).leftOut).toEqual(missing)
  const hidden = { flags: 2 }
  expect((await comment('Checked 확인', hidden)).leftOut).toEqual([])
  const drawnAsLines = { look: '10 10 m 50 30 l S' }
  expect((await comment('Checked 확인', drawnAsLines)).leftOut).toEqual([])
})

test('a PDF with a password is drawn with it, and without it is locked', async ({ library }) => {
  const draw = (password?: string) =>
    library.answer({ source: sample('form-locked.pdf'), password, as: all }, NO_CHROMIUM)
  const open = await library.rendered({ source: sample('form.pdf'), as: all }, NO_CHROMIUM)
  for (const password of ['open', 'owner']) expect(await draw(password)).toEqual(open)
  expect(await draw()).toMatchObject({ status: 'locked', password: 'missing' })
  const wrong = await draw('Aé 한글-7#pass')
  expect(wrong).toMatchObject({ status: 'locked', password: 'wrong' })
  expect(JSON.stringify(wrong)).not.toContain('Aé')
})

test('a PDF that can not be drawn says why', async ({ library }) => {
  const answers: [string, Uint8Array, Partial<RenderAnswer>][] = [
    ['a certificate', sample('form-certificate.pdf'), { status: 'unsupported' }],
    ['damage', sample('contract.pdf').subarray(0, 4_000), { status: 'failed', step: 'open' }],
    ['a page of 5 m', pdfOf([{ size: [14_400, 14_400] }]), { status: 'tooLarge', limit: 'size' }],
    [
      'a page of 568 km',
      pdfOf([{ size: [2 ** 30 * 1.5, 1] }]),
      { status: 'tooLarge', limit: 'size' },
    ],
  ]
  for (const [name, source, answer] of answers)
    expect(await library.answer({ source, as: all }, NO_CHROMIUM), name).toMatchObject(answer)
})

test('a PDF is not made of a PDF', async ({ library }) => {
  const answer = await library.answer({ source: sample('form.pdf'), as: 'pdf' }, NO_CHROMIUM)
  expect(answer).toEqual({
    status: 'unsupported',
    edit: null,
    reason: 'The file is a PDF already. Ask for pictures of its pages.',
  })
})

test('a picture that PDFium has no memory for is not left out in silence', async ({ library }) => {
  const source = blackPictureOf(10_000, 10_000, [8_000, 8_000])
  const answer = await library.answer({ source, as: all }, NO_CHROMIUM)
  expect(answer).toMatchObject({ status: 'tooLarge', limit: 'size' })
})

test('a PDF has the limits on time and memory', async ({ library }) => {
  const lines = '0 0 m 399 299 l S\n'.repeat(3_000_000)
  const source = pdfOf([{ drawing: text('Plan', 20, 20) + lines }])
  for (const [limits, limit] of [
    [{ timeMs: 500 }, 'time'],
    [{ memoryMb: 200 }, 'memory'],
  ] as const)
    expect(await library.answer({ source, as: all }, { ...NO_CHROMIUM, ...limits })).toMatchObject({
      status: 'tooLarge',
      limit,
    })
})

test('a file of another kind still needs a Chromium', async ({ library }) => {
  const request = { source: sample('plan.pptx'), as: 'pdf' } as const
  const { error } = await library.start(request, NO_CHROMIUM).outcome
  expect(error).toContain('TypeError: "chromium" must be the path of an installed Chromium')
})

const PROBE = `
const attempts = {
  write: (file) => require('node:fs').writeFileSync(file, 'x'),
  readElsewhere: () => require('node:fs').readFileSync('/etc/hosts'),
  program: () => require('node:child_process').execFileSync('/usr/bin/true'),
  fetch: () => fetch('http://127.0.0.1:9000'),
}
process.once('message', async () => {
  const answer = {}
  for (const [name, attempt] of Object.entries(attempts))
    answer[name] = await (async () => attempt(__dirname + '/written'))().then(
      () => 'worked',
      (error) => error.code ?? error.cause?.code,
    )
  process.send(answer)
})
`

test('the process that draws a PDF can not write, read elsewhere, start programs or use the network', async ({
  library,
}) => {
  const program = join(library.installed, 'pdf-child.cjs')
  const kept = `${program}.kept`
  renameSync(program, kept)
  try {
    writeFileSync(program, PROBE)
    const answer = await library.answer({ source: sample('form.pdf'), as: all }, NO_CHROMIUM)
    const refused = 'ERR_ACCESS_DENIED'
    expect(answer).toEqual({
      write: refused,
      readElsewhere: refused,
      program: refused,
      fetch: refused,
    })
    expect(existsSync(join(library.installed, 'written'))).toBe(false)
  } finally {
    renameSync(kept, program)
  }
  expect(readFileSync(program, 'utf8')).not.toBe(PROBE)
})
