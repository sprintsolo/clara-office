import harfbuzzUrl from '../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm?url'
import pdfiumUrl from '../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm?url'
import { existsSync, placeFile } from './node/fs'
import { SiteRequest } from './site-request'

const FILES = {
  pdfium: { path: '/app/pdfium.wasm', url: pdfiumUrl },
  harfbuzz: { path: '/app/hb-subset.wasm', url: harfbuzzUrl },
}

function fetchSync(url: string): ArrayBuffer {
  const request = new SiteRequest()
  request.open('GET', url, false)
  request.responseType = 'arraybuffer'
  request.send()
  if (new URL(request.responseURL).origin !== location.origin)
    throw new TypeError(`network access is off: ${request.responseURL}`)
  if (request.status !== 200) throw new Error(`${url}: HTTP ${request.status}`)
  return request.response as ArrayBuffer
}

export function pathOfWasm(name: keyof typeof FILES): string {
  const { path, url } = FILES[name]
  if (!existsSync(path)) placeFile(path, fetchSync(url))
  return path
}

/** GenOffice keeps a failure to load these for good, so what needs them asks for the files first. */
export async function fetchWasm(): Promise<void> {
  const absent = Object.values(FILES).filter(({ path }) => !existsSync(path))
  await Promise.all(
    absent.map(async ({ path, url }) => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
      placeFile(path, await response.arrayBuffer())
    }),
  )
}
