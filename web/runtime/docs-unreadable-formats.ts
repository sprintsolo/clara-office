const unreadableByOutcome = new WeakMap<object, string[]>()

export function recordUnreadableFormats(outcome: object, formats: string[]): void {
  if (formats.length > 0) unreadableByOutcome.set(outcome, formats)
}

export function unreadableFormatsOf(outcome: object | undefined): string[] {
  return outcome ? (unreadableByOutcome.get(outcome) ?? []) : []
}
