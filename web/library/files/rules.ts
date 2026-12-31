import type { Edit, FieldShape, PlaceKind, Supported } from './contract'

export type Fields = Record<string, FieldShape>
export type Rule = {
  shape: FieldShape
  creates?: string
  deletes?: (edit: Edit) => boolean
  problem?: (edit: Edit) => string | false | undefined
  limits?: string
}

export const always = () => true
export const written = (value: unknown) => JSON.stringify(value)

export const place = (kind: PlaceKind, more: Partial<FieldShape> = {}): FieldShape => ({
  place: kind,
  ...more,
})

export const both = (given: Readonly<Record<string, unknown>>, one: string, other: string) =>
  given[one] !== undefined && given[other] !== undefined && `pass "${one}" or "${other}", not both.`

export const onlyWith = (
  given: Readonly<Record<string, unknown>>,
  fields: readonly string[],
  allowed: unknown,
  what: string,
) => {
  const field = fields.find((name) => given[name] !== undefined && given[name] !== null)
  return field !== undefined && !allowed && `"${field}" only goes with ${what}.`
}

export const own = <T>(table: Readonly<Record<string, T>>, name: unknown): T | undefined =>
  typeof name === 'string' && Object.hasOwn(table, name) ? table[name] : undefined

export function possibleEdits(
  names: readonly string[],
  rules: Readonly<Record<string, Rule>>,
  notSupported: Readonly<Record<string, string>>,
  usageOf: (op: string) => string,
): Supported[] {
  return names.map((op) => {
    const found = own(rules, op)
    if (!found)
      return {
        op,
        supported: false,
        reason: own(notSupported, op) ?? 'Its places are not described.',
      }
    const { shape, creates, limits } = found
    return {
      op,
      supported: true,
      fields: shape,
      ...(creates && { creates }),
      ...(limits && { limits }),
      usage: usageOf(op),
    }
  })
}
