import { beforeEach, describe, expect, test, vi } from 'vitest'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'

const { posted } = vi.hoisted(() => {
  const posted: { channel: string; args: unknown[] }[] = []
  const postMessage = (message: { channel: string; args: unknown[] }) => posted.push(message)
  Object.assign(globalThis, { self: globalThis, postMessage })
  return { posted }
})
vi.mock('../runtime/pdf-wasm', () => ({ fetchWasm: async () => {} }))
const { invoke, ipcMain, WebContents } = await import('../runtime/electron-main')
const { extracted, notePartLeftOut, noteXfaFormThatSavingDrops } = await import('../apps/pdf-pages')
const { redacted } = await import('../apps/pdf-redaction')
const { tellWhatPageEditsLeaveOut } = await import('../apps/pdf-tell-left-out')
const { pdfOf, text, withXfa } = await import('../library/files/tests/pdfs')
const { NAME } = await import('./redacted-pdfs')

type Answer = { ok: boolean; canceled?: true }
type Call = { make(): Promise<unknown>; stored: Promise<Answer> }
for (const channel of Object.values(PDF_CHANNELS))
  ipcMain.handle(channel, async (_event: unknown, call: unknown) => {
    const { make, stored } = call as Call
    await make()
    return stored
  })
tellWhatPageEditsLeaveOut()
const view = new WebContents(null as never)

function start(channel: string, make: Call['make']) {
  const { promise: stored, resolve } = Promise.withResolvers<Answer>()
  const made = Promise.withResolvers<void>()
  const call: Call = { make: () => make().finally(made.resolve), stored }
  const answered = invoke(view, channel, [call])
  const end = async (answer: Answer) => {
    resolve(answer)
    await answered
    return posted.splice(0).map(({ channel, args }) => [channel, args[0]])
  }
  return made.promise.then(() => ({ end }))
}
const nothing = async () => {}
const composedWithout = async (...lost: Parameters<typeof notePartLeftOut>) =>
  notePartLeftOut(...lost)
const losesXfa = () => noteXfaFormThatSavingDrops(withXfa())
const losesXfaInPages = () => extracted(withXfa(), [0])
const OK = { ok: true }
const REFUSED = { ok: false }

beforeEach(() => void posted.splice(0))

describe('what is lost is told for the edit that lost it', () => {
  test('when another edit ends before it is stored', async () => {
    const extraction = await start(PDF_CHANNELS.extractPages, losesXfaInPages)
    for (const answer of [OK, REFUSED]) {
      const save = await start(PDF_CHANNELS.save, nothing)
      expect(await save.end(answer)).toEqual([])
    }
    expect(await extraction.end(OK)).toEqual([['pdf:parts-left-out', ['xfa']]])
  })

  test('and not at all when it fails', async () => {
    const extraction = await start(PDF_CHANNELS.extractPages, losesXfaInPages)
    const save = await start(PDF_CHANNELS.save, nothing)
    expect(await extraction.end(REFUSED)).toEqual([])
    expect(await save.end(OK)).toEqual([])
  })

  test.each([REFUSED, { ok: true, canceled: true as const }])(
    'when another edit of its kind ends with %o before',
    async (answer) => {
      const first = await start(PDF_CHANNELS.save, losesXfa)
      const second = await start(PDF_CHANNELS.save, nothing)
      expect(await second.end(answer)).toEqual([])
      expect(await first.end(OK)).toEqual([['pdf:parts-left-out', ['xfa']]])
    },
  )
})

test('Undo in another document brings back what its own edit lost', async () => {
  const [first, second] = [new WebContents(null as never), new WebContents(null as never)]
  const lose = (of: typeof first) =>
    invoke(of, PDF_CHANNELS.insertPdf, [
      { make: () => composedWithout('insertPdf', 'xfa'), stored: Promise.resolve(OK) },
    ])
  const keep = (of: typeof first, snapshot: string) =>
    invoke(of, PDF_CHANNELS.snapshotFile, [
      { make: nothing, stored: Promise.resolve({ ok: true, snapshot }) },
    ])
  await lose(first)
  await keep(second, 'before')
  await lose(second)
  posted.splice(0)
  await invoke(second, PDF_CHANNELS.restoreFile, [
    { make: nothing, stored: Promise.resolve(OK), snapshot: 'before' },
  ])
  expect(posted.map(({ args }) => args)).toEqual([[[], ['xfa']]])
})

test('the pages that still show what was redacted are told although another edit fails meanwhile', async () => {
  const page = { drawing: text(NAME, 100, 200) }
  const redaction = await start(PDF_CHANNELS.save, () =>
    redacted(pdfOf([page, page]), [{ pageIndex: 0, rect: [98, 196, 202, 212] }]),
  )
  const extraction = await start(PDF_CHANNELS.extractPages, nothing)
  expect(await extraction.end(REFUSED)).toEqual([])
  expect(await redaction.end(OK)).toEqual([
    ['pdf:redaction-report', expect.objectContaining({ seen: [1] })],
  ])
})
