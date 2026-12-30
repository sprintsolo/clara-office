export interface RootTail {
  /// The root element's own extLst (a nested one inside a conditional
  /// formatting rule or a cache field never qualifies), or null.
  readonly extLst: {
    readonly open: number
    readonly close: number
    readonly selfClosing: boolean
  } | null
  /// Offset of the root's closing tag.
  readonly rootClose: number
}

const TAGS =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE\b[\s\S]*?>|<\/?[A-Za-z_][\w:.-]*(?:[^>"']|"[^"]*"|'[^']*')*\/?>/g

/// Locates where a schema-last child belongs in `root`: before the root's own
/// extLst, or before the root's closing tag. Null when the part is malformed
/// or the root is self-closing.
export function rootTail(xml: string, root: string): RootTail | null {
  const stack: string[] = []
  let extLst: RootTail['extLst'] = null
  let extLstOpen = -1
  for (const token of xml.matchAll(TAGS)) {
    const tag = token[0]
    if (tag.startsWith('<!--') || tag.startsWith('<![CDATA[') || tag.startsWith('<?')) continue
    const name = /^<\/?([^\s/>]+)/.exec(tag)?.[1]
    if (!name || tag.startsWith('<!')) return null
    if (tag.startsWith('</')) {
      if (stack.pop() !== name) return null
      if (stack.length === 1 && name === 'extLst' && extLstOpen !== -1) {
        extLst = { open: extLstOpen, close: token.index, selfClosing: false }
      }
      if (stack.length === 0) return { extLst, rootClose: token.index }
      continue
    }
    if (stack.length === 0 && name !== root) return null
    if (stack.length === 1 && name === 'extLst') {
      if (tag.endsWith('/>')) {
        extLst = { open: token.index, close: token.index + tag.length, selfClosing: true }
        continue
      }
      extLstOpen = token.index
    }
    if (!tag.endsWith('/>')) stack.push(name)
  }
  return null
}

/// Inserts an `<ext>` element into the root's extLst, creating the list before
/// the root's closing tag when there is none. Null when the part is malformed.
export function insertRootExt(xml: string, root: string, element: string): string | null {
  const tail = rootTail(xml, root)
  if (tail === null) return null
  const { extLst } = tail
  if (extLst === null) {
    return xml.slice(0, tail.rootClose) + `<extLst>${element}</extLst>` + xml.slice(tail.rootClose)
  }
  if (extLst.selfClosing) {
    return xml.slice(0, extLst.open) + `<extLst>${element}</extLst>` + xml.slice(extLst.close)
  }
  return xml.slice(0, extLst.close) + element + xml.slice(extLst.close)
}

/// CT_Worksheet order, from conditionalFormatting on.
const WORKSHEET_CHILDREN = [
  'conditionalFormatting',
  'dataValidations',
  'hyperlinks',
  'printOptions',
  'pageMargins',
  'pageSetup',
  'headerFooter',
  'rowBreaks',
  'colBreaks',
  'customProperties',
  'cellWatches',
  'ignoredErrors',
  'smartTags',
  'drawing',
  'legacyDrawing',
  'legacyDrawingHF',
  'drawingHF',
  'picture',
  'oleObjects',
  'controls',
  'webPublishItems',
  'tableParts',
  'extLst',
] as const
export type WorksheetChild = (typeof WORKSHEET_CHILDREN)[number]

/// Modified by clara-office: where a new child of the worksheet goes, or -1 when
/// the worksheet has no end. Rules and custom views hold elements with the same
/// names, and only those directly in the worksheet count.
export function worksheetChildOffset(xml: string, child: WorksheetChild): number {
  const later: ReadonlySet<string> = new Set(
    WORKSHEET_CHILDREN.slice(WORKSHEET_CHILDREN.indexOf(child) + 1),
  )
  const start = Math.max(xml.lastIndexOf('</sheetData>'), 0)
  let depth = start === 0 ? 0 : 2
  let outer = { name: '', index: -1 }
  for (const token of xml.slice(start).matchAll(TAGS)) {
    const [, slash, name = ''] = /^<(\/?)([^\s/>!?]+)/.exec(token[0]) ?? []
    if (name === '') continue
    if (slash === '/') {
      depth -= 1
      if (depth === 0) return start + token.index
      continue
    }
    if (depth === 1) outer = { name, index: start + token.index }
    // Excel wraps the controls of a sheet in one of these
    const counts = depth === 1 || (depth > 1 && outer.name === 'mc:AlternateContent')
    if (counts && later.has(name)) return outer.index
    if (!token[0].endsWith('/>')) depth += 1
  }
  return -1
}

/// Inserts an `<ext>` element into the worksheet's own extLst, creating the list at
/// its end when only its rules or cells have one. Null when the worksheet has no end.
export function insertWorksheetExt(xml: string, element: string): string | null {
  const at = worksheetChildOffset(xml, 'tableParts')
  if (at === -1) return null
  const close = xml.lastIndexOf('</extLst>')
  if (close > at) return xml.slice(0, close) + element + xml.slice(close)
  const rest = xml.slice(at).replace(/^<extLst\b[^>]*\/>/, '')
  return `${xml.slice(0, at)}<extLst>${element}</extLst>${rest}`
}
