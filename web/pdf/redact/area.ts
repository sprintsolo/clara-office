export type Area = {
  page: number
  rect: readonly [left: number, bottom: number, right: number, top: number]
}

export type RedactedPlace =
  | { page: number; rect?: Area['rect'] }
  | { field: string }
  | { property: string }
  | { bookmark: readonly number[] }
  | { attachment: string }

export class LeftoverError extends Error {
  constructor(
    message: string,
    readonly places: readonly RedactedPlace[],
  ) {
    super(message)
  }
}
