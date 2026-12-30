import { hasOle2Signature } from '@genoffice/compound-file'
import { strFromU8, unzipSync } from 'fflate'
import type { Format } from './contract'

const MAIN_PARTS = new Map<string, Format>([
  ['word/document.xml', 'docx'],
  ['xl/workbook.xml', 'xlsx'],
  ['ppt/presentation.xml', 'pptx'],
])
const [RELATIONSHIPS, TYPES] = ['_rels/.rels', '[Content_Types].xml']
const MOST_BYTES = 1 << 20
const ENCRYPTED = Buffer.from('EncryptedPackage', 'utf16le')

const WORD = /\sContentType\s*=\s*["'][^"']*(?:wordprocessingml|ms-word)\.[^"']*main\+xml["']/

function formatOf(source: Uint8Array): Format | undefined {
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

export function recognise(source: Uint8Array): { format: Format } | { reason: string } {
  if (hasOle2Signature(source))
    return Buffer.from(source.buffer, source.byteOffset, source.byteLength).includes(ENCRYPTED)
      ? { reason: 'The file is protected with a password.' }
      : { reason: 'The file has an older Office format, such as .doc, .xls or .ppt.' }
  const format = formatOf(source)
  return format
    ? { format }
    : { reason: 'The file was not recognised as a Word, Excel or PowerPoint file.' }
}
