import {
  headerFooterState,
  listComments,
  listFields,
  listNotes,
  listRevisions,
  listStyles,
  type OpenDocument,
} from '../../../../packages/cli/src/formats/docx'
import { listSections } from '../../../../packages/cli/src/formats/docx-sections'
import { hfFromPart } from '../../../../apps/docs/src/renderer/doc-state'
import { HOLDS_ONE_PARAGRAPH } from '../../../../apps/docs/src/renderer/editor/control-ends'
import {
  resolveCtxOf,
  resolveParagraphPropsXml,
} from '../../../../packages/docx-engine/src/resolve-props'
import { applyRevisionResolutions } from '../../../../packages/docx-engine/src/revision-xml'
import { sdtMeta, sdtRanges } from '../../../../packages/docx-engine/src/parse-sdt'
import { readSections } from '../../../../packages/docx-engine/src/section'
import { decodeXmlText } from '../../../../packages/docx-engine/src/zotero-doc-props'
import type { Edit, Place } from '../contract'
import type { Problem } from '../editing'
import { onlyEdit, type Entry } from '../follow'
import { shortOf, sumOf } from '../holdings'
import { newlyBroken } from '../links'
import { written } from '../rules'
import { lostFromBook, numberMissingFromBook } from '../workbook'
import type { EditRule } from './edits'
import { difference, shownOf } from './difference'
import { scrubberFor } from './scrubbed'
import { cellsIn, holdingsInWords, holdingsOf } from './holdings'
import {
  brokenIn,
  COMMENTS_PART,
  isLeftOut,
  isSame,
  NOTE_PARTS,
  partLinkedAs,
  partsEditedAsXml,
  propertiesOf,
  textOf,
  workbookOf,
  type Parts,
} from './parts'
import {
  childrenOf,
  controlsAround,
  isPicture,
  picturesOf,
  type Block,
  type HeaderOf,
  type Node,
  type Places,
} from './places'
import { isCellSettled, withoutSettled } from './settled'

export type Saved = { doc: OpenDocument; parts: Parts }
type Checked = {
  edited: OpenDocument
  source: Parts
  saved: Saved
  places: Places
  edits: readonly Edit[]
  rules: readonly EditRule[]
}

const editsIn = (rules: readonly EditRule[]) => Object.keys(rules).map(Number)

const xmlOf = ({ parsed }: OpenDocument, node: Node | undefined) =>
  parsed.blocks[node?.attrs.docxIndex as number]?.originalXml ?? ''

const inPlaceOf = (block: Block): readonly Block[] =>
  block.replacedBy?.flatMap(inPlaceOf) ?? [block]
const placeOf = ({ first }: Block): Place[] => (first === undefined ? [] : [{ block: first }])

const one = (kind: string) => `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}`

const bordersInside = (table: string) =>
  cellsIn(table).reduce((sum, { xml }) => sum + xml.split('<w:tblBorders>').length - 1, 0)

const isLeft = ({ removedBy }: Entry) => removedBy === undefined

/** GenOffice can keep the control that was to go and lose the one that was to stay. */
const controlsIn = (xml: string) => xml.match(/<w:sdtPr>[\s\S]*?<\/w:sdtPr>/g) ?? []
const cellsOf = ({ settled, firstXml = '' }: Block) => cellsIn(withoutSettled(settled, firstXml))
const cellsLeftOf = (block: Block) =>
  cellsOf(block).flatMap((cell) => {
    const { rows, cols } = block.table!
    const rowLeft = rows.first.slice(cell.row, cell.row + cell.height).find(isLeft)
    const colLeft = cols.first.slice(cell.gridCol, cell.gridCol + cell.span).find(isLeft)
    return rowLeft && colLeft ? [{ ...cell, rowLeft, colLeft }] : []
  })
const cellsHeldBy = (block: Block) =>
  block.reshapedBy === undefined
    ? cellsLeftOf(block)
    : cellsOf(block).filter((cell) => !isCellSettled(block.settled, cell))

function lostFromRemainingCells(
  block: Block,
  xmlNow: string,
  gone: ReadonlySet<string>,
): string | undefined {
  const { rows, cols } = block.table!
  const now = cellsIn(xmlNow)
  const cellNow = ({ rowLeft, colLeft }: ReturnType<typeof cellsLeftOf>[number]) => {
    const [row, col] = [rows.now.indexOf(rowLeft), cols.now.indexOf(colLeft)]
    return now.find(
      (cell) =>
        cell.row <= row &&
        row < cell.row + cell.height &&
        cell.gridCol <= col &&
        col < cell.gridCol + cell.span,
    )
  }
  for (const [found, cells] of Map.groupBy(cellsLeftOf(block), cellNow)) {
    const had = cells.map(({ xml }) => holdingsInWords(xml, gone))
    const kind = shortOf(sumOf(had), found ? holdingsInWords(found.xml) : {})
    if (!kind) continue
    const { row, gridCol } = cells[had.findIndex((each) => each[kind])]!
    return `${one(kind)} in row ${row}, column ${gridCol}`
  }
}

/** Text that takes the place of a block has its pictures at the most: GenOffice puts nothing else into it. */
function picturesDeletedFrom({ firstNode, removedBy, pictures, lossOrdered, settled }: Block) {
  const isOrdered = !firstNode && (lossOrdered || settled.size)
  const deleted = pictures.first.filter((each) => removedBy !== undefined || !isLeft(each))
  const amount = isOrdered ? deleted.length : 0
  return { picture: amount, drawing: amount }
}

function lostFrom({ edited, saved, source, places, rules }: Checked): Problem | undefined {
  const lost = (what: string, of: string, by: number | undefined, at: Place[]): Problem => ({
    reason:
      `The new file has lost ${what} of ${of}, and no edit was there to take it away.` +
      (by === undefined ? '' : ` It went with ${places.nameOf(by)}.`),
    edit: by ?? null,
    places: at,
  })
  const isOrdered = (by: number) => !!rules[by]!.deletes
  const gone = new Set(
    places.keptGone().flatMap(({ part, id, by }) => (isOrdered(by) ? [`${part} ${id}`] : [])),
  )
  const nodes = childrenOf(saved.doc.editor.state.doc)
  const xmlNow = (block: Block) => alone(saved.doc, nodes[places.now.indexOf(block)])
  for (const together of places.replacedTogether()) {
    const now = inPlaceOf(together[0]!)
    const [block] = together
    if (together.some(({ lossOrdered }) => lossOrdered === 'anything')) continue
    const isInPlace = now.includes(block!)
    const hasFewerCells = ({ table, lossOrdered, settled }: Block) =>
      !!table && (!!lossOrdered || !!settled.size)
    const isByCell = isInPlace && !!block!.table && block!.reshapedBy === undefined
    if (isByCell) {
      const found = lostFromRemainingCells(block!, xmlNow(block!), gone)
      const [by, another] = places.editsOf(block!)
      if (found)
        return lost(
          found,
          `block ${block!.first}`,
          another === undefined ? by : undefined,
          placeOf(block!),
        )
    }
    if (isInPlace && bordersInside(xmlNow(block!)) > bordersInside(block!.firstXml ?? ''))
      return {
        reason: `A table inside a cell of block ${block!.first} has got borders, and no edit asks for them.`,
        edit: onlyEdit(places.editsOf(block!), places.nameOf).edit,
        places: placeOf(block!),
      }
    if (isByCell) continue
    const held = (xml: string, gone?: ReadonlySet<string>) =>
      isInPlace ? holdingsInWords(xml, gone) : holdingsOf(xml, gone)
    const had = together.flatMap((each) =>
      hasFewerCells(each)
        ? cellsHeldBy(each).map(({ xml }) => xml)
        : [withoutSettled(each.settled, alone(edited, each.firstNode))],
    )
    const has = now.map(xmlNow)
    const before = sumOf(had.map((xml) => held(xml, gone)))
    const deleted = now.map(picturesDeletedFrom)
    const kind =
      shortOf(before, sumOf([...has.map((xml) => held(xml)), ...deleted])) ??
      (isInPlace && had.flatMap(controlsIn).some((control) => !has.join('').includes(control))
        ? 'content control'
        : undefined)
    const [by = block!.removedBy, another] = places.editsOf(block!)
    if (kind)
      return lost(
        one(kind),
        `block ${block!.first}`,
        another === undefined ? by : block!.removedBy,
        together.flatMap(placeOf),
      )
  }
  for (const { part, id, by } of places.keptGone())
    if (!isOrdered(by)) return lost(`the text`, `${part} ${id}`, by, [{ part, id }])
  for (const { what, by, place } of places.leftBehind())
    if (!isOrdered(by)) return lost(what, 'the document', by, [place])
  const partsOfHeaders = places.headersAsked().map(({ edit, header }) => ({
    edit,
    part: ownOrInheritedPart({ doc: edited, parts: source }, header, header.sectionInFile),
  }))
  const isOrderedIn = (part: string, by: number) =>
    isOrdered(by) &&
    (places.hasWrittenIn(by, part) ||
      partsOfHeaders.some((each) => each.edit === by && each.part === part))
  for (const part of source.bytes.keys()) {
    if (!/^word\/(?:header|footer|footnotes|endnotes|comments)\d*\.xml$/.test(part)) continue
    if (rules.some((_, by) => isOrderedIn(part, by))) continue
    const kind = shortOf(
      holdingsOf(textOf(source, part)!, gone),
      holdingsOf(textOf(saved.parts, part) ?? ''),
    )
    if (kind) return lost(one(kind), part, undefined, [{ part }])
  }
}

type Shown = Record<string, unknown>

const VIEWS = [
  'header',
  'footer',
  'headerFirst',
  'footerFirst',
  'headerEven',
  'footerEven',
] as const

function headerIn(view: (typeof VIEWS)[number]): Pick<HeaderOf, 'kind' | 'view'> {
  const [, kind, of = 'default'] = /^(header|footer)(First|Even)?$/.exec(view)!
  return { kind, view: of.toLowerCase() } as Pick<HeaderOf, 'kind' | 'view'>
}

/** GenOffice fits a picture without "scale" to the page only when it saves. */
function watermarkOf(doc: OpenDocument): Shown {
  const { watermark } = headerFooterState(doc)
  const asked = doc.side.watermark
  const isFitted = asked && 'image' in asked && asked.scale === undefined
  return isFitted ? { ...watermark, widthPt: undefined, heightPt: undefined } : watermark
}

type Headers = Record<(typeof VIEWS)[number], string | null>

const sectionsOf = (doc: OpenDocument) =>
  listSections(doc).map((section, at, { length }) => ({
    ...section,
    titlePg: at === length - 1 && doc.side.titlePgDirty ? doc.side.titlePg : section.titlePg,
  }))

/** GenOffice gives the header of the first page only where the file has one shown already. */
function firstPageOf(doc: OpenDocument, kind: HeaderOf['kind'], section: number): string | null {
  const { hfText } = doc.mods
  const asked = [...doc.side.hfSection.values()]
  for (const { lastBlockIndex, headerRefs, footerRefs } of readSections(doc.parsed)
    .slice(0, section + 1)
    .toReversed()) {
    const refs = kind === 'header' ? headerRefs : footerRefs
    const own = asked.find(
      (edit) =>
        edit.lastBlockIndex === lastBlockIndex && edit.kind === kind && edit.variant === 'first',
    )
    const shown = own ? own.hf : hfFromPart(doc.parsed.hfParts?.[refs.first!])
    if (own || refs.first !== undefined) return shown && hfText.hfEditText(shown)
  }
  return null
}

function headersOf(doc: OpenDocument): Headers[] {
  const { sections, headerFirst, footerFirst } = headerFooterState(doc)
  const inFile = readSections(doc.parsed)
  const last = sections.length - 1
  return sections.map((section, at) => {
    const isLast = at === last && doc.side.titlePg
    const all = {
      ...section,
      headerFirst: isLast ? headerFirst : firstPageOf(doc, 'header', at),
      footerFirst: isLast ? footerFirst : firstPageOf(doc, 'footer', at),
    }
    return Object.fromEntries(
      VIEWS.map((view) => {
        const { kind, view: of } = headerIn(view)
        const refs = `${kind}Refs` as const
        const isOnlyInLast =
          at < last &&
          doc.side.hfDirty.has(view) &&
          !inFile.some((each) => each[refs][of]) &&
          ![...doc.side.hfSection.values()].some((edit) => edit.kind === kind)
        return [view, isOnlyInLast ? null : (all[view] ?? '').replace(/^\n+|\n+$/g, '') || null]
      }),
    ) as Headers
  })
}

const PERSONAL = ['creator', 'lastModifiedBy', 'manager', 'company']

const HEADERS = /<w:(?:headerReference|footerReference|titlePg)\b[^>]*>/g
/** The first block of a content control has the start of it in its XML, and the last one the end. */
const alone = (doc: OpenDocument, node: Node | undefined) =>
  controlsAround(doc, node)
    .reduce(
      (xml, { openXml, closeXml }) => {
        const open = xml.startsWith(openXml) ? openXml.length : 0
        return xml.slice(open, xml.length - (xml.endsWith(closeXml) ? closeXml.length : 0))
      },
      xmlOf(doc, node),
    )
    .replace(HEADERS, '')

const readBack = (
  doc: OpenDocument,
  isPatched: (part: string) => boolean,
  settledOnSave: ReadonlySet<number>,
) => ({
  comment: listComments(doc).map(({ initials: _initials, ...comment }) => comment),
  note: listNotes(doc).filter(({ kind }) => !isPatched(NOTE_PARTS[kind])),
  'tracked change': listRevisions(doc).map(({ change, ...revision }) => ({
    ...revision,
    change: change?.replace(/(^|; )font: [^;]*/, ''),
  })),
  field: listFields(doc).filter(({ blockIndex }) => !settledOnSave.has(blockIndex)),
  style: Object.fromEntries(
    listStyles(doc).map(({ inUse: _inUse, pending: _pending, ...style }) => [style.styleId, style]),
  ),
  section: sectionsOf(doc),
  watermark: watermarkOf(doc),
})

/** GenOffice counts the revision up and notes the time when it saves. */
const COUNTED_ON_SAVE = ['revision', 'modified']

/** GenOffice writes a value for a property that the file has in the type and the form of the file. */
const FORMS: Readonly<Record<string, (value: string) => string>> = {
  bool: (value) => `${/^(?:1|true)$/i.test(value.trim())}`,
  filetime: (value) =>
    `${Date.parse(/T(?!.*(?:Z|[+-]\d\d:\d\d)$)/.test(value) ? `${value}Z` : value)}`,
}
function propertiesShown(doc: OpenDocument, edited: OpenDocument, saved: OpenDocument): Shown {
  const { removePersonalInfo, properties } = edited.parsed
  const asked = edited.side.properties
  const { core, app, custom } = propertiesOf(doc)
  const isCompared = (group: 'core' | 'app', key: string) =>
    asked?.[group]?.[key] !== undefined ||
    !(
      (removePersonalInfo && PERSONAL.includes(key)) ||
      (group === 'core' && COUNTED_ON_SAVE.includes(key))
    )
  const only = (group: 'core' | 'app', all: Record<string, string>) =>
    Object.fromEntries(Object.entries(all).filter(([key]) => isCompared(group, key)))
  const typed = Object.entries(custom).map(([key, value]) => {
    const type =
      properties.customTypes[key] === saved.parsed.properties.customTypes[key]
        ? properties.customTypes[key]
        : undefined
    const form = FORMS[type === 'date' ? 'filetime' : (type ?? '')]
    return [key, form ? form(value) : value]
  })
  return { core: only('core', core), app: only('app', app), custom: Object.fromEntries(typed) }
}

const PIECES: Readonly<Record<string, RegExp>> = {
  'word/styles.xml':
    /<w:style\b(?:[^>]*\/>|[\s\S]*?<\/w:style>)|<w:docDefaults>[\s\S]*?<\/w:docDefaults>/g,
  'word/numbering.xml':
    /<w:abstractNum\b[\s\S]*?<\/w:abstractNum>|<w:num\b(?:[^>]*\/>|[\s\S]*?<\/w:num>)/g,
}

/** GenOffice opens a paragraph with a number of a caption as one piece, which no edit takes. */
const isFieldNow = (edited: Node, saved: Node) =>
  edited.isTextblock && saved.type.name === 'docProtected' && !!saved.attrs.fieldDisplay
/** GenOffice opens a paragraph that holds only a picture as the picture. */
const isPictureNow = (edited: Node, saved: Node) =>
  edited.isTextblock &&
  childrenOf(edited).every(({ type }) => type.name === 'docInlineImage') &&
  isPicture(saved)
/** A style with a numbering makes an item of a list of its paragraph once the file is read again. */
const isNumberedNow = (edited: Node, saved: Node, xml: string) =>
  ['docParagraph', 'docHeading'].includes(edited.type.name) &&
  saved.type.name === 'docListItem' &&
  !/<w:numPr\b/.test(xml)
function numbered(node: Node): Shown {
  const { attrs, ...shown } = shownOf(node) as Shown & { attrs: Shown }
  const { level: _level, outlineOnly: _outlineOnly, ...rest } = attrs
  return { ...shown, type: 'docListItem', attrs: rest }
}
/** GenOffice reads its own formula with another spelling. */
const isNewFormula = ({ attrs }: Node) => !!attrs.formulaDisplay && typeof attrs.genXml === 'string'
const formulaIn = (xml: string): Shown => ({
  formula: /<m:oMath>[\s\S]*<\/m:oMath>/.exec(xml)?.[0] ?? null,
})
/** GenOffice settles the changes in a piece that it does not edit only when it saves, in the XML of the file. */
function settledXml(doc: OpenDocument, { firstNode, node }: Block): string | undefined {
  const steps = node.attrs.revisionResolutions as string | null
  return steps ? applyRevisionResolutions(alone(doc, firstNode), JSON.parse(steps)) : undefined
}
const pictureShown = (node: Node): Shown => ({
  pictures: picturesOf(node).map(({ widthPx, heightPx, altText }) => ({
    widthPx,
    heightPx,
    altText,
  })),
})
const textWithField = ({ attrs, textContent }: Node): Shown => ({
  styleId: attrs.styleId,
  text: textContent,
})
const textWithFieldIn = ({ attrs }: Node, xml: string): Shown => ({
  styleId: attrs.styleId,
  text: [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)|<w:tab\/>/g)]
    .map(([, text]) => (text === undefined ? '\t' : decodeXmlText(text)))
    .join(''),
})

const ALWAYS_WRITTEN = /\.rels$|^\[Content_Types\]\.xml$|^docProps\/core\.xml$/

function notAsEdited(checked: Checked): Problem | undefined {
  const { edited, source, saved, places, rules, edits } = checked
  const missed = (reason: string, by: readonly number[], at: Place[] = []): Problem => {
    const { edit, names } = onlyEdit(by, places.nameOf)
    return { reason: reason + names, edit, places: at }
  }
  const byPart = (part: string) =>
    rules.flatMap(({ parts }, edit) => (parts?.test(part) ? [edit] : []))

  const isInPart = (edit: number) =>
    [...saved.parts.bytes].some(
      ([part, bytes]) => rules[edit]!.parts?.test(part) && !isSame(bytes, source.bytes.get(part)),
    )

  const scrubbed = scrubberFor(edited)
  const nodes = childrenOf(saved.doc.editor.state.doc)
  const last = nodes.at(-1)!
  const isAdded =
    nodes.length === places.now.length + 1 &&
    nodes.at(-2)!.type.name === 'docTable' &&
    !last.childCount &&
    last.attrs.docxIndex === null
  if (nodes.length !== places.now.length && !isAdded)
    return missed(
      `The new file was read again, and has ${nodes.length} blocks. The edits left ${places.now.length}.`,
      [],
    )
  const hasWidths = (block: Block) =>
    places
      .editsOf(block)
      .some((edit) => edits[edit]!.op === 'setTableCellFormat' && edits[edit]!.width !== undefined)
  for (const [at, block] of places.now.entries()) {
    const node = nodes[at]!
    const isAsItWas = block.firstXml !== undefined && xmlOf(saved.doc, node) === block.firstXml
    if (isAsItWas && !places.hasChanged(block)) continue
    const settled = settledXml(edited, block)
    const [was, is] = settled
      ? [{ xml: settled }, { xml: alone(saved.doc, node) }]
      : isFieldNow(block.node, node)
        ? [textWithField(block.node), textWithFieldIn(node, xmlOf(saved.doc, node))]
        : isPictureNow(block.node, node)
          ? [pictureShown(block.node), pictureShown(node)]
          : isNewFormula(block.node)
            ? [formulaIn(block.node.attrs.genXml as string), formulaIn(xmlOf(saved.doc, node))]
            : isNumberedNow(block.node, node, xmlOf(saved.doc, node))
              ? [numbered(block.node), numbered(node)]
              : [shownOf(block.node, hasWidths(block)), shownOf(node, hasWidths(block))]
    const found = difference(scrubbed(was), scrubbed(is), '')
    if (found)
      return missed(
        `Block ${at} was read again, and ${found}.`,
        places.editsOf(block),
        placeOf(block),
      )
    if (isAsItWas && !places.editsOf(block).some(isInPart))
      return missed(
        `What was edited in block ${at} is not in the new file.`,
        places.editsOf(block),
        placeOf(block),
      )
    if (
      block.firstXml !== undefined &&
      !places.isTouched(block) &&
      scrubbed(alone(edited, block.firstNode)) !== scrubbed(alone(saved.doc, node))
    )
      return missed(
        `No edit was there to change block ${at}, and it is not as it was.`,
        places.editsOf(block),
        placeOf(block),
      )
  }
  const patched = partsEditedAsXml(edited)
  for (const [part, xml] of patched)
    if (scrubbed(textOf(saved.parts, part)) !== scrubbed(xml))
      return missed(`What was edited in ${part} is not in the new file.`, byPart(part), [{ part }])
  const { side } = edited
  const isOnlyPatched = (part: string) =>
    patched.has(part) &&
    !(part === COMMENTS_PART
      ? side.commentsDirty
      : Object.values(NOTE_PARTS).includes(part)
        ? side.notesDirty
        : side.hfDirty.size || side.hfSection.size || side.watermark !== undefined)
  const settledOnSave = new Set(
    places.now.flatMap((block, at) => (settledXml(edited, block) === undefined ? [] : [at])),
  )
  const [then, now] = [edited, saved.doc].map((doc) =>
    readBack(doc, isOnlyPatched, settledOnSave),
  ) as [ReturnType<typeof readBack>, ReturnType<typeof readBack>]
  for (const kind of Object.keys(then) as (keyof typeof then)[]) {
    if (kind === 'comment' && isOnlyPatched(COMMENTS_PART)) continue
    const found = difference(scrubbed(then[kind]), scrubbed(now[kind]), '')
    if (found) return missed(`Every ${kind} was read again, and ${found}.`, [])
  }
  const [headersThen, headersNow] = [headersOf(edited), headersOf(saved.doc)]
  const known = places.sectionsStillInFile()
  for (const [index, now] of known)
    for (const view of VIEWS) {
      if (/First$/.test(view) && !then.section[now]!.titlePg) continue
      const part = ownOrInheritedPart({ doc: edited, parts: source }, headerIn(view), index)
      if (part && isOnlyPatched(part)) continue
      const found = difference(
        headersThen[index]![view],
        headersNow[now]![view],
        `the ${view} of section ${now}`,
      )
      if (found) return missed(`The new file was read again, and ${found}.`, [])
    }
  for (const { edit, header, section, goesOnIn } of places.headersAsked()) {
    const part = ownOrInheritedPart(saved, header, section)
    if (section >= 0 && goesOnIn >= 0 && part !== ownOrInheritedPart(saved, header, goesOnIn))
      return missed(
        `Section ${section} does not have the ${header.kind} of section ${goesOnIn}: GenOffice gives a new ${header.kind} only to what is behind the break. Set the ${header.kind} and save, and break the section in the new file.`,
        [edit],
        [],
      )
    const other = places
      .newSections()
      .find((each) => each !== section && ownOrInheritedPart(saved, header, each) === part)
    if (other !== undefined && part !== undefined && source.bytes.has(part))
      return missed(
        `Section ${other} has the same ${header.kind} as section ${section}, and GenOffice changed both. Set the ${header.kind} first and break the section after it, or break it with an edit of its own.`,
        [edit],
        [{ part }],
      )
  }
  const asked = edits.flatMap(({ op, spaceBefore }, edit) =>
    op === 'setParagraphFormat' && spaceBefore === 0 ? places.blocksOf(edit) : [],
  )
  for (const block of asked) {
    const at = places.now.indexOf(block)
    const { before } = resolveParagraphPropsXml(
      xmlOf(saved.doc, nodes[at]),
      resolveCtxOf(saved.doc.parsed),
    ).spacing
    if (at >= 0 && before)
      return missed(
        `The space before block ${at} was to be 0, and GenOffice leaves it to the style, which has ${before}.`,
        places.editsOf(block),
        placeOf(block),
      )
  }
  const properties = difference(
    propertiesShown(edited, edited, saved.doc),
    propertiesShown(saved.doc, edited, saved.doc),
    '',
  )
  if (properties) return missed(`The properties were read again, and ${properties}.`, [])

  const main = source.main
  for (const [part, bytes] of source.bytes) {
    const now = saved.parts.bytes.get(part)
    if (isSame(bytes, now)) continue
    if (part === main || ALWAYS_WRITTEN.test(part) || byPart(part).length) continue
    if (isLeftOut(saved.parts, part)) continue
    if (edited.parsed.removePersonalInfo && /^(?:docProps\/app|word\/people)\.xml$/.test(part))
      continue
    if (now && /^word\/.*\.xml$/.test(part)) {
      if (scrubbed(textOf(source, part)) === scrubbed(textOf(saved.parts, part))) continue
    }
    return missed(
      `No edit was there to change ${part}, and it is ${now ? 'not as it was' : 'not in the new file'}.`,
      [],
      [{ part }],
    )
  }
  const defined = new Set(edits.map(({ op, styleId }) => op === 'define_style' && styleId))
  for (const [part, pieces] of Object.entries(PIECES)) {
    const now = textOf(saved.parts, part) ?? ''
    const gone = textOf(source, part)
      ?.match(pieces)
      ?.find(
        (piece) =>
          !now.includes(piece) && !defined.has(/w:styleId="([^"]*)"/.exec(piece)?.[1] ?? ''),
      )
    if (gone)
      return missed(
        `No edit was there to change this in ${part}, and it is not as it was: ${gone.slice(0, 120)}`,
        [],
        [{ part }],
      )
  }
  for (const part of saved.parts.bytes.keys())
    if (!source.bytes.has(part) && !ALWAYS_WRITTEN.test(part) && !byPart(part).length)
      return missed(`The new file has a part that no edit made: ${part}.`, [])
  const [unseen] = editsIn(rules).filter((edit) => !places.touchedBy(edit) && !isInPart(edit))
  if (unseen !== undefined)
    return missed(`${places.nameOf(unseen)} changed nothing in the new file.`, [unseen])
}

type Control = ReturnType<typeof controlsAround>[number]
const named = ({ tag, alias, lock }: Partial<Control>) =>
  [tag, alias, lock === 'none' ? '' : lock].map((each) => each?.trim() ?? '').join('|')

function controlProblem({ edited, saved, places, edits }: Checked): Problem | undefined {
  const nodes = childrenOf(saved.doc.editor.state.doc)
  for (const together of places.replacedTogether()) {
    if (together.some(({ lossOrdered }) => lossOrdered === 'anything')) continue
    const now = inPlaceOf(together[0]!).filter((block) => places.now.includes(block))
    if (!now.length) continue
    const asked = new Set(
      together.flatMap(({ firstNode }) => controlsAround(edited, firstNode)).map(named),
    )
    const by = [...new Set([...together, ...now].flatMap(places.editsOf))].sort((a, b) => a - b)
    for (const edit of by) {
      const { op, tag, title, lock } = edits[edit] as Edit & Record<string, string>
      if (op === 'wrap_content_control') asked.add(named({ tag, alias: title, lock }))
      if (op === 'unwrap_content_control')
        for (const each of asked) if (each.startsWith(`${tag!.trim()}|`)) asked.delete(each)
    }
    const found = new Set(
      now
        .flatMap((block) => controlsAround(saved.doc, nodes[places.now.indexOf(block)]))
        .map(named),
    )
    const lost = [...asked].find((each) => !found.has(each))
    const left = [...found].find((each) => !asked.has(each))
    if (lost === undefined && left === undefined) continue
    const { edit, names } = onlyEdit(by, places.nameOf)
    const [tag, title] = (lost ?? left)!.split('|')
    const isLost = lost === undefined ? 'has' : 'does not have'
    return {
      reason: `The new file ${isLost} the content control ${written(tag || title)} around block ${together[0]!.first}, and no edit asks for that.${names}`,
      edit,
      places: together.flatMap(placeOf),
    }
  }
}

function outsideOfControl({ edited, saved, places, edits }: Checked): Problem | undefined {
  const nodes = childrenOf(saved.doc.editor.state.doc)
  const isTakenAway = (tag: string, from: number) =>
    edits.some(
      (edit, at) =>
        at >= from && edit.op === 'unwrap_content_control' && `${edit.tag}`.trim() === tag,
    )
  const wraps = edits.flatMap(({ op, tag, title: alias, lock }, by) => {
    const control = { tag, alias, lock } as Partial<Control>
    const isLeft = op === 'wrap_content_control' && !isTakenAway(`${tag ?? ''}`.trim(), by)
    return isLeft ? [{ control, by, was: `edit ${by}` }] : []
  })
  const startOf = ({ openBlock, openOffset }: Control) => `${openBlock} ${openOffset}`
  const [became, cameFrom] = [new Map<string, string>(), new Map<string, string>()]
  const placeNow = new Map(places.now.map((block, place) => [block, place]))
  for (const together of places.replacedTogether()) {
    if (together.some(({ lossOrdered }) => lossOrdered === 'anything')) continue
    const now = inPlaceOf(together[0]!)
      .flatMap((block) => [block, ...(block.newBlocksBeside ?? [])])
      .filter((block) => placeNow.has(block))
    const [first, ...rest] = together.map(({ firstNode }) => controlsAround(edited, firstNode))
    const inFile = first!.filter(
      (control) =>
        !isTakenAway(control.tag, 0) &&
        rest.every((controls) => controls.some((each) => startOf(each) === startOf(control))),
    )
    const editsOfAll = together.map((block) => new Set(places.editsOf(block)))
    const made = wraps.filter(({ by }) => editsOfAll.every((edits) => edits.has(by)))
    const all = [...made, ...inFile.map((control) => ({ control, was: startOf(control) }))]
    const wrong = (control: Partial<Control>, is: string): Problem => {
      const by = [...new Set([...together, ...now].flatMap(places.editsOf))].sort((a, b) => a - b)
      const { edit, names } = onlyEdit(by, places.nameOf)
      const name = written(control.tag?.trim() || control.alias)
      return {
        reason: `The content control ${name} around block ${together[0]!.first} ${is}.${names}`,
        edit,
        places: together.flatMap(placeOf),
      }
    }
    for (const [at, { control, was }] of all.entries()) {
      if (now.length > 1 && HOLDS_ONE_PARAGRAPH.test(control.openXml ?? ''))
        return wrong(control, `holds one paragraph, and ${now.length} blocks took its place`)
      const outer = all.slice(0, at).filter((each) => named(each.control) === named(control)).length
      for (const block of now) {
        const place = placeNow.get(block)!
        const found = controlsAround(saved.doc, nodes[place]).filter(
          (each) => named(each) === named(control),
        )[outer]
        if (!found) return wrong(control, `is not around block ${place} of the new file`)
        const is = startOf(found)
        if ((became.get(was) ?? is) !== is || (cameFrom.get(is) ?? was) !== was)
          return wrong(control, `is another one around block ${place} of the new file`)
        became.set(was, is)
        cameFrom.set(is, was)
      }
    }
  }
}

function doubledControl({ source, saved, places, edits }: Checked): Problem | undefined {
  const startsIn = (parts: Parts) => {
    const xml = textOf(parts, parts.main) ?? ''
    return sdtRanges(xml).map(({ openStart, openEnd }) => xml.slice(openStart, openEnd))
  }
  const left = new Map<string, number>()
  for (const start of startsIn(source)) left.set(start, (left.get(start) ?? 0) + 1)
  for (const start of startsIn(saved.parts)) {
    const more = left.get(start)
    if (more) left.set(start, more - 1)
    else if (more === 0) {
      const { edit, names } = onlyEdit([...edits.keys()], places.nameOf)
      const { tag, alias } = sdtMeta(start)
      return {
        reason: `The content control ${written(tag.trim() || alias)} is in the new file once more than before.${names}`,
        edit,
        places: [{ part: saved.parts.main }],
      }
    }
  }
}

const crowdedIn = (xml = '') =>
  sdtRanges(xml).filter(
    ({ openStart, openEnd, closeStart }) =>
      HOLDS_ONE_PARAGRAPH.test(xml.slice(openStart, openEnd)) &&
      xml.slice(openEnd, closeStart).split(/<w:p[\s/>]/).length > 2,
  ).length

function crowdedInHeader({ source, saved, places }: Checked): Problem | undefined {
  for (const { edit, header, section } of places.headersAsked()) {
    const part = ownOrInheritedPart(saved, header, section)
    if (!part || crowdedIn(textOf(saved.parts, part)) <= crowdedIn(textOf(source, part))) continue
    return {
      reason: `A content control in ${part} holds one paragraph, and the lines of the text make more.`,
      edit,
      places: [{ part }],
    }
  }
}

function brokenLink({ source, saved }: Checked): Problem | undefined {
  const found = newlyBroken(brokenIn(source), brokenIn(saved.parts))
  return found && { ...found, edit: null, places: [{ part: found.part }] }
}

const CHARTS = /^word\/charts\/chart[^/]*\.xml$/

function chartProblem({ source, saved, rules, places }: Checked): Problem | undefined {
  for (const [part, bytes] of saved.parts.bytes) {
    if (!CHARTS.test(part) || isSame(bytes, source.bytes.get(part))) continue
    const [had, has] = [workbookOf(source, part), workbookOf(saved.parts, part)]
    if (!has) continue
    const lost = had && lostFromBook(textOf(source, part)!, had, has)
    const missing = numberMissingFromBook(textOf(saved.parts, part)!, has)
    if (lost === undefined && missing === undefined) continue
    const by = editsIn(rules).filter((edit) => rules[edit]!.parts?.test(part))
    const { edit, names } = onlyEdit(by, places.nameOf)
    return {
      reason:
        (lost === undefined
          ? `The workbook of ${part} does not have the number ${missing} where the chart reads it.`
          : `The chart ${part} has lost ${lost}.`) + names,
      edit,
      places: [{ part }],
    }
  }
}

export const problemOf = (checked: Checked): Problem | undefined =>
  lostFrom(checked) ??
  controlProblem(checked) ??
  outsideOfControl(checked) ??
  doubledControl(checked) ??
  crowdedInHeader(checked) ??
  brokenLink(checked) ??
  chartProblem(checked) ??
  notAsEdited(checked)

export function ownOrInheritedPart(
  { doc, parts }: Saved,
  { kind, view }: Pick<HeaderOf, 'kind' | 'view'>,
  section: number,
) {
  const sections = readSections(doc.parsed)
  const before = section < 0 ? sections : sections.slice(0, section + 1)
  const id = before.findLast((each) => each[`${kind}Refs`][view])?.[`${kind}Refs`][view]
  return id === undefined ? undefined : partLinkedAs(parts, id)
}
