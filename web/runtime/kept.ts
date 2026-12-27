/** What a person set up in the editors, and who keeps it: this browser, or the application that embeds the editor. */
import type { PersonalValue } from '../embed/embed'
import { isChildWindow } from './child-windows'
import { isKeptFile, KEPT_FOLDERS, KEPT_TEXTS, type KeptFile, type KeptFolder } from './kept-names'

interface Keeper {
  readText(name: string): string | null
  writeText(name: string, value: string | null): void
  readFiles(folder: KeptFolder): Promise<KeptFile[]>
  writeFile(name: string, bytes: Uint8Array | null): Promise<void>
}

const { getItem, setItem, removeItem } = Storage.prototype
/** A browser that is told to keep nothing for this site throws at the first touch. */
function storageOf(tab: Window | null): Storage | null {
  try {
    return tab && tab.localStorage
  } catch {
    return null
  }
}
const browserStorage = storageOf(window)
const forThisTab = new Map<string, string>()

const FILES = 'files'
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('clara-office', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(FILES, { keyPath: 'name' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function inDatabase<T>(
  mode: IDBTransactionMode,
  run: (files: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(FILES, mode)
      const request = run(transaction.objectStore(FILES))
      transaction.oncomplete = () => resolve(request.result as T)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

const browser: Keeper = {
  readText: (name) =>
    browserStorage ? getItem.call(browserStorage, name) : (forThisTab.get(name) ?? null),
  writeText(name, value) {
    if (!browserStorage) writeForThisTab(name, value)
    else if (value === null) removeItem.call(browserStorage, name)
    else setItem.call(browserStorage, name, value)
  },
  async readFiles(folder) {
    try {
      return await inDatabase<KeptFile[]>('readonly', (files) =>
        files.getAll(IDBKeyRange.bound(`${folder}/`, `${folder}/\uffff`)),
      )
    } catch (error) {
      console.error(error)
      return []
    }
  },
  async writeFile(name, bytes) {
    await inDatabase('readwrite', (files) =>
      bytes ? files.put({ name, bytes } satisfies KeptFile) : files.delete(name),
    )
  },
}

function writeForThisTab(name: string, value: string | null): void {
  if (value === null) forThisTab.delete(name)
  else forThisTab.set(name, value)
}

let keeper = browser
export const isKeptByApplication = (): boolean => keeper !== browser

/** Reading every font of a computer takes seconds. The result is of no use on another one. */
export const FONT_NAMES = 'clara-office:font-names'

function readText(name: string): string | null {
  if (name === FONT_NAMES) return browser.readText(name)
  return KEPT_TEXTS.includes(name) ? keeper.readText(name) : (forThisTab.get(name) ?? null)
}
function writeText(name: string, value: string | null): void {
  if (name === FONT_NAMES) browser.writeText(name, value)
  else if (!KEPT_TEXTS.includes(name)) writeForThisTab(name, value)
  else if (keeper.readText(name) !== value) keeper.writeText(name, value)
}
export { readText as readKeptText, writeText as writeKeptText }

/** GenOffice writes to `localStorage` in some fifty places. Only names on the list go further than this tab. */
const storage = browserStorage ?? (Object.create(Storage.prototype) as Storage)
if (!browserStorage) Object.defineProperty(window, 'localStorage', { value: storage })
const ofOpener = isChildWindow() ? storageOf(window.opener as Window | null) : null
Storage.prototype.getItem = function (name) {
  if (this !== storage) return getItem.call(this, name)
  return ofOpener ? ofOpener.getItem(name) : readText(String(name))
}
Storage.prototype.setItem = function (name, value) {
  if (this !== storage) setItem.call(this, name, value)
  else if (ofOpener) ofOpener.setItem(name, value)
  else writeText(String(name), String(value))
}
Storage.prototype.removeItem = function (name) {
  if (this !== storage) removeItem.call(this, name)
  else if (ofOpener) ofOpener.removeItem(name)
  else writeText(String(name), null)
}

/** A browser tells the other tabs of a change, and not the one that made it. */
const tellThisTab = (name: string): void =>
  void window.dispatchEvent(new StorageEvent('storage', { key: name, newValue: readText(name) }))

export const readKeptFiles = (folder: KeptFolder): Promise<KeptFile[]> => keeper.readFiles(folder)
export const writeKeptFile = (name: string, bytes: Uint8Array | null): Promise<void> =>
  keeper.writeFile(name, bytes)

export async function forgetEverything(): Promise<void> {
  for (const name of [...KEPT_TEXTS, FONT_NAMES]) {
    if (readText(name) === null) continue
    writeText(name, null)
    tellThisTab(name)
  }
  for (const folder of KEPT_FOLDERS)
    for (const { name } of await readKeptFiles(folder)) await writeKeptFile(name, null)
}

const bytesOf = (value: PersonalValue): Uint8Array =>
  typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
const textOf = (value: PersonalValue): string =>
  typeof value === 'string' ? value : new TextDecoder().decode(value)

/** Returns what takes a change that another editor of the application made. */
export function keepInApplication(
  items: Record<string, PersonalValue>,
  handOver: (name: string, value: string | Uint8Array | null) => Promise<void>,
): (name: string, value: PersonalValue | null) => void {
  const texts = new Map<string, string>()
  const files = new Map<string, Uint8Array>()
  function take(name: string, value: PersonalValue | null): void {
    if (KEPT_TEXTS.includes(name)) {
      if (value === null) texts.delete(name)
      else texts.set(name, textOf(value))
    } else if (isKeptFile(name)) {
      if (value === null) files.delete(name)
      else files.set(name, bytesOf(value))
    }
  }
  for (const [name, value] of Object.entries(items)) take(name, value)
  keeper = {
    readText: (name) => texts.get(name) ?? null,
    writeText(name, value) {
      take(name, value)
      handOver(name, value).catch((error: unknown) => console.error(error))
    },
    readFiles: async (folder) =>
      [...files].flatMap(([name, bytes]) => (name.startsWith(`${folder}/`) ? { name, bytes } : [])),
    async writeFile(name, bytes) {
      await handOver(name, bytes)
      take(name, bytes)
    },
  }
  return (name, value) => {
    take(name, value)
    if (KEPT_TEXTS.includes(name)) tellThisTab(name)
  }
}
