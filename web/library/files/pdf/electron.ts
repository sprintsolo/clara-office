import { createNativeImage } from '../../../runtime/image'
import { loadPictures } from './pixels'

const { createFromBuffer } = createNativeImage(() => new Uint8Array())
/** What GenOffice's edits of pictures take from Electron. */
export const nativeImage = {
  createFromBuffer(file: Uint8Array) {
    loadPictures()
    return createFromBuffer(file)
  },
}
