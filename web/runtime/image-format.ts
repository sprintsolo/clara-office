/** Identifies picture formats from magic bytes or extensions and formats user messages. */

const EXT_NAMES: Record<string, string> = {
  png: 'PNG',
  jpg: 'JPEG',
  jpeg: 'JPEG',
  jpe: 'JPEG',
  jfif: 'JPEG',
  gif: 'GIF',
  bmp: 'BMP',
  dib: 'BMP',
  webp: 'WebP',
  tif: 'TIFF',
  tiff: 'TIFF',
  svg: 'SVG',
  svgz: 'SVG',
  emf: 'EMF',
  wmf: 'WMF',
  ico: 'ICO',
  cur: 'CUR',
  heic: 'HEIC',
  heif: 'HEIF',
  avif: 'AVIF',
  jp2: 'JPEG 2000',
  j2k: 'JPEG 2000',
  jxl: 'JPEG XL',
  psd: 'PSD',
  wdp: 'JPEG XR',
  jxr: 'JPEG XR',
  hdp: 'JPEG XR',
  eps: 'EPS',
  pdf: 'PDF',
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  if (bytes.length < start + len) return ''
  let out = ''
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i]!)
  return out
}

function sniffMagicFormat(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'PNG'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'JPEG'
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a'))
    return 'GIF'
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'BMP'
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP')
    return 'WebP'
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  )
    return 'TIFF'
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4).toLowerCase()
    if (brand === 'avif' || brand === 'avis') return 'AVIF'
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'hevx' ||
      brand === 'mif1' ||
      brand === 'msf1'
    )
      return 'HEIC'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x0c &&
    ascii(bytes, 4, 4) === 'jP  '
  )
    return 'JPEG 2000'
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0x0a) return 'JPEG XL'
  if (bytes.length >= 12 && bytes[0] === 0x00 && bytes[1] === 0x00 && ascii(bytes, 4, 4) === 'JXL ')
    return 'JPEG XL'
  if (
    bytes.length >= 44 &&
    bytes[0] === 0x01 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00 &&
    ascii(bytes, 40, 4) === ' EMF'
  )
    return 'EMF'
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xd7 && bytes[1] === 0xcd && bytes[2] === 0xc6 && bytes[3] === 0x9a) ||
      (bytes[0] === 0x01 && bytes[1] === 0x00 && bytes[2] === 0x09 && bytes[3] === 0x00))
  )
    return 'WMF'
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x01 &&
    bytes[3] === 0x00
  )
    return 'ICO'
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === '8BPS') return 'PSD'
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === '%PDF-') return 'PDF'
  if (bytes.length >= 5) {
    const head = ascii(bytes, 0, Math.min(bytes.length, 256)).trimStart().toLowerCase()
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'SVG'
  }
  return null
}

/** Returns a human-readable format name from bytes or path/extension. */
export function identifyImageFormat(
  bytes: Uint8Array | null | undefined,
  pathOrExt?: string,
): string {
  const sniffed = bytes && bytes.length > 0 ? sniffMagicFormat(bytes) : null
  if (sniffed) return sniffed
  if (pathOrExt) {
    const dot = pathOrExt.lastIndexOf('.')
    const ext = (dot >= 0 ? pathOrExt.slice(dot + 1) : pathOrExt).trim().toLowerCase()
    if (ext) return EXT_NAMES[ext] ?? ext.toUpperCase()
  }
  return 'unknown'
}

export function uniqueFormats(formats: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const format of formats) {
    if (!format || seen.has(format)) continue
    seen.add(format)
    out.push(format)
  }
  return out
}

export function unreadableFormatMessage(
  formats: readonly string[],
  lang: string,
): { title: string; detail: string } {
  const unique = uniqueFormats(formats)
  const list = unique.join(', ')
  if (lang.startsWith('ko')) {
    return {
      title: '읽을 수 없는 그림 형식',
      detail: `${list} 형식을 읽을 수 없어 그림을 원래대로 두었습니다.`,
    }
  }
  return {
    title: 'Picture format could not be read',
    detail:
      unique.length === 1
        ? `Could not read ${list}. The picture was left as it was.`
        : `Could not read ${list}. Those pictures were left as they were.`,
  }
}
