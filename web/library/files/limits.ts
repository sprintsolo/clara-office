import type { Limits } from './contract'

/** What a call can use when its caller sets nothing else. */
export const LIMITS_OF_EDIT: Required<Limits> = { timeMs: 60_000, memoryMb: 2_048 }
export const LIMITS_OF_RENDER: Required<Limits> = { timeMs: 120_000, memoryMb: 4_096 }

/** The parts with the cells, the paragraphs and the slides. */
export const TEXT_PARTS =
  /^(?:xl\/(?:worksheets\/[^/]+|sharedStrings)|word\/document\d*|ppt\/slides\/[^/]+)\.xml$/
/** The memory for each byte of them, below what any file took that was made to take little. */
export const LEAST_BYTES_OF_MEMORY = { edit: 10, read: 4, render: 10 }
/** Chromium ends when a message for it has more than 100 MiB, and a file is in base64 there. */
export const LARGEST_FILE_TO_RENDER_MB = 74
