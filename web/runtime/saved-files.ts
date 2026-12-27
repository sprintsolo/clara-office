import type { SavedFile } from './electron-renderer'

const REVOKE_AFTER_MS = 10_000
const pendingUrls = new Map<string, { url: string; timer: ReturnType<typeof setTimeout> }>()

function revoke(name: string): void {
  const current = pendingUrls.get(name)
  if (!current) return
  clearTimeout(current.timer)
  pendingUrls.delete(name)
  URL.revokeObjectURL(current.url)
}

function download({ name, bytes }: SavedFile): void {
  revoke(name)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]))
  const entry = {
    url,
    timer: setTimeout(() => {
      if (pendingUrls.get(name) === entry) revoke(name)
    }, REVOKE_AFTER_MS),
  }
  pendingUrls.set(name, entry)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
}

let held: Map<string, SavedFile> | null = null

export function handOver(file: SavedFile): void {
  if (held) held.set(file.name, file)
  else download(file)
}

export function holdSavedFiles(): () => void {
  const files = new Map<string, SavedFile>()
  held = files
  return () => {
    if (held !== files) return
    held = null
    for (const file of files.values()) download(file)
  }
}
