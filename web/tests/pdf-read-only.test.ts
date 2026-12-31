import { beforeEach, expect, test, vi } from 'vitest'

vi.stubGlobal('self', { postMessage() {} })
const state = vi.hoisted(() => ({ isViewing: false }))
vi.mock('../runtime/host', () => ({ isViewing: () => state.isViewing }))
vi.mock('../apps/pdf-save', () => ({ SAVE_COPY_AS_IT_IS: 'pdf:save-as' }))

const { invoke, ipcMain, WebContents } = await import('../runtime/electron-main')
const { letEarlierEditsBeSaved, refuseChangesWhileReadOnly } = await import('../apps/pdf-read-only')

const view = new WebContents()
const REFUSED = { ok: false, error: expect.stringContaining('viewing only') }
for (const channel of ['pdf:save', 'pdf:read-file', 'pdf:of-the-next-version'])
  ipcMain.handle(channel, () => 'done')
refuseChangesWhileReadOnly()

const setPending = (arePending: boolean) =>
  ipcMain.emit('pdf:are-edits-pending', undefined, arePending)
async function setViewing(viewing: boolean) {
  state.isViewing = viewing
  await letEarlierEditsBeSaved(view.id, viewing)
}
beforeEach(() => {
  setPending(false)
  return setViewing(false)
})

test('while a PDF is viewed, a request that nobody named is refused', async () => {
  expect(await invoke(view, 'pdf:of-the-next-version', [])).toBe('done')
  await setViewing(true)
  expect(await invoke(view, 'pdf:of-the-next-version', [])).toEqual(REFUSED)
  expect(await invoke(view, 'pdf:read-file', [])).toBe('done')
})

test('a save passes only until the edits from before viewing are saved', async () => {
  await setViewing(true)
  setPending(true)
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)

  await setViewing(false)
  await setViewing(true)
  expect(await invoke(view, 'pdf:save', [])).toBe('done')
  expect(await invoke(view, 'pdf:save', [])).toBe('done')
  setPending(false)
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)
  setPending(true)
  expect(await invoke(view, 'pdf:save', [])).toEqual(REFUSED)
})
