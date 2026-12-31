import type * as original from '@genoffice/electron-utils/atomic-write'
import { isLeftOut } from '../left-out-writes'
import { copyFile, rename, rm, writeFile } from '../node/fs-promises'

export * from '@genoffice/electron-utils/atomic-write'

/**
 * GenOffice writes straight over the target when the rename fails, which helps against a lock on Windows. Here a rename
 * fails only when the embedding application refused the file, and that has to be the end of the save.
 */
async function writeThenRename(
  path: string,
  write: (beside: string) => Promise<unknown>,
): Promise<void> {
  const beside = `${path}.${crypto.randomUUID()}.tmp`
  try {
    await write(beside)
    await rename(beside, path)
  } catch (error) {
    await rm(beside, { force: true })
    throw error
  }
}

export const atomicWriteVia: typeof original.atomicWriteVia = async (path, write) => {
  if (!isLeftOut(path)) await writeThenRename(path, write)
}

export const atomicWriteFile: typeof original.atomicWriteFile = (path, data) =>
  writeThenRename(path, (beside) => writeFile(beside, data))

export const atomicCopyFile: typeof original.atomicCopyFile = (source, path) =>
  writeThenRename(path, (beside) => copyFile(source, beside))
