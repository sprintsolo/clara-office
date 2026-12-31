import { join } from 'node:path'

export const pdfiumWasmPath = (): string => join(__dirname, 'pdfium.wasm')
export const hbSubsetWasmPath = (): string => join(__dirname, 'hb-subset.wasm')
