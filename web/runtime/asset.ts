import { writeFileSync } from './node/fs'

/** `?asset` imports: the bytes must be on the disk before the importing module runs. */
export async function asset(name: string, url: string): Promise<string> {
  const path = `/app/assets/${name}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`asset ${name}: HTTP ${response.status}`)
  writeFileSync(path, await response.arrayBuffer())
  return path
}
