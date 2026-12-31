import type { Failed, Place, Rendered, TooLarge, Unsupported } from './contract'

export type Printed = Pick<Rendered, 'substitutedFonts' | 'leftOut'> & {
  pdf: Uint8Array
  shows: readonly (readonly Place[])[]
  pagesOf(place: Place): readonly number[] | undefined
}

export class Refusal extends Error {
  constructor(readonly answer: Unsupported | TooLarge | Failed) {
    super(answer.reason)
  }
}

export const unsupported = (reason: string): Unsupported => ({
  status: 'unsupported',
  edit: null,
  reason,
})

export const failed = (
  step: Failed['step'],
  reason: string,
  places: readonly Place[] = [],
): Failed => ({ status: 'failed', edit: null, step, earlierEdit: null, reason, places })

export const namesSomethingCreated = (place: Place): boolean =>
  Object.values(place).some((value) => typeof value === 'object' && value !== null)

const OVER_SIZE_LIMIT = /^(?:zip|pptx) rejected: .*(?:exceeds the \d+ limit|\(limit \d+\))$/
const UNSUPPORTED_ARCHIVE = /^zip: (?:.* are not supported|unsupported compression method .*)$/

export function notOpened({ message }: Error): Refusal {
  if (OVER_SIZE_LIMIT.test(message))
    return new Refusal({ status: 'tooLarge', limit: 'size', reason: message })
  return new Refusal(
    UNSUPPORTED_ARCHIVE.test(message) ? unsupported(message) : failed('open', message),
  )
}

export const PICTURE_NOT_DRAWN = 'picture that is linked from another place or can not be drawn'

export const LINKED_PICTURE = /<a:blip\b(?=[^<>]*\sr:link=)(?![^<>]*\sr:embed=["'][^"'])/

export const allDifferent = (places: readonly Place[]): Place[] => [
  ...new Map(places.map((place) => [JSON.stringify(place), place])).values(),
]

export const pagesWhere = <T>(pages: readonly T[], holds: (page: T) => boolean) =>
  [...pages.entries()].filter(([, page]) => holds(page)).map(([index]) => index)
