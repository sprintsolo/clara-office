import { readFileSync as read } from 'node:fs'
import { sep } from 'node:path'

/** GenOffice also looks for fonts in the folders of the computer, and an edit has to look the same on each. */
export function readFileSync(path: string): Buffer {
  if (!path.startsWith(__dirname + sep)) throw new Error(`${path} is not a file of this package`)
  return read(path)
}
