import { CARLITO_FILES, CARLITO_RULES } from 'carlito:faces'

type FontBytesByName = Record<string, Uint8Array | ArrayBuffer>

let prefetched: Promise<ArrayBuffer[]> | null = null
let installed: Promise<void> | null = null

async function fetchOne(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`font ${url}: HTTP ${response.status}`)
  return response.arrayBuffer()
}

export function prefetchCarlitoFonts(): void {
  if (!CARLITO_RULES.length || prefetched) return
  prefetched = Promise.all(CARLITO_FILES.map(({ url }) => fetchOne(url)))
  prefetched.catch(() => {
    prefetched = null
  })
}

export function installCarlitoFonts(
  readFromWorker?: (names: readonly string[]) => Promise<FontBytesByName | null>,
): Promise<void> {
  if (!CARLITO_RULES.length) return Promise.resolve()
  if (installed) return installed
  installed = (async () => {
    const names = CARLITO_FILES.map((file) => file.name)
    const fromWorker = readFromWorker ? await readFromWorker(names).catch(() => null) : null
    const fetched = !fromWorker && prefetched ? await prefetched.catch(() => null) : null
    const blobUrls = await Promise.all(
      CARLITO_FILES.map(async ({ name, url }, index) => {
        const raw = fromWorker?.[name] ?? fetched?.[index] ?? (await fetchOne(url))
        const bytes = raw instanceof Uint8Array ? new Uint8Array(raw) : raw
        return URL.createObjectURL(new Blob([bytes], { type: 'font/ttf' }))
      }),
    )
    const css = CARLITO_RULES.map((rule) =>
      rule.replace(/__CARLITO_(\d+)__/g, (_, i: string) => blobUrls[Number(i)]!),
    ).join('\n')
    const style = document.createElement('style')
    style.dataset.claraCarlito = ''
    style.textContent = css
    document.head.append(style)
  })()
  return installed
}
