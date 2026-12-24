/** Electron's `nativeImage` and `clipboard`. The clipboard belongs to the tab. */
import { imageSizeFromBytes } from '../../packages/pptx-render/src/image-dpi'
import { unavailable } from './unavailable'

const PNG = 0x89

/** A picture whose size is known and whose pixels are not: a worker cannot decode one at once. */
class NativeImage {
  private readonly size: ReturnType<typeof imageSizeFromBytes>
  constructor(private readonly bytes: Uint8Array) {
    this.size = imageSizeFromBytes(bytes)
  }
  isEmpty(): boolean {
    return !this.size
  }
  getSize(): { width: number; height: number } {
    return { width: this.size?.w ?? 0, height: this.size?.h ?? 0 }
  }
  toPNG(): Buffer {
    return this.bytes[0] === PNG ? this.encoded() : this.pixels('toPNG', Buffer.alloc(0))
  }
  toJPEG(): Buffer {
    return this.pixels('toJPEG', Buffer.alloc(0))
  }
  toBitmap(): Buffer {
    return this.pixels('toBitmap', Buffer.alloc(0))
  }
  resize(): NativeImage {
    return this.pixels('resize', this)
  }
  crop(): NativeImage {
    return this.pixels('crop', this)
  }
  private encoded(): Buffer {
    return Buffer.from(this.size ? this.bytes : [])
  }
  private pixels<T>(method: string, ofEmpty: T): T {
    return this.size ? unavailable(`nativeImage.${method}`)() : ofEmpty
  }
}

export const createNativeImage = (read: (path: string) => Uint8Array) => ({
  createEmpty: () => new NativeImage(new Uint8Array(0)),
  createFromBuffer: (bytes: Uint8Array) => new NativeImage(bytes),
  createFromPath: (path: string) => new NativeImage(read(path)),
  createThumbnailFromPath: unavailable('nativeImage.createThumbnailFromPath'),
})

interface ClipboardData {
  text?: string
  html?: string
  image?: NativeImage
}
let data: ClipboardData = {}
let buffers = new Map<string, Buffer>()
/** Each write replaces everything, as it does on the system clipboard. */
const replace = (next: ClipboardData, custom: [string, Buffer][] = []): void => {
  data = next
  buffers = new Map(custom)
}
export const clipboard = {
  availableFormats: (): string[] => [
    ...(data.text === undefined ? [] : ['text/plain']),
    ...(data.html === undefined ? [] : ['text/html']),
    ...(data.image ? ['image/png'] : []),
  ],
  readBuffer: (format: string) => buffers.get(format) ?? Buffer.alloc(0),
  readImage: () => data.image ?? new NativeImage(new Uint8Array(0)),
  readText: () => data.text ?? '',
  readHTML: () => data.html ?? '',
  write: (next: ClipboardData) => replace(next),
  writeText: (text: string) => replace({ text }),
  writeBuffer: (format: string, bytes: Buffer) => replace({}, [[format, Buffer.from(bytes)]]),
  clear: () => replace({}),
}
