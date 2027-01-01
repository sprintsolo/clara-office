export type Range = { start: number; end: number }
export type Gone = {
  text: string
  runs: readonly Range[]
  parts: readonly Range[]
}
