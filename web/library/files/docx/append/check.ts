import type { OpenDocument } from '../../../../../packages/cli/src/formats/docx'
import { listSections } from '../../../../../packages/cli/src/formats/docx-sections'
import { DEFAULT_THEME_COLORS } from '../../../../../packages/docx-engine/src/theme'
import { readSections } from '../../../../../packages/docx-engine/src/section'
import { themedRFonts } from '../../../../../packages/docx-engine/src/parse-props'
import type { HfPartInfo } from '../../../../../packages/docx-engine/src/types'
import { shortOf } from '../../holdings'
import { newlyBroken } from '../../links'
import { holdingsInWords } from '../holdings'
import { brokenIn, isSame, textOf, type Parts } from '../parts'
import { accentsOf } from '../../append/chart-colors'
import { fieldsAboutFile, OF_THE_FILE, WHOLE } from './fields'
import type { AppendedDocument } from './index'
import { isSameColor } from './theme'
import { all as allOf, attrsOf, child, childrenOf, nameOf, parse, root, write } from './xml'

export type Read = { doc: OpenDocument; parts: Parts }
type Shown = Record<string, unknown>
type Renamed = Pick<AppendedDocument, 'styles' | 'bookmarks' | 'listNumber' | 'more'> & {
  /** The fonts that GenOffice puts where the theme names none for East Asian text. */
  standIns: ReadonlySet<unknown>
  usualSize?: number
  /** What the defaults of a file say about paragraphs, and GenOffice reads in a style only. */
  inDefaults?: ReadonlySet<string>
  /** Only one of the files is laid out by the rules of an older Word, and those of the first stay. */
  isLaidOutAnew?: boolean
  /** GenOffice darkens and lightens a color of the theme in a drawing in another way than Office. */
  isToned?: boolean
  colorsOfUnnamed?: readonly string[]
  /** GenOffice reads no font in the style of a whole table. */
  fontsOfTables?: ReadonlySet<unknown>
}

const NOT_COMPARED = new Set(
  'docxIndex originalXml paraId rawPPr rawRPr xml source rId partPath previewText eaSlotEmpty openXml closeXml openBlock closeBlock closeOffset openOffset palette themeRFonts themeColor label rebuildable zoteroFieldId zoteroFieldPart'.split(
    ' ',
  ),
)
const SAID_NOW =
  /^(?:eastAsia|eastAsiaLang|cs|csFont|fontCs|lineRule|lineRawTwips|lineSpacing|image(?:Paragraph|Mark)\w+|emptyRun\w+)$/
/** What holds where neither a style nor the defaults of a file say anything. */
const USUAL = new Set([
  '"Times New Roman"',
  '{"left":108,"right":108}',
  '{"rule":"auto","raw":240}',
  '{"top":0,"left":108,"bottom":0,"right":108}',
])
const TABLE_LAYOUT =
  /^(?:indentTwips|tabOverflow|colWidths\w+|noWrapPinnedTwips|autoLayout|layoutGrid|contentAutofit)$/
const FONT = /font|ascii|eastAsia/i
const COLOR = /^[\da-f]{6}$/i
const CHART_COLOR = /^chartDisplay\.series\.\d+\.(?:color|pointColors\.\d+)$/
const NOTE_ID = /(?:\.noteRef|^(?:foot|end)notes\.\d+)\.id$/
const COMMENT_ID = /^comments\.\d+\.id$/
const isNothing = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === false ||
  value === '' ||
  (typeof value === 'object' && !Object.keys(value).length)
const isObject = (value: unknown): value is Shown => typeof value === 'object' && value !== null
const inShort = (value: unknown) => JSON.stringify(value)?.slice(0, 80)

const isCounted = ({ noteRef, eaSlotEmpty }: Shown, key: string) =>
  (key === 'text' && isObject(noteRef) && noteRef.customMark === undefined) ||
  (key === 'eastAsia' && !!eaSlotEmpty)
/** GenOffice keeps the XML of what it does not edit, and numbers and links in it are others now. */
const areWordsSame = (was: string, now: unknown) =>
  was.startsWith('<w:') && typeof now === 'string' && wordsOf(was) === wordsOf(now)
const wordsOf = (xml: string) => xml.replace(/<[^>]*>/g, '')
const areRuns = (key: string, value: unknown[]): value is Shown[] =>
  /^(?:runs|strayRuns|paras)$/.test(key) &&
  value.every((each) => isObject(each) && typeof each.text === 'string' && !('runs' in each))
/** GenOffice joins two runs of one look, and a run with a field is a run of its own. */
function inOneLook(runs: readonly Shown[]): Shown[] {
  const joined: Shown[] = []
  let last: string | undefined
  for (const { instrField, zoteroFieldId: _id, zoteroFieldPart: _part, ...run } of runs) {
    const { text, ...look } = isOfFile(instrField) ? run : { instrField, ...run }
    const said = JSON.stringify(
      Object.entries(look)
        .filter(([, value]) => value !== undefined)
        .toSorted(),
    )
    const before = joined.at(-1)
    if (before && said === last && typeof text === 'string')
      before.text = `${before.text as string}${text}`
    else joined.push({ ...look, text })
    last = said
  }
  return joined
}
const isWithin = (effective: unknown, value: unknown): boolean =>
  isObject(effective) &&
  Object.values(effective).some((each) => Object.is(each, value) || isWithin(each, value))
const isOfSecond = (name: string) => !name.startsWith(WHOLE)
const keywordOf = (instruction: unknown) =>
  /^\s*(\S+)/.exec(`${instruction as string}`)?.[1]?.toUpperCase() ?? ''

const isOfFile = (instruction: unknown) => OF_THE_FILE.has(keywordOf(instruction))

function differenceBy(renamed: Renamed) {
  const { styles, bookmarks, listNumber, more, standIns, isToned, colorsOfUnnamed } = renamed
  const named = new Map([...bookmarks].map(([was, now]) => [was.toLowerCase(), now]))
  const { usualSize, inDefaults, isLaidOutAnew, fontsOfTables } = renamed
  const isOfDefaults = (was: Shown, now: Shown, key: string) =>
    (/^(?:align|strayAlign)$/.test(key) &&
      !was[key] &&
      now[key] === (now.bidi ? 'right' : 'left')) ||
    (was[key] === undefined && isWithin(was.effective, now[key])) ||
    (!!isLaidOutAnew && TABLE_LAYOUT.test(key)) ||
    (key === 'sizeHalfPoints' && !was.sizeHalfPoints && now.sizeHalfPoints === usualSize) ||
    (typeof now[key] === 'boolean' && !!inDefaults?.has(key)) ||
    (key === 'numFmt' &&
      !was[key] &&
      now[key] === (was.kind === 'endnote' ? 'lowerRoman' : 'decimal'))
  const isSameNow = (at: string, key: string, was: unknown, now: unknown): boolean => {
    const isMore = (by: number) => `${Number(was) + by}` === `${now as string}`
    if (Object.is(was, now) || (isNothing(was) && isNothing(now))) return true
    if (was === undefined && (now === 0 || SAID_NOW.test(key) || USUAL.has(JSON.stringify(now))))
      return true
    if (
      was === undefined &&
      (isToned || (CHART_COLOR.test(at) && colorsOfUnnamed?.includes(`${now as string}`)))
    )
      return true
    if (
      FONT.test(key) &&
      (standIns.has(was) || ((was === undefined || key.startsWith('image')) && standIns.has(now)))
    )
      return true
    if (
      FONT.test(key) &&
      at.startsWith('table.') &&
      fontsOfTables?.has(now) &&
      !fontsOfTables.has(was)
    )
      return true
    switch (key) {
      case 'styleId':
      case 'tblStyleId':
      case 'strayStyleId':
      case 'pStyle':
      case 'runStyleId':
        return was === undefined || (styles.get(was as string) ?? now) === now
      case 'numId':
        return `${listNumber(Number(was))}` === `${now as string}`
      case 'commentIds':
      case 'commentStarts':
      case 'commentEnds':
      case 'parentId':
        return isMore(more.comment)
      case 'id':
        return NOTE_ID.test(at) ? isMore(more.note) : !COMMENT_ID.test(at) || isMore(more.comment)
      case 'refInstr':
      case 'instrField':
        return isNothing(now) ? isOfFile(was) : keywordOf(was) === keywordOf(now)
      default:
        return (
          (!!isToned && COLOR.test(`${was as string}`) && COLOR.test(`${now as string}`)) ||
          (typeof was === 'string' &&
            (areWordsSame(was, now) ||
              (named.has(was.toLowerCase()) && named.get(was.toLowerCase()) === now) ||
              (was.startsWith('#') && `#${named.get(was.slice(1).toLowerCase())}` === now) ||
              isSameColor(was, `${now as string}`)))
        )
    }
  }
  return function difference(
    given: unknown,
    found: unknown,
    at = '',
    key = '',
  ): string | undefined {
    const own = (value: unknown) => {
      if (!Array.isArray(value)) return value
      if (key === 'hiddenBookmarks') return value.filter(isOfSecond)
      return areRuns(key, value) ? inOneLook(value) : value
    }
    const now = own(found)
    const was = given === undefined && isObject(now) ? (Array.isArray(now) ? [] : {}) : own(given)
    if (isSameNow(at, key, given, now)) return
    if (!isObject(was) || !isObject(now)) return `${at} is ${inShort(now)}, and was ${inShort(was)}`
    if (given && Array.isArray(was) && was.length !== (now as unknown as unknown[]).length)
      return `${at} has ${(now as unknown as unknown[]).length} items, and had ${was.length}`
    for (const each of new Set([...Object.keys(was), ...Object.keys(now)])) {
      if (NOT_COMPARED.has(each) || isCounted(was, each) || isOfDefaults(was, now, each)) continue
      const isItem = Array.isArray(was)
      const lost = difference(
        was[each],
        now[each],
        at ? `${at}.${each}` : each,
        isItem ? key : each,
      )
      if (lost) return lost
    }
  }
}
const AS_IT_WAS: Renamed = {
  styles: { get: (id: string) => id } as ReadonlyMap<string, string>,
  bookmarks: new Map(),
  listNumber: (was) => was,
  more: { note: 0, comment: 0 },
  standIns: new Set(),
}

const TONED = /<a:schemeClr\b[^>]*[^/]>\s*<a:(?:lumMod|lumOff|shade|tint|hueOff|satOff|satMod)\b/
const SETUP = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*<\/w:sectPr>)/g
const blocksOf = ({ doc }: Read) =>
  doc.parsed.blocks.filter(({ hidden, docxIndex }) => !hidden && docxIndex !== null)

const FALLBACK = /<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g
type Block = ReturnType<typeof blocksOf>[number]
const withoutSetup = ({ originalXml }: Block) => (originalXml ?? '').replace(SETUP, '')
/** GenOffice reads a paragraph with no text as something else once it holds the setup of its section. */
const isSameEnd = (was: Block, now: Block) =>
  was.type !== now.type && paragraphIn(was) === paragraphIn(now)
const paragraphIn = (block: Block) =>
  write(parse(withoutSetup(block).replace(/<w:pPr>\s*<\/w:pPr>/, '')))
/** So it does with a paragraph that has no field any more, and with an entry of a table of contents whose style has another name. */
const isEntry = ({ label }: Block) => label === 'TOC entry'
const isNowText = (was: Block, now: Block, hadFieldOfFile: boolean) =>
  ((was.type !== now.type && hadFieldOfFile) || (isEntry(was) && !isEntry(now))) &&
  wordsOf(withoutCode(was.originalXml ?? '')) === wordsOf(now.originalXml ?? '')
const withoutCode = (xml: string) => xml.replace(/<w:instrText\b[^>]*>[^<]*<\/w:instrText>/g, '')

type HeaderPart = HfPartInfo | undefined
const VIEWS = (['header', 'footer'] as const).flatMap((kind) =>
  (['default', 'first', 'even'] as const).map((view) => ({ kind, view })),
)
function sectionsOf(read: Read) {
  const { doc } = read
  const lowest = blocksOf(read).length - 1
  const { hfParts, evenAndOddHeaders } = doc.parsed
  const refs = readSections(doc.parsed)
  return listSections(doc).map(({ index, firstBlock, lastBlock, startType, ...section }) => ({
    blocks: Math.min(lastBlock, lowest) - firstBlock,
    setup: Object.fromEntries(
      Object.entries(section).filter(([key]) => !/^(?:header|footer)/.test(key)),
    ),
    startType,
    shown: VIEWS.map(({ kind, view }): HeaderPart => {
      const from = (page: typeof view) =>
        refs.slice(0, index + 1).findLast((each) => each[`${kind}Refs`][page])?.[`${kind}Refs`][
          page
        ]
      const id = from(view === 'even' && !evenAndOddHeaders ? 'default' : view)
      const isShown = view !== 'first' || section.titlePg
      const part = isShown && id !== undefined ? hfParts?.[id] : undefined
      return part && !isBlank(part) ? { ...part, text: part.text.trim() } : undefined
    }),
  }))
}
const isBlank = ({ text, paras }: NonNullable<HeaderPart>) =>
  !text.trim() && !/"(?:text|image|xml|images)":/.test(JSON.stringify(paras ?? []))

const JOINED =
  /^word\/(?:styles|numbering|settings|webSettings|fontTable|people|footnotes|endnotes|comments\w*)\.xml$/
const LISTED = /^word\/(?:footnotes|endnotes|comments\w*)\.xml$/
const WRITTEN_AGAIN = /\.rels$|^\[Content_Types\]\.xml$/
const CAN_CHANGE = /^<w:(?:evenAndOddHeaders|divs|embedTrueTypeFonts|saveSubsetFonts|font)[\s/>]/

const piecesOf = (xml: string) =>
  childrenOf(root(parse(xml)))
    .filter((node) => nameOf(node) !== undefined && !('#text' in node))
    .map((node) => write([node]))

const isOfOldWord = ({ doc }: Read) => (doc.parsed.compatibilityMode ?? 0) < 15

function stylesIn(parts: Parts) {
  const styles = [...parts.bytes.keys()].find((part) => /\/styles\.xml$/.test(part))
  return root(parse((styles && textOf(parts, styles)) || '<w:styles/>'))
}

function fontsOfTables({ doc, parts }: Read) {
  const styles = childrenOf(stylesIn(parts)).filter((node) => attrsOf(node)['w:type'] === 'table')
  return new Set(
    allOf(styles, 'w:rFonts').flatMap((node) =>
      Object.values(themedRFonts(attrsOf(node), doc.parsed.themeFonts)).filter(Boolean),
    ),
  )
}

function saidByDefaults(parts: Parts): Set<string> {
  const defaults = child(stylesIn(parts), 'w:docDefaults')
  const properties = child(child(defaults, 'w:pPrDefault'), 'w:pPr')
  return new Set(
    (properties ? childrenOf(properties) : []).map((node) => (nameOf(node) ?? '').slice(2)),
  )
}

function lostOfFirst(first: Read, merged: Read): string | undefined {
  for (const [part, bytes] of first.parts.bytes) {
    const now = merged.parts.bytes.get(part)
    if (isSame(bytes, now) || part === first.parts.main || WRITTEN_AGAIN.test(part)) continue
    if (!now || !JOINED.test(part)) return `${part} is not as it was`
    const there = new Set(piecesOf(textOf(merged.parts, part)!))
    const gone = piecesOf(textOf(first.parts, part)!).find(
      (piece) => !there.has(piece) && !CAN_CHANGE.test(piece),
    )
    if (gone) return `this in ${part} is not as it was: ${gone.slice(0, 120)}`
  }
}

export function notJoined(
  first: Read,
  second: Read,
  merged: Read,
  appended: AppendedDocument,
): string | undefined {
  const standIns = new Set(
    ['majorEastAsia', 'minorEastAsia'].map(
      (theme) => themedRFonts({ 'w:eastAsiaTheme': theme }, second.doc.parsed.themeFonts).eastAsia,
    ),
  )
  const { sizeHalfPoints: usualSize = 20 } = second.doc.parsed.docDefaults ?? {}
  const inDefaults = saidByDefaults(second.parts)
  const isLaidOutAnew = isOfOldWord(first) !== isOfOldWord(second)
  const asItWas = differenceBy(AS_IT_WAS)
  const renamed = {
    ...appended,
    standIns,
    usualSize,
    inDefaults,
    isLaidOutAnew,
    fontsOfTables: fontsOfTables(second),
  }
  const asRenamed = differenceBy(renamed)
  const accents = accentsOf(second.doc.parsed.themeColors ?? DEFAULT_THEME_COLORS)
  const ofFirst = (what: string) => `The first file is not as it was: ${what}.`
  const ofSecond = (what: string) => `The second file was not carried over: ${what}.`
  const [ours, theirs, now] = [first, second, merged].map(blocksOf) as [
    ReturnType<typeof blocksOf>,
    ReturnType<typeof blocksOf>,
    ReturnType<typeof blocksOf>,
  ]
  const start = now.length - theirs.length
  if (start !== ours.length && start !== ours.length + 1)
    return ofSecond(
      `it has ${theirs.length} blocks, and the new file has ${now.length - ours.length} more`,
    )

  for (const [at, block] of ours.entries()) {
    if (at === ours.length - 1 && isSameEnd(block, now[at]!)) continue
    const closing = at === ours.length - 1 && { sectPrChange: block.sectPrChange }
    const found = asItWas(block, { ...now[at], ...closing })
    if (found) return ofFirst(`block ${at}, ${found}`)
  }
  const aboutFile = fieldsAboutFile(
    theirs.map((block) => withoutSetup(block).replace(FALLBACK, '')),
  )
  for (const [at, block] of theirs.entries()) {
    const copy = now[start + at]!
    const { begins, isInside } = aboutFile[at]!
    const held = holdingsInWords(withoutSetup(block))
    const missing = shortOf(
      { ...held, field: held.field! - begins },
      holdingsInWords(withoutSetup(copy)),
    )
    if (missing) return ofSecond(`block ${at} has lost a ${missing}`)
    if (isNowText(block, copy, isInside)) continue
    const found = differenceBy({
      ...renamed,
      isToned: TONED.test(block.originalXml ?? ''),
      colorsOfUnnamed: [...(block.chartDisplay?.palette ?? []), ...accents],
    })(block, copy)
    if (found) return ofSecond(`block ${at}, ${found}`)
  }

  const [setups, more, all] = [first, second, merged].map(sectionsOf) as [
    ReturnType<typeof sectionsOf>,
    ReturnType<typeof sectionsOf>,
    ReturnType<typeof sectionsOf>,
  ]
  for (const [at, section] of [...setups, ...more].entries()) {
    const isOurs = at < setups.length
    const added = at === setups.length - 1 ? start - ours.length : 0
    if (section.blocks + added !== all[at]?.blocks)
      return (isOurs ? ofFirst : ofSecond)('a section begins or ends at another block')
    const found = (isOurs ? asItWas : asRenamed)(
      { ...section, blocks: 0, startType: at === setups.length ? undefined : section.startType },
      { ...all[at], blocks: 0, startType: at === setups.length ? undefined : all[at]?.startType },
    )
    if (found)
      return (isOurs ? ofFirst : ofSecond)(`section ${isOurs ? at : at - setups.length}, ${found}`)
  }
  for (const what of ['comments', 'footnotes', 'endnotes'] as const) {
    const [here, there, joined] = [first, second, merged].map(
      ({ doc }): readonly object[] => doc.parsed[what],
    ) as [readonly object[], readonly object[], readonly object[]]
    const found = asItWas({ [what]: here }, { [what]: joined.slice(0, here.length) })
    if (found) return ofFirst(found)
    const lost = asRenamed({ [what]: there }, { [what]: joined.slice(here.length) })
    if (lost) return ofSecond(lost)
  }

  const gone = lostOfFirst(first, merged)
  if (gone) return ofFirst(gone)
  for (const [was, part] of appended.parts) {
    const bytes = second.parts.bytes.get(was)
    const copy = merged.parts.bytes.get(part)
    if (bytes && (!copy || (!/\.(?:xml|rels|vml)$/.test(was) && !isSame(bytes, copy))))
      return ofSecond(`${was} is ${copy ? 'not as it was' : 'not in the new file'}`)
  }
  return newlyBroken(brokenIn(first.parts), brokenIn(merged.parts))?.reason
}

export function partsJoined(first: Parts, merged: Parts) {
  const others = [...merged.bytes].filter(
    ([part, bytes]) =>
      part !== merged.main &&
      !WRITTEN_AGAIN.test(part) &&
      !LISTED.test(part) &&
      !isSame(bytes, first.bytes.get(part)),
  )
  const [changed, added] = [true, false].map((wasThere) =>
    others.flatMap(([part]) => (first.bytes.has(part) === wasThere ? [part] : [])),
  ) as [string[], string[]]
  return { changed, added }
}
