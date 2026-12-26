import { expect, test } from 'vitest'
import { makeDirs } from '../runtime/fs-tree'
import { existsSync, placeFile } from '../runtime/node/fs'
import { cleanupSessionResources } from '../runtime/stub/sheets-temp-files'

test('the snapshot of a workbook is gone when its session closes, and not before', async () => {
  const folder = '/tmp/genoffice-sheets-sessions/1-3f1c2b54-6a0e-4b0f-9f51-0c8a3f0f7d11'
  const snapshotPath = `${folder}/b7e6f6a2-52d1-4c39-8a55-6f0f5b1f2f10.xlsx`
  makeDirs(folder)
  placeFile(snapshotPath, 'workbook')
  let thereWhileClosing: boolean | undefined
  await cleanupSessionResources({
    tempRoot: '/tmp',
    snapshotPath,
    closeSidecar: async () => void (thereWhileClosing = existsSync(snapshotPath)),
  })
  expect(thereWhileClosing).toBe(true)
  expect(existsSync(snapshotPath)).toBe(false)
})
