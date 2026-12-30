import type { First, Second } from './files'
import {
  all,
  attrsOf,
  childrenOf,
  highest,
  nameOf,
  remove,
  setAttribute,
  valueOf,
  visit,
  type XNode,
} from './xml'

/** The numbers of these are of one row in a file. */
const NUMBERED = [
  'w:bookmarkStart',
  'w:bookmarkEnd',
  'w:ins',
  'w:del',
  'w:moveFrom',
  'w:moveTo',
  'w:moveFromRangeStart',
  'w:moveFromRangeEnd',
  'w:moveToRangeStart',
  'w:moveToRangeEnd',
  'w:rPrChange',
  'w:pPrChange',
  'w:sectPrChange',
  'w:tblPrChange',
  'w:tblGridChange',
  'w:trPrChange',
  'w:tcPrChange',
  'w:tblPrExChange',
  'w:numberingChange',
  'w:cellIns',
  'w:cellDel',
  'w:cellMerge',
  'w:permStart',
  'w:permEnd',
  'w:customXmlInsRangeStart',
  'w:customXmlInsRangeEnd',
  'w:customXmlDelRangeStart',
  'w:customXmlDelRangeEnd',
  'w:customXmlMoveFromRangeStart',
  'w:customXmlMoveFromRangeEnd',
  'w:customXmlMoveToRangeStart',
  'w:customXmlMoveToRangeEnd',
]
const NAMED = ['w:bookmarkStart', 'w:moveFromRangeStart', 'w:moveToRangeStart']
const LONGEST_NAME = 40

export type JoinedMarks = {
  bookmarks: ReadonlyMap<string, string>
  freeBookmark: (wanted: string) => { name: string; id: string }
}

export function joinMarks(first: First, second: Second): JoinedMarks {
  const ours = first.stories.map(first.text).join('\n')
  const texts = second.stories.map((story) => second.tree(story))
  const more = highest(ours, `(?:${NUMBERED.join('|')})`, 'w:id') + 1
  const taken = new Set(
    [
      ...ours.matchAll(/<w:(?:bookmark|moveFromRange|moveToRange)Start\b[^>]*?\sw:name="([^"]*)"/g),
    ].map(([, name]) => name!.toLowerCase()),
  )
  const freeName = (wanted: string) => {
    let name = wanted
    for (let number = 2; taken.has(name.toLowerCase()); number++) {
      const ending = `_${number}`
      name = wanted.slice(0, LONGEST_NAME - ending.length) + ending
    }
    taken.add(name.toLowerCase())
    return name
  }

  const bookmarks = new Map<string, string>()
  let last = more
  for (const text of texts) {
    for (const mark of all(text, ...NAMED)) {
      const name = attrsOf(mark)['w:name']
      if (name === undefined) continue
      if (!bookmarks.has(name)) bookmarks.set(name, freeName(name))
      setAttribute(mark, 'w:name', bookmarks.get(name))
    }
    for (const mark of all(text, ...NUMBERED)) {
      const id = Number(attrsOf(mark)['w:id'])
      if (!Number.isInteger(id)) continue
      setAttribute(mark, 'w:id', `${id + more}`)
      last = Math.max(last, id + more)
    }
    renumberDrawn(text, ours)
  }
  settleControls(texts, ours)
  return {
    bookmarks,
    freeBookmark: (wanted) => ({ name: freeName(wanted), id: `${++last}` }),
  }
}

/** A file has one row of numbers for its drawings, and one for the text boxes that go on in another. */
function renumberDrawn(text: XNode[], ours: string): void {
  const next = highest(ours, 'wp:docPr', 'id') + 1
  for (const drawing of all(text, 'wp:docPr')) {
    const id = Number(attrsOf(drawing).id)
    if (Number.isInteger(id)) setAttribute(drawing, 'id', `${id + next}`)
  }
  const box = highest(ours, 'wps:(?:txbx|linkedTxbx)', 'id')
  for (const each of all(text, 'wps:txbx', 'wps:linkedTxbx')) {
    const id = Number(attrsOf(each).id)
    if (Number.isInteger(id)) setAttribute(each, 'id', `${id + box}`)
  }
  renameOldShapes(text, ours)
}

const OLD_SHAPE = /^v:(?:shape|rect|roundrect|oval|line|polyline|arc|curve|image|group)$/
/** An older text box names the one it goes on in by the id of its shape. */
function renameOldShapes(text: XNode[], ours: string): void {
  const taken = new Set([...ours.matchAll(/<v:\w+\b[^>]*?\sid="([^"]+)"/g)].map(([, id]) => id!))
  const now = new Map<string, string>()
  const shapes: XNode[] = []
  visit(text, (node, name) => {
    if (OLD_SHAPE.test(name) || name === 'o:OLEObject') shapes.push(node)
  })
  for (const shape of shapes) {
    const { id } = attrsOf(shape)
    if (id === undefined || !taken.has(id)) continue
    let number = 2
    while (taken.has(`${id}_${number}`)) number++
    taken.add(`${id}_${number}`)
    now.set(id, `${id}_${number}`)
    setAttribute(shape, 'id', now.get(id))
  }
  if (!now.size) return
  for (const node of shapes.concat(all(text, 'v:textbox', 'w:control'))) {
    const { style } = attrsOf(node)
    for (const name of ['ShapeID', 'w:shapeid']) {
      const shape = now.get(attrsOf(node)[name] ?? '')
      if (shape !== undefined) setAttribute(node, name, shape)
    }
    const next = style?.replace(
      /(mso-next-textbox:\s*#)([^;"&]+)/,
      (whole, before: string, id: string) => (now.has(id) ? before + now.get(id)! : whole),
    )
    if (next !== style) setAttribute(node, 'style', next)
  }
}

function settleControls(texts: readonly XNode[][], ours: string): void {
  const taken = new Set([...ours.matchAll(/<w:id\s+w:val="(-?\d+)"/g)].map(([, id]) => id!))
  let next = 1
  for (const properties of texts.flatMap((text) => all(text, 'w:sdtPr')))
    for (const node of childrenOf(properties).slice()) {
      const name = nameOf(node)
      if (name === 'w:dataBinding' || name === 'w15:dataBinding')
        remove(childrenOf(properties), node)
      if (name !== 'w:id') continue
      let id = valueOf(node) ?? ''
      while (taken.has(id)) id = `${next++}`
      taken.add(id)
      setAttribute(node, 'w:val', id)
    }
}
