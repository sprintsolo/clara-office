import { beforeAll, expect, test, vi } from 'vitest'
import { makeDirs } from '../runtime/fs-tree'
import { existsSync, placeFile } from '../runtime/node/fs'

const folder = '/tmp/genoffice-sheets-sessions/1-3f1c2b54-6a0e-4b0f-9f51-0c8a3f0f7d11'
const snapshotPath = `${folder}/b7e6f6a2-52d1-4c39-8a55-6f0f5b1f2f10.xlsx`
let electron: typeof import('../runtime/electron-main')
let endSession: () => Promise<void>

beforeAll(async () => {
  vi.stubGlobal('self', { postMessage() {} })
  electron = await import('../runtime/electron-main')
  const { cleanupSessionResources } = await import('../runtime/stub/sheets-temp-files')
  endSession = () =>
    cleanupSessionResources({ tempRoot: '/tmp', snapshotPath, closeSidecar: async () => {} })
  makeDirs(folder)
})

test('the snapshot of a workbook is deleted when its session ends', async () => {
  placeFile(snapshotPath, 'workbook')
  await endSession()
  await vi.waitFor(() => expect(existsSync(snapshotPath)).toBe(false))
})

test.each(['ends', 'fails'])('a save that is still running keeps it until it %s', async (how) => {
  placeFile(snapshotPath, 'workbook')
  let answer!: (name: Promise<void>) => void
  const name = new Promise<void>((resolve) => (answer = resolve))
  const { ipcMain, invoke, WebContents } = electron
  const view = new WebContents()
  ipcMain.handle('save as', () => name)
  ipcMain.handle('save', endSession)
  const saveAs = invoke(view, 'save as', []).catch(() => 'failed')
  await invoke(view, 'save', [])
  await new Promise(setImmediate)
  expect(existsSync(snapshotPath)).toBe(true)
  answer(how === 'ends' ? Promise.resolve() : Promise.reject(new Error('cancelled')))
  await saveAs
  await vi.waitFor(() => expect(existsSync(snapshotPath)).toBe(false))
})
