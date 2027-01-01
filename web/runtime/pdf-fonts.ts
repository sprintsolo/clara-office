import { fileOfStandIn, type FontStyle } from '../pdf/stand-in-fonts'
import { fetchSync } from './fetch-sync'
import { gunzipSync } from './node/zlib'
import koreanUrl from '../pdf/ClaraSansKR-Regular.ttf.gz?url'

export { KOREAN_FONT, type FontStyle } from '../pdf/stand-in-fonts'

const ADDRESSES = import.meta.glob<string>(
  [
    '../../apps/docs/src/renderer/fonts/Liberation{Sans,Serif,Mono}-*.ttf',
    '../../apps/docs/src/renderer/fonts/Caladea-*.ttf',
    '../../packages/ui/src/fonts/Carlito-*.ttf',
  ],
  { query: '?url', import: 'default', eager: true },
)
const addressOf = new Map(
  Object.entries(ADDRESSES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
)

const loaded = new Map<string, Buffer>()
let failuresInSave: unknown[] | null = null

/** A server may send a `.gz` file with `Content-Encoding: gzip`, and the browser then unpacks it. */
const isGzip = (file: Buffer) => file[0] === 0x1f && file[1] === 0x8b

export function noticingFailure<T>(fetch: () => T): T {
  try {
    return fetch()
  } catch (error) {
    failuresInSave?.push(error)
    throw error
  }
}

function load(url: string): Buffer {
  const known = loaded.get(url)
  if (known) return known
  const font = noticingFailure(() => {
    const file = Buffer.from(fetchSync(url))
    return isGzip(file) ? gunzipSync(file) : file
  })
  loaded.set(url, font)
  return font
}

export const loadKoreanFont = (): Buffer => load(koreanUrl)

export function loadStandIn(family: string, style: FontStyle): Buffer | null {
  const file = fileOfStandIn(family, style)
  return file ? load(addressOf.get(file)!) : null
}

/** GenOffice leaves out text whose font failed, and saves the rest. */
export function stopIfFontFailed(): void {
  if (failuresInSave?.length) throw failuresInSave[0]
}

export async function noticingFailedFonts<T>(save: () => Promise<T>): Promise<T> {
  failuresInSave = []
  try {
    return await save()
  } finally {
    failuresInSave = null
  }
}
