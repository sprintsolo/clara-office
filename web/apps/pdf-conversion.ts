import type { PdfConvertFormat } from '../../apps/pdf/src/shared/ipc'
import type { ConvertResult } from '../../packages/pdf2docx/src'
import type { OcrRecognition } from '../../packages/pdf2docx/src/ocr'

export type OfficeFormat = Exclude<PdfConvertFormat, 'md' | 'html'>
export type TextFormat = Exclude<PdfConvertFormat, OfficeFormat>
export const isTextFormat = (format: PdfConvertFormat): format is TextFormat =>
  format === 'md' || format === 'html'

export type ConversionState = 'idle' | 'working' | { done: number } | ScansRead

export interface ScansRead {
  read: number
  scans: number
}

export type FailureReason = 'damaged' | 'unsupported-lock' | 'not-loaded' | 'too-long' | 'other'
export interface Failure {
  reason: FailureReason
  message: string
}
export class ConversionError extends Error {
  readonly reason: FailureReason
  constructor({ reason, message }: Failure) {
    super(message)
    this.reason = reason
  }
}
export const asFailure = (error: unknown, reason: FailureReason = 'other'): Failure => ({
  reason: error instanceof ConversionError ? error.reason : reason,
  message: error instanceof Error ? error.message : String(error),
})

export const LONGEST_WAIT_MS = 300_000

export interface ConverterJob {
  pdf: Uint8Array
  format: OfficeFormat
  recognized?: (OcrRecognition | null)[]
  keepsSavedWords?: boolean
}
export interface Converted extends Pick<ConvertResult, 'pageResults' | 'scannedDocument'> {
  file: Uint8Array
  scans: Blob[]
  hasSavedWords: boolean
}
export type FromConverter =
  | { type: 'ready' }
  | { type: 'progress'; done: number }
  | { type: 'converted'; result: Converted }
  | { type: 'failed'; failure: Failure }

export interface WordExport {
  docx: Uint8Array
  pdfTitle: string
  title: string
  format: TextFormat
}
export interface ExportedFile {
  name: string
  bytes: Uint8Array
}
export type FromWord = { files: ExportedFile[] } | { failure: Failure }
