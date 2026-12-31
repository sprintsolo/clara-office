import { createNativeImage } from '../../../runtime/image'
import { loadPictures } from './pixels'

const { createFromBuffer } = createNativeImage(() => new Uint8Array())
export const nativeImage = {
  createFromBuffer(file: Uint8Array) {
    loadPictures()
    return createFromBuffer(file)
  },
}
