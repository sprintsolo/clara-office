/** What a person set up in the editors, and who keeps it: this browser, or the application that embeds the editor. */
import type { PersonalValue } from '../embed/embed'
import { isChildWindow } from './child-windows'
import {
  isKeptFile,
  KEPT_FOLDERS,
  KEPT_TEXTS,
  withoutTheDocument,
  WRITTEN_UNPROMPTED,
  type KeptFile,
  type KeptFolder,
} from './kept-names'

interface Keeper {
  readText(name: string): string | null
  writeText(name: string, value: string | null): Promise<void>
  /** Unlike `writeText` with `null`, it changes nothing here when the keeper refuses. */
  forgetText(name: string): Promise<void>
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
    return Promise.resolve()
  },
  forgetText: (name) => browser.writeText(name, null),
  readFiles: (folder) =>
    inDatabase<KeptFile[]>('readonly', (files) =>
      files.getAll(IDBKeyRange.bound(`${folder}/`, `${folder}/\uffff`)),
    ),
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
const report = (error: unknown): void => console.error(error)

/** What an open editor still holds after a person had it forgotten. */
const forgotten = new Map<string, string>()
window.addEventListener('storage', ({ key, oldValue, newValue }) => {
  if (key !== null && WRITTEN_UNPROMPTED.includes(key) && oldValue !== null && newValue === null)
    forgotten.set(key, oldValue)
})

function writeText(name: string, given: string | null): void {
  if (name === FONT_NAMES) return void browser.writeText(name, given)
  if (!KEPT_TEXTS.includes(name)) return writeForThisTab(name, given)
  const value = given && withoutTheDocument(name, given)
  if (value !== null && forgotten.get(name) === value) return
  forgotten.delete(name)
  if (keeper.readText(name) !== value) keeper.writeText(name, value).catch(report)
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
const tellThisTab = (name: string, oldValue: string | null): void =>
  void window.dispatchEvent(
    new StorageEvent('storage', { key: name, oldValue, newValue: readText(name) }),
  )

export const readKeptFiles = (folder: KeptFolder): Promise<KeptFile[]> =>
  keeper.readFiles(folder).catch((error: unknown) => {
    report(error)
    return []
  })
export const writeKeptFile = (name: string, bytes: Uint8Array | null): Promise<void> =>
  keeper.writeFile(name, bytes)

export async function forgetEverything(): Promise<void> {
  browser.writeText(FONT_NAMES, null)
  const texts = KEPT_TEXTS.map(async (name) => {
    const value = keeper.readText(name)
    if (value === null) return
    await keeper.forgetText(name)
    tellThisTab(name, value)
  })
  const files = KEPT_FOLDERS.map(async (folder) => {
    const all = await keeper.readFiles(folder)
    await Promise.all(all.map(({ name }) => keeper.writeFile(name, null)))
  })
  const failure = (await Promise.allSettled([...texts, ...files])).find(
    ({ status }) => status === 'rejected',
  )
  if (failure) throw (failure as PromiseRejectedResult).reason
}

const bytesOf = (value: PersonalValue): Uint8Array =>
  typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
const textOf = (value: PersonalValue): string =>
  typeof value === 'string' ? value : new TextDecoder().decode(value)

export function keepInApplication(
  items: Record<string, PersonalValue | null | undefined>,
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
  for (const [name, value] of Object.entries(items)) take(name, value ?? null)
  keeper = {
    readText: (name) => texts.get(name) ?? null,
    writeText(name, value) {
      take(name, value)
      return handOver(name, value)
    },
    async forgetText(name) {
      const before = texts.get(name)
      await handOver(name, null)
      if (texts.get(name) === before) take(name, null)
    },
    readFiles: async (folder) =>
      [...files].flatMap(([name, bytes]) => (name.startsWith(`${folder}/`) ? { name, bytes } : [])),
    async writeFile(name, bytes) {
      await handOver(name, bytes)
      take(name, bytes)
    },
  }
  return (name, value) => {
    const before = texts.get(name) ?? null
    take(name, value)
    if (KEPT_TEXTS.includes(name)) tellThisTab(name, before)
  }
}
