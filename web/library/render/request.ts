import { accessSync, constants } from 'node:fs'
import { isUint8Array } from 'node:util/types'
import type { RenderOptions, RenderRequest } from './contract'

const LONGEST_TIMER_MS = 2 ** 31 - 1
const MOST_MEMORY_MB = 2 ** 20

export function assertRequest({ source, as }: RenderRequest): void {
  if (!isUint8Array(source)) throw new TypeError('"source" must be a Uint8Array')
  if (as === 'pdf') return
  const pictures = as?.pictures
  const isPlace = (each: unknown) => typeof each === 'object' && each !== null
  if (pictures !== 'all' && !(Array.isArray(pictures) && pictures.every(isPlace)))
    throw new TypeError('"as" must be "pdf", or have "pictures" that is "all" or a list of places')
}

export function assertOptions({ chromium, timeMs, memoryMb }: Required<RenderOptions>): void {
  if (!(timeMs > 0 && timeMs <= LONGEST_TIMER_MS))
    throw new RangeError(`"timeMs" must be a number from 1 to ${LONGEST_TIMER_MS}`)
  if (!(memoryMb > 0 && memoryMb <= MOST_MEMORY_MB))
    throw new RangeError(`"memoryMb" must be a number from 1 to ${MOST_MEMORY_MB}`)
  if (typeof chromium !== 'string' || !chromium)
    throw new TypeError('"chromium" must be the path of an installed Chromium or Chrome')
  try {
    accessSync(chromium, constants.X_OK)
  } catch (cause) {
    throw new Error(`There is no Chromium that can be started at "${chromium}".`, { cause })
  }
}
