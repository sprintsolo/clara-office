import type { Unsupported } from '../contract'

const FILTER_OF_ATTACHMENTS = /\/EFF\s*\/(?!Identity\b)/
const FILTER_OF_CONTENT = /\/StmF\s*\/(?!Identity\b)/
/** More than the dictionary of a lock has on either side of an entry. */
const AROUND = 4_096

export const ONLY_ATTACHMENTS: Unsupported = {
  status: 'unsupported',
  edit: null,
  reason: 'Only the files that are attached to the PDF are locked.',
}

/** PDFium opens such a file without its password, and gives the attachments as they are locked. */
export function locksOnlyAttachments({ buffer, byteOffset, byteLength }: Uint8Array): boolean {
  const file = Buffer.from(buffer, byteOffset, byteLength)
  for (let at = file.indexOf('/EFF'); at >= 0; at = file.indexOf('/EFF', at + 1)) {
    const lock = file.toString('latin1', Math.max(0, at - AROUND), at + AROUND)
    if (FILTER_OF_ATTACHMENTS.test(lock) && !FILTER_OF_CONTENT.test(lock)) return true
  }
  return false
}
