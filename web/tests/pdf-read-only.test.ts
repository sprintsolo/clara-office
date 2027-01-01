import { beforeEach, expect, test, vi } from 'vitest'
import { LETTERS_OF_PAGES } from '../runtime/pdf-channels'

vi.stubGlobal('self', { postMessage() {} })
const state = vi.hoisted(() => ({ isViewing: false, isClosed: false, isDirty: false }))
vi.mock('../runtime/host', () => ({ isViewing: () => state.isViewing }))
vi.mock('../apps/pdf-password', () => ({ isClosedToChanges: () => state.isClosed }))
vi.mock('../apps/pdf-document', () => ({ shownPdf: () => ({ view: { id: 1 } }) }))
vi.mock('../../apps/pdf/src/main/pdf-main', () => ({ pdfIsDirty: () => state.isDirty }))
vi.mock('../apps/pdf-save', () => ({ SAVE_COPY_AS_IT_IS: 'pdf:save-as' }))

const { invoke, ipcMain, WebContents } = await import('../runtime/electron-main')
const { noteEditsBeforeReadOnly, refuseChangesWhileReadOnly } =
  await import('../apps/pdf-read-only')

const view = new WebContents()
const REASON = expect.stringContaining('viewing only')
const REFUSED = { ok: false, error: REASON, reason: REASON }
for (const channel of ['pdf:save', 'pdf:read-file', LETTERS_OF_PAGES, 'pdf:of-the-next-version'])
  ipcMain.handle(channel, () => 'done')
refuseChangesWhileReadOnly()

function change(part: Partial<typeof state>) {
  Object.assign(state, part)
  noteEditsBeforeReadOnly()
}
const setViewing = (isViewing: boolean) => change({ isViewing })
beforeEach(() => change({ isViewing: false, isClosed: false, isDirty: false }))

test('while a PDF is viewed, a request that nobody named is refused', async () => {
  expect(await invoke(view, 'pdf:of-the-next-version', [])).toBe('done')
  setViewing(true)
  expect(await invoke(view, 'pdf:of-the-next-version', [])).toEqual(REFUSED)
  expect(await invoke(view, 'pdf:read-file', [])).toBe('done')
  expect(await invoke(view, LETTERS_OF_PAGES, [])).toBe('done')
})

test('a save passes only until the edits from before viewing are saved', async () => {
  setViewing(true)
  state.isDirty = true
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)

  setViewing(false)
  setViewing(true)
  expect(await invoke(view, 'pdf:save', [])).toBe('done')
  expect(await invoke(view, 'pdf:save', [])).toBe('done')
  state.isDirty = false
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)
  state.isDirty = true
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)
})

test('an edit of a person who may not change a PDF is not saved when it is viewed later', async () => {
  change({ isClosed: true })
  state.isDirty = true
  setViewing(true)
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)
})

test('an edit from before a save that closed the PDF to changes is saved', async () => {
  state.isDirty = true
  change({ isClosed: true })
  expect(await invoke(view, 'pdf:save', [])).toBe('done')
})
