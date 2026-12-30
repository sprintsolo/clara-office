import { MINIMAL_STYLESHEET_XML } from '@genoffice/xlsx-gateway/gateway/xlsx-default-styles'
import {
  ensureRelationshipNamespace,
  normalizeOoxmlPartPrefix,
} from '@genoffice/xlsx-gateway/gateway/xlsx-namespace'
import {
  addContentTypeOverride,
  appendRelationship,
} from '../../../../../packages/pptx-engine/src/part-registry'
import { escapeXmlText } from '../../../../../packages/pptx-engine/src/xml-utils'
import { PackageArchive, relsPathFor } from '../../../../../packages/pptx-engine/src/zip'
import { packed, relative, setText } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import {
  attrsOf,
  child,
  childOr,
  childrenOf,
  parse,
  root,
  write,
  type XNode,
} from '../../append/xml'
import { partOf } from '../../links'
import { decoded } from '../package'

const LISTS = [
  'fileVersion',
  'fileSharing',
  'workbookPr',
  'workbookProtection',
  'bookViews',
  'sheets',
  'functionGroups',
  'externalReferences',
  'definedNames',
  'calcPr',
  'oleSize',
  'customWorkbookViews',
  'pivotCaches',
  'smartTagPr',
  'smartTagTypes',
  'webPublishing',
  'fileRecoveryPr',
  'webPublishObjects',
  'extLst',
]
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
export const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT = /\bxmlns(?::\w+)?\s*=\s*["']http:\/\/purl\.oclc\.org\/ooxml\//

/** Some files have stray text between the fills, and then the numbers of the ones after it are others. */
const TAG_WITH_TEXT = /(<(?:"[^"]*"|'[^']*'|[^"'>])*>)[^<]*/g

const HAS_A_PREFIX =
  /^\s*(?:<\?[^>]*>\s*)*<([\w.-]+):[^>]*?\sxmlns:\1\s*=\s*["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/

export function plainXml(xml: string): string {
  const plain = normalizeOoxmlPartPrefix(
    xml
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) => escapeXmlText(text)),
  )
  if (HAS_A_PREFIX.test(plain))
    throw new CannotAppend(
      'one of the files writes its names in a way that is not followed here. Save it in Excel before.',
    )
  return plain
}

export type SheetEntry = { name: string; part: string; state?: string }

export class SheetsFile {
  readonly main: string
  readonly workbook: XNode
  private readonly tree: XNode[]

  private constructor(readonly archive: PackageArchive) {
    const [main] = this.linkedAll('officeDocument', '')
    this.main = main ?? 'xl/workbook.xml'
    const xml = ensureRelationshipNamespace(this.text(this.main))
    if (STRICT.test(xml))
      throw new CannotAppend(
        'one of the files is saved as Strict Open XML. Save it as an Excel workbook before.',
      )
    this.tree = parse(xml)
    this.workbook = root(this.tree)
  }
  static open = async (source: Uint8Array) => new SheetsFile(await PackageArchive.open(source))

  text = (part: string) => plainXml(this.archive.readText(part) ?? '')
  linkedAll(type: string, from = this.main): string[] {
    return [...this.archive.readRels(from).values()].flatMap((link) => {
      const part = link.type.endsWith(`/${type}`) ? partOf(from, link) : undefined
      return part !== undefined && this.archive.has(part) ? part : []
    })
  }
  linked = (type: string, from?: string): string | undefined => this.linkedAll(type, from)[0]
  /** The parts that a list numbers, which stand in another order among the relationships. */
  partsOf(list: string): string[] {
    const links = this.archive.readRels(this.main)
    return this.entries(list).map((entry) => {
      const link = links.get(attrsOf(entry)['r:id'] ?? '')
      const part = link && partOf(this.main, link)
      if (part === undefined || !this.archive.has(part))
        throw new CannotAppend(`its list of ${list} names a part that is missing.`)
      return part
    })
  }
  textOf(type: string): string {
    const part = this.linked(type)
    return part === undefined ? '' : this.text(part)
  }
  get styles(): string {
    return (this.textOf('styles') || MINIMAL_STYLESHEET_XML).replace(TAG_WITH_TEXT, '$1')
  }

  entries = (list: string): XNode[] => childrenOf(child(this.workbook, list) ?? {})
  element = (name: string): XNode => childOr(this.workbook, name, LISTS)
  add(list: string, ...entries: XNode[]): void {
    if (entries.length) childrenOf(this.element(list)).push(...entries)
  }
  get sheets(): SheetEntry[] {
    const links = this.archive.readRels(this.main)
    return this.entries('sheets').map((sheet) => {
      const { name = '', state, 'r:id': id = '' } = attrsOf(sheet)
      const link = links.get(id)
      return { name: decoded(name), part: (link && partOf(this.main, link)) ?? '', state }
    })
  }
  get definedNames(): XNode[] {
    return this.entries('definedNames')
  }

  write(part: string, xml: string): void {
    setText(this.archive, part, xml)
  }
  link(type: string, part: string): string {
    const path = relsPathFor(this.main)
    const links = this.archive.readText(path)!
    if (!links.includes('</Relationships>')) this.write(path, plainXml(links))
    return appendRelationship(this.archive, this.main, type, relative(this.main, part))
  }
  writeOnly(kind: 'styles' | 'sharedStrings' | 'sheetMetadata' | 'theme', xml: string): void {
    const known = this.linked(kind)
    if (known !== undefined) return this.write(known, xml)
    const part = `xl/${kind === 'sheetMetadata' ? 'metadata' : kind}.xml`
    this.write(part, xml)
    addContentTypeOverride(this.archive, part, `${TYPE}.${kind}+xml`)
    this.link(`${OFFICE}/${kind}`, part)
  }
  drop(part: string): void {
    this.archive.entries.delete(part)
    const path = relsPathFor(this.main)
    const gone = [...this.archive.readRels(this.main).values()].filter(
      (link) => partOf(this.main, link) === part,
    )
    for (const { id } of gone)
      this.write(
        path,
        this.archive
          .readText(path)!
          .replace(
            new RegExp(
              `<(?:\\w+:)?Relationship\\b[^>]*\\sId=["']${id}["'][^>]*?(?:/>|>\\s*</(?:\\w+:)?Relationship>)`,
            ),
            '',
          ),
      )
    const types = '[Content_Types].xml'
    this.write(
      types,
      this.archive
        .readText(types)!
        .replace(/<(?:\w+:)?Override\b[^>]*?\/>/g, (tag) =>
          tag.toLowerCase().includes(`"/${part.toLowerCase()}"`) ? '' : tag,
        ),
    )
  }

  async save(): Promise<Uint8Array> {
    this.write(this.main, write(this.tree))
    return packed(this.archive)
  }
}
