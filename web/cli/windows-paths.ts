import { win32 } from 'node:path'

const rootOf = (path: string) => win32.parse(win32.resolve(path)).root

/** `C:` or `\\host\share` is one folder name to the engine, so that `..` in a link cannot split it. */
export function toEngine(path: string): string {
  const root = rootOf(path)
  const inside = win32.resolve(path).slice(root.length)
  return `/${root.replace(/\\$/, '')}/${inside.replaceAll('\\', '/')}`
}

export function toWindows(path: string, workbook: string): string {
  const inside = path.replace(/^\//, '')
  const namesItsRoot = /^(?:[a-z]:|\\)/i.test(inside)
  return namesItsRoot ? win32.normalize(inside) : win32.join(rootOf(workbook), inside)
}
