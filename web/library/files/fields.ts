import type { FieldShape, PlaceKind } from './contract'

type Fields = Record<string, FieldShape>

export const text: FieldShape = { type: 'string' }
export const word: FieldShape = { type: 'string', pattern: '\\S' }
export const flag: FieldShape = { type: 'boolean' }
export const nothing: FieldShape = { type: 'null' }
export const bytes: FieldShape = {
  anyOf: [
    { type: 'string', pattern: '^(?:data:[^,]*,)?[A-Za-z0-9+/\\s]+={0,2}\\s*$' },
    { type: 'bytes' },
  ],
}

export const number = (minimum?: number, maximum?: number): FieldShape => ({
  type: 'number',
  ...(minimum !== undefined && { minimum }),
  ...(maximum !== undefined && { maximum }),
})
export const integer = (minimum?: number, maximum?: number): FieldShape => ({
  ...number(minimum, maximum),
  type: 'integer',
})
export const like = (pattern: string): FieldShape => ({ type: 'string', pattern })
/** Its value is in no answer. */
export const password: FieldShape = { type: 'string', format: 'password' }
export const oneOf = (values: readonly (string | number | boolean)[]): FieldShape => ({
  enum: [...values],
})
export const list = (items: FieldShape, minItems = 0): FieldShape => ({
  type: 'array',
  items,
  ...(minItems && { minItems }),
})
export const exactly = (amount: number, items: FieldShape): FieldShape => ({
  ...list(items, amount),
  maxItems: amount,
})
export const either = (...anyOf: FieldShape[]): FieldShape => ({ anyOf })
export const orNull = (shape: FieldShape): FieldShape => either(shape, nothing)
export const map = (key: string, additionalProperties: FieldShape): FieldShape => ({
  type: 'object',
  propertyNames: { pattern: key },
  additionalProperties,
})
export const object = (required: Fields, optional: Fields = {}): FieldShape => ({
  type: 'object',
  properties: { ...required, ...optional },
  required: Object.keys(required),
  additionalProperties: false,
})

const typeOf = (value: unknown) =>
  value === null
    ? 'null'
    : Array.isArray(value)
      ? 'array'
      : value instanceof Uint8Array
        ? 'bytes'
        : typeof value

const withoutBytes = (_: string, value: unknown) => (value instanceof Uint8Array ? 'bytes' : value)
const quoted = (value: unknown) => {
  const written = value instanceof Uint8Array ? 'bytes' : JSON.stringify(value, withoutBytes)
  return written.length > 80 ? `${written.slice(0, 80)}…` : written
}

function expected(shape: FieldShape): string {
  if (shape.place) return `a place (${shape.place})`
  if (shape.anyOf) return shape.anyOf.map(expected).join(', or ')
  if (shape.enum) return `one of ${shape.enum.join(', ')}`
  const kinds = Object.entries(shape.properties ?? {}).filter(([, each]) => each.enum?.length === 1)
  if (kinds.length)
    return `object with ${kinds.map(([key, each]) => `${key} "${each.enum![0]}"`).join(' and ')}`
  const range = [
    shape.minimum !== undefined && `at least ${shape.minimum}`,
    shape.maximum !== undefined && `at most ${shape.maximum}`,
    shape.maxItems !== undefined
      ? `with ${shape.maxItems} items`
      : shape.minItems !== undefined && `with ${shape.minItems} or more items`,
    shape.pattern !== undefined && `that matches ${shape.pattern}`,
  ].filter(Boolean)
  return [shape.type, ...range].join(' ')
}

const isNamed = (value: unknown) =>
  typeOf(value) === 'object' && typeof (value as { created?: unknown }).created === 'string'
const isPlaceOf = (kind: PlaceKind, value: unknown) =>
  typeof value === 'string' ||
  Number.isInteger(value) ||
  isNamed(value) ||
  (kind === 'item' && Array.isArray(value) && value.every(Number.isInteger))

export function problemWith(shape: FieldShape, value: unknown, at: string): string | undefined {
  const shown = shape.format === 'password' ? typeOf(value) : quoted(value)
  const wrong = () => `"${at}" must be ${expected(shape)}, and is ${shown}.`
  if (shape.place) return isPlaceOf(shape.place, value) ? undefined : wrong()
  if (shape.anyOf) {
    const problems = shape.anyOf.map((each) => problemWith(each, value, at))
    if (problems.includes(undefined)) return
    const sameType = shape.anyOf.findIndex(
      (each) => each.type === 'object' && each.type === typeOf(value) && fitsTag(each, value),
    )
    return sameType < 0 ? wrong() : problems[sameType]
  }
  if (shape.enum) return shape.enum.includes(value as string) ? undefined : wrong()
  const type = typeOf(value)
  if (shape.type === 'integer' ? !Number.isInteger(value) : type !== shape.type) return wrong()
  if (type === 'number') {
    const amount = value as number
    if (!(Math.abs(amount) <= Number.MAX_SAFE_INTEGER)) return wrong()
    if (amount < (shape.minimum ?? -Infinity) || amount > (shape.maximum ?? Infinity))
      return wrong()
  }
  if (type === 'string' && shape.pattern && !new RegExp(shape.pattern, 'u').test(value as string))
    return wrong()
  if (type === 'array') {
    const items = value as unknown[]
    if (items.length < (shape.minItems ?? 0) || items.length > (shape.maxItems ?? Infinity))
      return wrong()
    return firstProblem(items.map((item, index) => [shape.items!, item, `${at}[${index}]`]))
  }
  if (type === 'object') return problemWithFields(shape, value as Record<string, unknown>, at)
}

const firstProblem = (checks: [FieldShape, unknown, string][]) => {
  for (const check of checks) {
    const problem = problemWith(...check)
    if (problem) return problem
  }
}

const fitsTag = (shape: FieldShape, value: unknown) =>
  Object.entries(shape.properties ?? {}).every(
    ([key, each]) =>
      each.enum?.length !== 1 || each.enum[0] === (value as Record<string, unknown>)[key],
  )

function problemWithFields(
  shape: FieldShape,
  value: Record<string, unknown>,
  at: string,
): string | undefined {
  const known = shape.properties ?? {}
  const path = (key: string) => (at ? `${at}.${key}` : key)
  const given = Object.entries(value).filter(([, each]) => each !== undefined)
  const missing = shape.required?.find((key) => value[key] === undefined)
  if (missing) return `"${path(missing)}" is missing.`
  const checks: [FieldShape, unknown, string][] = []
  for (const [key, each] of given) {
    const own = Object.hasOwn(known, key) ? known[key] : shape.additionalProperties
    const allowed = !shape.propertyNames || new RegExp(shape.propertyNames.pattern).test(key)
    if (!own || !allowed)
      return `"${path(key)}" is not a field here. The fields are ${Object.keys(known).join(', ') || shape.propertyNames?.pattern}.`
    checks.push([own, each, path(key)])
  }
  return firstProblem(checks)
}

export type FoundPlace = {
  shape: FieldShape
  key: string
  value: unknown
  beside: Record<string, unknown>
}

export function withPlaces(
  shape: FieldShape,
  value: unknown,
  replace: (found: FoundPlace) => unknown,
  beside: Record<string, unknown> = {},
  key = '',
): unknown {
  if (value === undefined || value === null || value instanceof Uint8Array) return value
  if (shape.place) return replace({ shape, key, value, beside })
  if (shape.anyOf) {
    const own = shape.anyOf.find((each) => !problemWith(each, value, ''))
    return own ? withPlaces(own, value, replace, beside, key) : value
  }
  if (Array.isArray(value))
    return value.map((item) => withPlaces(shape.items ?? {}, item, replace, beside, key))
  if (typeof value !== 'object') return value
  const holder = value as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(holder).map(([key, each]) => [
      key,
      withPlaces(
        shape.properties?.[key] ?? (shape.additionalProperties || {}),
        each,
        replace,
        holder,
        key,
      ),
    ]),
  )
}
