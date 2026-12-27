import type { SavedFile } from './protocol'

type Deliver = (file: SavedFile) => Promise<void>

const REVOKE_AFTER_MS = 10_000
const pendingUrls = new Map<string, { url: string; timer: ReturnType<typeof setTimeout> }>()

function revoke(name: string): void {
  const current = pendingUrls.get(name)
  if (!current) return
  clearTimeout(current.timer)
  pendingUrls.delete(name)
  URL.revokeObjectURL(current.url)
}

const download: Deliver = async ({ name, bytes }) => {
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

let deliver = download
export const deliverInsteadOfDownloading = (to: Deliver): void => void (deliver = to)

let held: Map<string, SavedFile> | null = null
let heldFileNotStored: SavedFile | null = null
export const hasUndeliveredFile = (): boolean => heldFileNotStored !== null

async function deliverHeld(file: SavedFile): Promise<void> {
  heldFileNotStored = file
  await deliver(file)
  heldFileNotStored = null
}

export async function handOver(file: SavedFile): Promise<void> {
  if (held && file.kind === 'document') return void held.set(file.name, file)
  await deliver(file)
  if (file.kind === 'document') heldFileNotStored = null
}

export function holdDocuments(): () => Promise<void> {
  const files = new Map<string, SavedFile>()
  held = files
  return async () => {
    if (held !== files) return
    held = null
    for (const file of files.values()) await deliverHeld(file)
  }
}

export function renameUndeliveredFile(name: string): void {
  if (heldFileNotStored) heldFileNotStored = { ...heldFileNotStored, name }
}

export async function deliverAgain(): Promise<void> {
  if (heldFileNotStored) await deliverHeld(heldFileNotStored)
}
