import type { EditJournal } from '../../apps/sheets/src/renderer/edit-journal'
import { isViewing } from '../runtime/viewing'

type Part = Exclude<keyof EditJournal, 'flushed'>
type Collection = Map<unknown, unknown> | Set<unknown>
type Parts = Record<Part, Collection | object>

const isCollection = (part: object): part is Collection =>
  part instanceof Map || part instanceof Set

function hold(collection: Collection): () => void {
  const without = {
    set: () => collection,
    add: () => collection,
    delete: () => false,
    clear() {},
  }
  const releases = [...collection.entries()].flatMap(([key, value]) => {
    if (Array.isArray(value) && collection instanceof Map) {
      collection.set(key, Object.freeze([...value]))
      return [() => collection.set(key, value)]
    }
    return typeof value === 'object' && value !== null && isCollection(value) ? [hold(value)] : []
  })
  Object.assign(collection, without)
  return () => {
    for (const name of Object.keys(without)) delete (collection as never)[name]
    for (const release of releases) release()
  }
}

/** What a save writes is all in the journal, so an edit that does not get into it does not get into the file. */
function holdParts(parts: Parts): () => void {
  const releases = Object.entries(parts).flatMap(([name, part]) => {
    if (name === 'flushed' || typeof part !== 'object' || part === null) return []
    if (isCollection(part)) return [hold(part)]
    const inner = Array.isArray(part) ? () => {} : holdParts(part as Parts)
    parts[name as Part] = Object.freeze(Array.isArray(part) ? [...part] : { ...part })
    return [() => (inner(), void (parts[name as Part] = part))]
  })
  return () => releases.forEach((release) => release())
}

let open: EditJournal | null = null
let release: (() => void) | null = null

export function holdJournal(viewing: boolean): void {
  release?.()
  release = viewing && open ? holdParts(open as unknown as Parts) : null
}

export function whileJournalIsOpen<T>(write: () => T): T {
  holdJournal(false)
  try {
    return write()
  } finally {
    holdJournal(isViewing())
  }
}

export function journalIsOpen<T extends EditJournal>(journal: T): T {
  open = journal
  release = null
  holdJournal(isViewing())
  return journal
}
