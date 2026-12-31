declare global {
  interface Window {
    claraIsEmpty(picture: HTMLImageElement): boolean
  }
}

/** Runs in a page. GenOffice makes a PNG of an EMF or a WMF, and an empty one when the file is cut off early. */
export function defineIsEmpty(): void {
  const STRIP = 512
  const isEmpty = (picture: HTMLImageElement) => {
    const { naturalWidth: width, naturalHeight: height } = picture
    const canvas = new OffscreenCanvas(width, STRIP).getContext('2d', { willReadFrequently: true })!
    for (let top = 0; top < height; top += STRIP) {
      canvas.clearRect(0, 0, width, STRIP)
      canvas.drawImage(picture, 0, -top)
      const { data } = canvas.getImageData(0, 0, width, STRIP)
      if (new Uint32Array(data.buffer).some((pixel) => pixel !== 0)) return false
    }
    return true
  }
  window.claraIsEmpty = (picture) => {
    try {
      return isEmpty(picture)
    } catch {
      return false
    }
  }
}
