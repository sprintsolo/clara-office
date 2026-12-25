/** Stands in for GenOffice's `resources.ts`: everything lies beside the bundle, and there is no app. */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const beside = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export const pdfiumWasmPath = () => beside('./pdfium.wasm')
export const xlsxSidecarPath = () =>
  existsSync(beside('./xlsx-engine.wasm')) ? beside('./engine.cjs') : null
export const packagedResourcesDir = () => null
export const repoRoot = () => beside('.')
export const ocrHelperPath = () => null
