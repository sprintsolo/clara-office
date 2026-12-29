import type { Page } from '@playwright/test'

/** Everything a browser can hold for the site of the page. Bytes are read as text, letter by letter. */
export const everythingHeld = (page: Page) =>
  page.evaluate(async () => {
    const readable = (value: unknown): unknown => {
      if (value instanceof Uint8Array) return [...value].map((b) => String.fromCharCode(b)).join('')
      if (value === null || typeof value !== 'object') return value
      return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, readable(each)]))
    }
    const ended = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const databases: Record<string, unknown> = {}
    for (const { name } of await indexedDB.databases()) {
      const database = await ended(indexedDB.open(name!))
      for (const store of database.objectStoreNames)
        for (const each of await ended(database.transaction(store).objectStore(store).getAll()))
          databases[`${name} ▸ ${store} ▸ ${(each as { name?: string }).name}`] = readable(each)
      database.close()
    }
    const files: string[] = []
    const folder = (await navigator.storage.getDirectory()) as unknown as {
      keys(): AsyncIterable<string>
    }
    for await (const name of folder.keys()) files.push(name)
    return {
      localStorage: { ...localStorage } as Record<string, string>,
      sessionStorage: { ...sessionStorage } as Record<string, string>,
      databases,
      cookie: document.cookie,
      caches: await caches.keys(),
      files,
      serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    }
  })

export const NOTHING = {
  localStorage: {},
  sessionStorage: {},
  databases: {},
  cookie: '',
  caches: [],
  files: [],
  serviceWorkers: 0,
}
