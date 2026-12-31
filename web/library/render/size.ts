import { LARGEST_FILE_TO_RENDER_MB } from '../files/limits'
import { recognise } from '../files/recognise'
import { leastMemoryMb, tooMuchText } from '../files/size'
import type { TooLarge } from './contract'

export const PROCESSES = 'The process and its browser'

export function whyTooLarge(file: Uint8Array, memoryMb: number): TooLarge | undefined {
  if (file.length > LARGEST_FILE_TO_RENDER_MB * 2 ** 20 && 'format' in recognise(file))
    return {
      status: 'tooLarge',
      limit: 'size',
      reason: `The file has more than ${LARGEST_FILE_TO_RENDER_MB} MB, which the browser does not take.`,
    }
  return leastMemoryMb([file], 'render') > memoryMb ? tooMuchText(memoryMb, PROCESSES) : undefined
}
