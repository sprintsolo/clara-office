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
/** `to` takes every file from now on, in the place of a download, and rejects when it did not store one. */
export const deliverFiles = (to: Deliver): void => void (deliver = to)

let held: Map<string, SavedFile> | null = null
/** Counted as stored when it was held, and then on its way or refused. */
let undelivered: SavedFile | null = null
export const hasUndeliveredFile = (): boolean => undelivered !== null

async function deliverHeld(file: SavedFile): Promise<void> {
  undelivered = file
  await deliver(file)
  undelivered = null
}

export async function handOver(file: SavedFile): Promise<void> {
  if (held && file.kind === 'document') held.set(file.name, file)
  else await deliver(file)
}

/** Keeps documents back and counts them as stored. What it returns delivers them, and rejects when that failed. */
export function holdSavedFiles(): () => Promise<void> {
  const files = new Map<string, SavedFile>()
  held = files
  return async () => {
    if (held !== files) return
    held = null
    for (const file of files.values()) await deliverHeld(file)
  }
}

export async function deliverAgain(): Promise<void> {
  if (undelivered) await deliverHeld(undelivered)
}
