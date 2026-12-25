import type { ExceptionGroup } from './exceptions'

export interface Outcome {
  status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'
  /** One for each error of a failed test, or the reason a test was skipped. */
  causes: string[]
}

export function problemWith(
  { status, causes }: Outcome,
  listed?: ExceptionGroup,
): string | undefined {
  if (status === 'passed')
    return listed && !listed.sometimesPasses
      ? `passes, but is on the list: ${listed.reason}`
      : undefined
  if (!listed) return status
  const known = (status === 'skipped' ? listed.skips && [listed.skips] : listed.fails) || []
  const isKnown = (cause: string) => known.some((text) => cause.includes(text))
  if (causes.length && causes.every(isKnown)) return undefined
  return `${status}, but not only for the cause on the list: ${listed.fails?.join(' | ') ?? listed.skips}`
}
