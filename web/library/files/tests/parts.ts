import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect } from 'vitest'

type Part = string | Uint8Array<ArrayBuffer>
type Changes = Record<string, ((xml: string) => string) | Part | undefined>
export function withParts(file: Uint8Array, changes: Changes): Uint8Array {
  const parts = unzipSync(file)
  for (const [name, change] of Object.entries(changes)) {
    const before = parts[name] && strFromU8(parts[name])
    const after = typeof change === 'function' ? change(before ?? '') : change
    expect(after).not.toBe(before)
    if (after === undefined) delete parts[name]
    else parts[name] = typeof after === 'string' ? strToU8(after) : after
  }
  return zipSync(parts)
}
export const before = (end: string, added: string) => (xml: string) => xml.replace(end, added + end)
export const linked = (...links: [id: string, type: string, target: string][]) =>
  before(
    '</Relationships>',
    links
      .map(
        ([id, type, target]) =>
          `<Relationship Id="${id}" Type="${/^http/.test(type) ? type : `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}`}" Target="${target}"/>`,
      )
      .join(''),
  )
export const typed = (...types: [ending: string, type: string][]) =>
  before(
    '</Types>',
    types
      .map(([ending, type]) =>
        ending.startsWith('/')
          ? `<Override PartName="${ending}" ContentType="${type}"/>`
          : `<Default Extension="${ending}" ContentType="${type}"/>`,
      )
      .join(''),
  )
