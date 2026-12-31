import { mayRecognize } from './may-recognize'
import type { RecognizedPage } from './recognition'
import { recognize } from './recognizer'

const readOrLeave = (scan: Blob) =>
  recognize(scan, 'levelled').catch((error: unknown) => {
    console.error(error)
    return null
  })

export async function recognizeScans(
  scans: Blob[],
  onProgress: (read: number) => void,
): Promise<(RecognizedPage | null)[] | 'declined'> {
  if (!(await mayRecognize('keepPictures'))) return 'declined'
  const pages: (RecognizedPage | null)[] = []
  for (let scan = scans.shift(); scan; scan = scans.shift()) {
    onProgress(pages.length)
    pages.push(await readOrLeave(scan))
  }
  return pages
}
