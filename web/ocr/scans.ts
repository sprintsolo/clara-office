import { mayRecognize } from './may-recognize'
import type { RecognizedPage } from './recognition'
import { recognize } from './recognizer'

/** A page that failed stays a picture. */
const readOrLeave = (scan: Blob) =>
  recognize(scan, 'levelled').catch((error: unknown) => {
    console.error(error)
    return null
  })

/** Nothing when the person keeps the pages as pictures. */
export async function recognizeScans(
  scans: Blob[],
  onProgress: (read: number) => void,
): Promise<(RecognizedPage | null)[] | undefined> {
  if (!(await mayRecognize('keepPictures'))) return undefined
  const pages: (RecognizedPage | null)[] = []
  for (const scan of scans) {
    onProgress(pages.length)
    pages.push(await readOrLeave(scan))
  }
  return pages
}
