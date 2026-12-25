/** Hands every saved file to the browser as a download. */
import type { SavedFile } from './electron-renderer'

function download({ name, bytes }: SavedFile): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

let held: Map<string, SavedFile> | null = null

export function handOver(file: SavedFile): void {
  if (held) held.set(file.name, file)
  else download(file)
}

/** Keeps the last version of each file until the returned function is called. */
export function holdSavedFiles(): () => void {
  const files = new Map<string, SavedFile>()
  held = files
  return () => {
    if (held !== files) return
    held = null
    for (const file of files.values()) download(file)
  }
}
