import { createHash } from 'node:crypto'
import { linkedFrom } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import { partOf } from '../../links'
import { flagOn, type First, type Second } from './files'
import { sectionsOf } from './sections'
import { all, attrsOf, child, childrenOf, parse, root, valueIn, write, type XNode } from './xml'

type Page = { left: number; right: number; gutter: number; bordersFollowText: boolean }
const pageOf = (section: XNode): Page => {
  const margins = attrsOf(child(section, 'w:pgMar') ?? {})
  const [left, right, gutter] = ['left', 'right', 'gutter'].map(
    (side) => Number(margins[`w:${side}`]) || 0,
  ) as [number, number, number]
  const borders = child(section, 'w:pgBorders')
  const bordersFollowText = !!borders && attrsOf(borders)['w:offsetFrom'] !== 'page'
  return { left, right, gutter, bordersFollowText }
}
const bordersFollowText = (page: Page) => page.bordersFollowText
const always = () => true

/** Settings that Word has once for all pages, and the pages on which they show. */
const FOR_ALL_PAGES: readonly [name: string, what: string, shows: (page: Page) => boolean][] = [
  [
    'mirrorMargins',
    'mirrored margins',
    ({ left, right, gutter }) => left !== right || gutter !== 0,
  ],
  ['gutterAtTop', 'a gutter at the top', ({ gutter }) => gutter !== 0],
  ['bookFoldPrinting', 'pages folded as a book', always],
  ['bookFoldRevPrinting', 'pages folded as a book', always],
  ['printTwoOnOne', 'two pages on a sheet', always],
  ['alignBordersAndEdges', 'borders that meet those of the page', bordersFollowText],
  ['bordersDoNotSurroundHeader', 'page borders without the header', bordersFollowText],
  ['bordersDoNotSurroundFooter', 'page borders without the footer', bordersFollowText],
]
const NOTES = [
  ['footnote', 'pageBottom'],
  ['endnote', 'docEnd'],
] as const
const COLORS =
  'bg1:light1 t1:dark1 bg2:light2 t2:dark2 accent1:accent1 accent2:accent2 accent3:accent3 accent4:accent4 accent5:accent5 accent6:accent6 hyperlink:hyperlink followedHyperlink:followedHyperlink'
    .split(' ')
    .map((pair) => pair.split(':') as [string, string])

const settingsOf = (file: First | Second) => {
  const xml = file.textOf('settings')
  return xml ? parse(xml) : undefined
}

function backgroundOf(file: First | Second, settings: XNode[] | undefined): string {
  const background = child(root(parse(file.text(file.main))), 'w:background')
  if (!background) return 'FFFFFF'
  const color = attrsOf(background)['w:color'] ?? 'auto'
  const links = file.archive.readRels(file.main)
  const drawn = write(childrenOf(background)).replace(
    /(\s[ro]:(?:id|embed|link|pict|relid)=)"([^"]*)"/g,
    (whole, name: string, id: string) => {
      const part = links.has(id) && partOf(file.main, links.get(id)!)
      const bytes = part && file.archive.readBytes(part)
      return bytes ? `${name}"${createHash('sha256').update(bytes).digest('hex')}"` : whole
    },
  )
  if (/^(?:auto|ffffff)$/i.test(color) && !drawn) return 'FFFFFF'
  return `${color.toUpperCase()}${drawn}${flagOn(settings, 'w:displayBackgroundShape')}`
}

export function assertPossible(first: First, second: Second): void {
  const has = (type: string) => linkedFrom(second.archive, second.main, type) !== undefined
  if (has('vbaProject')) throw new CannotAppend('it has macros.')
  if (all(second.tree(second.main), 'w:subDoc').length)
    throw new CannotAppend('it takes in other documents by reference (sub-documents).')

  const [ours, theirs] = [settingsOf(first), settingsOf(second)]
  if (backgroundOf(first, ours) !== backgroundOf(second, theirs))
    throw new CannotAppend(
      'its pages have another color or background than those of the first file, and a file has one for all pages.',
    )
  const differ = (what: string) =>
    new CannotAppend(
      `only one of the two files has ${what}, and a file says that once for all pages.`,
    )
  const pages = sectionsOf(second.body).map(pageOf)
  for (const [name, what, shows] of FOR_ALL_PAGES)
    if (flagOn(ours, `w:${name}`) !== flagOn(theirs, `w:${name}`) && pages.some(shows))
      throw differ(what)
  const said = (settings: XNode[] | undefined, name: string) =>
    settings && child(root(settings), name)
  for (const [kind, usual] of NOTES) {
    const [here, there] = [ours, theirs].map(
      (settings) => valueIn(said(settings, `w:${kind}Pr`), 'w:pos') ?? usual,
    )
    const isUsed = second.stories.some((story) =>
      second.text(story).includes(`<w:${kind}Reference`),
    )
    if (here !== there && isUsed) throw differ(`its ${kind}s at another place`)
  }
  const colorsOf = (settings: XNode[] | undefined) => {
    const names = attrsOf(said(settings, 'w:clrSchemeMapping') ?? {})
    return COLORS.map(([name, usual]) => names[`w:${name}`] ?? usual).join()
  }
  if (colorsOf(ours) !== colorsOf(theirs)) throw differ('the colors of its theme in another order')
}
