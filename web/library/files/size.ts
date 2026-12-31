import { assertDeclaredSizesWithinLimits } from '@genoffice/zip-gate'
import { unzipSync, type UnzipFileInfo } from 'fflate'
import type { TooLarge } from './contract'
import { LEAST_BYTES_OF_MEMORY, TEXT_PARTS } from './limits'
import { recognise } from './recognise'

function bytesOfText(file: Uint8Array): number {
  const parts: { name: string; usize: number }[] = []
  const filter = ({ name, originalSize }: UnzipFileInfo) => {
    parts.push({ name, usize: originalSize })
    return false
  }
  unzipSync(file, { filter })
  assertDeclaredSizesWithinLimits(parts)
  return parts.reduce((sum, { name, usize }) => sum + (TEXT_PARTS.test(name) ? usize : 0), 0)
}

/**
 * What the files need at the least, from their lists of parts alone. Nothing when they are not
 * files of one format, or have more parts or bytes than any file may: they get that answer.
 */
export function leastMemoryMb(
  files: readonly Uint8Array[],
  call: keyof typeof LEAST_BYTES_OF_MEMORY,
): number {
  const [first, ...others] = files.map((file) => recognise(file))
  if (!first || 'reason' in first) return 0
  if (others.some((other) => 'reason' in other || other.format !== first.format)) return 0
  try {
    const bytes = files.reduce((sum, file) => sum + bytesOfText(file), 0)
    return (bytes * LEAST_BYTES_OF_MEMORY[call]) / 2 ** 20
  } catch {
    return 0
  }
}

export const tooMuchText = (memoryMb: number, what = 'The process'): TooLarge => ({
  status: 'tooLarge',
  limit: 'memory',
  reason: `${what} would need more than ${memoryMb} MB for the text in the file.`,
})
