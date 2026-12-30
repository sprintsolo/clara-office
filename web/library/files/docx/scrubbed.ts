import type { OpenDocument } from '../../../../packages/cli/src/formats/docx'

/** GenOffice takes names and times out of every part when it saves a file whose settings ask for that. */
export function scrubberFor({ parsed: { removePersonalInfo, removeDateAndTime } }: OpenDocument) {
  const keys = [
    ...(removePersonalInfo ? ['author', 'initials'] : []),
    ...(removeDateAndTime ? ['date', 'dateUtc'] : []),
  ]
  const written = new RegExp(
    `\\s\\w+:(?:${keys.join('|')})="[^"]*"|,?"(?:${keys.join('|')})":"(?:[^"\\\\]|\\\\.)*"`,
    'g',
  )
  return <T>(value: T): T => {
    if (!keys.length || value === undefined) return value
    return JSON.parse(
      JSON.stringify(value, (key, each: unknown) =>
        keys.includes(key)
          ? undefined
          : typeof each === 'string'
            ? each.replace(written, '')
            : each,
      ),
    ) as T
  }
}
