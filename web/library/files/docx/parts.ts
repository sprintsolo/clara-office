import {
  parseRels,
  resolveMainDocumentPath,
  resolveRelationshipTargetPath,
} from '../../../../packages/docx-engine/src/parse-package'
import { loadDocxZip } from '../../../../packages/docx-engine/src/zip-load'
import type { OpenDocument } from '../../../../packages/cli/src/formats/docx'
import { brokenLinks } from '../links'
import { bookOf, type Book } from '../workbook'

type Link = { id: string; target: string; targetMode?: string }
export type Parts = {
  main: string
  bytes: ReadonlyMap<string, Uint8Array>
  links: ReadonlyMap<string, ReadonlyMap<string, Link>>
}

export const NOTE_PARTS: Readonly<Record<'footnote' | 'endnote', string>> = {
  footnote: 'word/footnotes.xml',
  endnote: 'word/endnotes.xml',
}
export const COMMENTS_PART = 'word/comments.xml'
const LINKS = /^(.*?)_rels\/([^/]+)\.rels$/
const STORIES = /^word\/(?:document\d*|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/
const NONE: ReadonlyMap<string, Link> = new Map()

/** The parts of a file, with the names and the prefixes that GenOffice reads and writes. */
export async function partsOf(file: Uint8Array): Promise<Parts> {
  const zip = await loadDocxZip(file)
  const bytes = new Map<string, Uint8Array>()
  const links = new Map<string, ReadonlyMap<string, Link>>()
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    bytes.set(name, await entry.async('uint8array'))
    const [, folder, of] = LINKS.exec(name) ?? []
    if (of === undefined) continue
    const found = [...(await parseRels(zip, name))].map(([id, { target, targetMode }]) => ({
      id,
      target,
      ...(targetMode && { targetMode }),
    }))
    links.set(folder! + of, new Map(found.map((link) => [link.id, link])))
  }
  return { main: (await resolveMainDocumentPath(zip))!, bytes, links }
}

export const isSame = (one: Uint8Array, other: Uint8Array | undefined) =>
  !!other && !Buffer.compare(one, other)

const decoder = new TextDecoder()
export const textOf = ({ bytes }: Parts, name: string) => {
  const found = bytes.get(name)
  return found && decoder.decode(found)
}

export const partLinkedAs = ({ main, links }: Parts, id: string): string | undefined => {
  const link = links.get(main)?.get(id)
  return (link && resolveRelationshipTargetPath(main, link.target)) ?? undefined
}

const isLinked = ({ links }: Parts, name: string) =>
  [...links].some(([from, all]) =>
    [...all.values()].some(
      ({ target, targetMode }) =>
        targetMode !== 'External' && resolveRelationshipTargetPath(from, target) === name,
    ),
  )
/** GenOffice leaves out a picture or a chart that the text does not hold any more. */
export const isLeftOut = (parts: Parts, name: string) =>
  /^word\/(?!theme\/)\w+\//.test(name) && !parts.bytes.has(name) && !isLinked(parts, name)

export function workbookOf(parts: Parts, chart: string): Book | undefined {
  const [, id] = /<c:externalData\b[^>]*\br:id="([^"]+)"/.exec(textOf(parts, chart) ?? '') ?? []
  const link = parts.links.get(chart)?.get(id!)
  if (!link || link.targetMode === 'External' || !/\.xls[xm]$/.test(link.target)) return
  const bytes = parts.bytes.get(resolveRelationshipTargetPath(chart, link.target)!)
  return bytes && bookOf(bytes)
}

export const brokenIn = (parts: Parts) =>
  brokenLinks(
    {
      names: parts.bytes.keys(),
      has: (name) => parts.bytes.has(name),
      textOf: (name) => textOf(parts, name),
      linksOf: (name) => parts.links.get(name) ?? NONE,
    },
    { test: (name) => name === parts.main || STORIES.test(name) },
  )

const PROPERTY_GROUPS = ['core', 'app', 'custom'] as const
export type Properties = Record<(typeof PROPERTY_GROUPS)[number], Record<string, string>>

export function propertiesOf({ parsed: { properties }, side }: OpenDocument): Properties {
  const { clear, ...changes } = side.properties ?? {}
  return Object.fromEntries(
    PROPERTY_GROUPS.map((group) => [
      group,
      Object.fromEntries(
        Object.entries({ ...(!clear && properties[group]), ...changes[group] }).flatMap(
          ([key, value]) => (value === null ? [] : [[key, `${value}`]]),
        ),
      ),
    ]),
  ) as Properties
}

export const partsEditedAsXml = ({ side }: OpenDocument): Map<string, string> =>
  new Map([
    ...[...side.revisionPartsDirty].map((part) => [part, side.revisionParts!.get(part)!] as const),
    ...(side.commentsXmlDirty ? [[COMMENTS_PART, side.commentsXml!] as const] : []),
  ])
