import * as original from '../../apps/docs/src/main/lazy-media'
import { readFileSync } from '../runtime/node/fs'

const fileOfPictures = new Map<string, string>()
let documentStays = false

export const openLazyDocx: typeof original.openLazyDocx = async (path, webContentsId) => {
  const opened = await original.openLazyDocx(path, webContentsId)
  if (opened) fileOfPictures.set(opened.hash, path)
  return opened
}

export const pointLazyMediaAt: typeof original.pointLazyMediaAt = (
  hashes,
  path,
  webContentsId,
  unprotected,
) => {
  if (documentStays) return
  for (const hash of hashes)
    if (unprotected) fileOfPictures.delete(hash)
    else fileOfPictures.set(hash, path)
  original.pointLazyMediaAt(hashes, path, webContentsId, unprotected)
}

function keepPicturesOfFile(path: string, webContentsId: number): void {
  const hashes = [...fileOfPictures].filter(([, file]) => file === path).map(([hash]) => hash)
  if (!hashes.length) return
  original.pointLazyMediaAt(new Set(hashes), path, webContentsId, readFileSync(path) as Buffer)
  for (const hash of hashes) fileOfPictures.delete(hash)
}

export async function saveWithoutMovingThePictures<T>(
  path: string,
  webContentsId: number,
  save: () => Promise<T>,
): Promise<T> {
  keepPicturesOfFile(path, webContentsId)
  documentStays = true
  try {
    return await save()
  } finally {
    documentStays = false
  }
}
