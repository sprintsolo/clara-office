import { win32 } from 'node:path'

/** The engine knows POSIX paths only: C:\a\b.xlsx is /C:/a/b.xlsx to it, and \\host\share\b.xlsx is /UNC/host/share/b.xlsx. */
export function toEngine(path: string): string {
  const absolute = win32.resolve(path)
  const inside = absolute.startsWith('\\\\') ? `UNC/${absolute.slice(2)}` : absolute
  return `/${inside.replaceAll('\\', '/')}`
}

/** Takes the names above, and what a link in a workbook can hold: C:/a/b.xlsx, \\host\share\b.xlsx or /a/b.xlsx. */
export function toWindows(path: string): string {
  const inside = path.replace(/^\/(?=[a-z]:|\\)/i, '').replace(/^\/UNC\//, '//')
  return win32.normalize(inside)
}
