import harfbuzzUrl from '../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm?url'
import pdfiumUrl from '../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm?url'
import { fetchSync } from './fetch-sync'
import { existsSync, placeFile } from './node/fs'

const FILES = {
  pdfium: { path: '/app/pdfium.wasm', url: pdfiumUrl },
  harfbuzz: { path: '/app/hb-subset.wasm', url: harfbuzzUrl },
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

export async function loadPdfium() {
  await fetchWasm()
  return (await import('../../apps/pdf/src/main/text-edit')).loadPdfium()
}
