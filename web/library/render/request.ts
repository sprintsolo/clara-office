import { accessSync, constants } from 'node:fs'
import { assertFile } from '../files/request'
import type { Limits, RenderRequest } from './contract'

const LONGEST_TIMER_MS = 2 ** 31 - 1
const MOST_MEMORY_MB = 2 ** 20

export function assertRequest({ as, ...file }: RenderRequest): void {
  assertFile(file)
  if (as === 'pdf') return
  const pictures = as?.pictures
  const isPlace = (each: unknown) => typeof each === 'object' && each !== null
  if (pictures !== 'all' && !(Array.isArray(pictures) && pictures.every(isPlace)))
    throw new TypeError('"as" must be "pdf", or have "pictures" that is "all" or a list of places')
}

export function assertLimits({ timeMs, memoryMb }: Required<Limits>): void {
  if (!(timeMs > 0 && timeMs <= LONGEST_TIMER_MS))
    throw new RangeError(`"timeMs" must be a number from 1 to ${LONGEST_TIMER_MS}`)
  if (!(memoryMb > 0 && memoryMb <= MOST_MEMORY_MB))
    throw new RangeError(`"memoryMb" must be a number from 1 to ${MOST_MEMORY_MB}`)
}

export function assertChromium(chromium: string | undefined): asserts chromium is string {
  if (typeof chromium !== 'string' || !chromium)
    throw new TypeError('"chromium" must be the path of an installed Chromium or Chrome')
  try {
    accessSync(chromium, constants.X_OK)
  } catch (cause) {
    throw new Error(`There is no Chromium that can be started at "${chromium}".`, { cause })
  }
}
