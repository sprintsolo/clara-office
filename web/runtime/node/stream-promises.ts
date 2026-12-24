import type { WriteTarget } from './fs'

/** JSZip's own stream (see ../stub/jszip.ts) into a file; the only pipeline the editors run. */
export interface ZipSource {
  on(event: 'data', listener: (chunk: Uint8Array) => void): ZipSource
  on(event: 'error', listener: (error: Error) => void): ZipSource
  on(event: 'end', listener: () => void): ZipSource
  resume(): unknown
}
export const pipeline = (source: ZipSource, target: WriteTarget): Promise<void> =>
  new Promise((resolve, reject) => {
    source
      .on('data', (chunk) => target.write(chunk))
      .on('error', reject)
      .on('end', () => {
        target.end()
        resolve()
      })
      .resume()
  })
export default { pipeline }
