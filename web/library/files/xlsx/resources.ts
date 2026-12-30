import { ENGINE_PATH } from '../../../runtime/node/child_process'
import { isEngineOff } from './engine'

export const xlsxSidecarPath = () => (isEngineOff() ? null : ENGINE_PATH)
export const pdfiumWasmPath = () => ''
export const packagedResourcesDir = () => null
export const repoRoot = () => '/'
export const ocrHelperPath = () => null
