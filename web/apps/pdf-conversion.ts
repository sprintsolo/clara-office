import type { PdfConvertFormat } from '../../apps/pdf/src/shared/ipc'
import type { ConvertResult } from '../../packages/pdf2docx/src'

export type OfficeFormat = Exclude<PdfConvertFormat, 'md' | 'html'>
export type TextFormat = Exclude<PdfConvertFormat, OfficeFormat>
export const isTextFormat = (format: PdfConvertFormat): format is TextFormat =>
  format === 'md' || format === 'html'

/** A number is the part of the pages that is done. */
export type ConversionState = 'idle' | 'working' | number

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

/** GenOffice gives an export without a window this long. */
export const LONGEST_WAIT_MS = 300_000

export interface ConverterJob {
  pdf: Uint8Array
  format: OfficeFormat
}
export interface Converted extends Pick<ConvertResult, 'pageResults' | 'scannedDocument'> {
  file: Uint8Array
}
export type FromConverter =
  | { type: 'ready' }
  | { type: 'progress'; done: number }
  | { type: 'converted'; result: Converted }
  | { type: 'failed'; failure: Failure }

export interface WordExport {
  docx: Uint8Array
  /** Of the PDF, without an extension. */
  source: string
  /** Of the new file, without an extension. */
  name: string
  format: TextFormat
}
export interface ExportedFile {
  name: string
  bytes: Uint8Array
}
export type FromWord = { files: ExportedFile[] } | { failure: Failure }
