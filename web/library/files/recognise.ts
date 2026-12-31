import { hasOle2Signature } from '@genoffice/compound-file'
import { strFromU8, unzipSync } from 'fflate'
import type { Format, Locked } from './contract'

export type OfficeFormat = Exclude<Format, 'pdf'>

const MAIN_PARTS = new Map<string, OfficeFormat>([
  ['word/document.xml', 'docx'],
  ['xl/workbook.xml', 'xlsx'],
  ['ppt/presentation.xml', 'pptx'],
])
const [RELATIONSHIPS, TYPES] = ['_rels/.rels', '[Content_Types].xml']
const MOST_BYTES = 1 << 20
const ENTRY_BYTES = 128
export const HAS_PASSWORD = 'The file is protected with a password.'
export const notOpenedBy = (password: string | undefined): Locked =>
  password
    ? {
        status: 'locked',
        password: 'wrong',
        reason: `${HAS_PASSWORD} The one in the request does not open it.`,
      }
    : { status: 'locked', password: 'missing', reason: `${HAS_PASSWORD} The request has none.` }

const WORD = /\sContentType\s*=\s*["'][^"']*(?:wordprocessingml|ms-word)\.[^"']*main\+xml["']/

function formatOf(source: Uint8Array): OfficeFormat | undefined {
  let parts: Record<string, Uint8Array>
  try {
    parts = unzipSync(source, {
      filter: ({ name, originalSize }) =>
        [RELATIONSHIPS, TYPES].includes(name) && originalSize < MOST_BYTES,
    })
  } catch {
    return
  }
  const elementsOf = (part: string, name: string) =>
    strFromU8(parts[part] ?? new Uint8Array()).match(
      new RegExp(`<(?:\\w+:)?${name}\\s[^<>]*>`, 'g'),
    ) ?? []
  const link = elementsOf(RELATIONSHIPS, 'Relationship').find((xml) =>
    /\sType\s*=\s*["'][^"']*\/officeDocument["']/.test(xml),
  )
  const main = /\sTarget\s*=\s*["']\/?([^"']*)["']/.exec(link ?? '')?.[1]
  if (!main) return
  const isWord = elementsOf(TYPES, 'Override').some(
    (xml) => WORD.test(xml) && /\sPartName\s*=\s*["']\/(word\/[^"'/]*)["']/.exec(xml)?.[1] === main,
  )
  return MAIN_PARTS.get(main) ?? (isWord ? 'docx' : undefined)
}

/** The name of a stream is at the start of its entry, and the length of the name 64 bytes after it. */
export function hasStream({ buffer, byteOffset, byteLength }: Uint8Array, name: string): boolean {
  const file = Buffer.from(buffer, byteOffset, byteLength)
  const start = Buffer.from(`${name}\0`, 'utf16le')
  for (let at = file.indexOf(start); at >= 0; at = file.indexOf(start, at + 1))
    if (at % ENTRY_BYTES === 0 && file[at + 64] === start.length) return true
  return false
}

export const isLocked = (source: Uint8Array): boolean =>
  hasOle2Signature(source) && hasStream(source, 'EncryptedPackage')

/** Readers of PDF let other bytes stand before the header. */
const PDF_HEADER_WITHIN = 1024
const ZIP_HEADER = 'PK\x03\x04'
function isPdf({ buffer, byteOffset, byteLength }: Uint8Array): boolean {
  const start = Buffer.from(buffer, byteOffset, Math.min(byteLength, PDF_HEADER_WITHIN))
  return start.includes('%PDF-') && !start.toString('latin1').startsWith(ZIP_HEADER)
}

export function recognise(source: Uint8Array): { format: Format } | { reason: string } {
  if (hasOle2Signature(source))
    return isLocked(source)
      ? { reason: HAS_PASSWORD }
      : { reason: 'The file has an older Office format, such as .doc, .xls or .ppt.' }
  const format = formatOf(source) ?? (isPdf(source) ? 'pdf' : undefined)
  return format
    ? { format }
    : { reason: 'The file was not recognised as a Word, Excel, PowerPoint or PDF file.' }
}
