import { CannotAppend } from '../../append/refusal'
import {
  attrsOf,
  child,
  childrenOf,
  make,
  nameOf,
  PARAGRAPH,
  putInOrder,
  RUN,
  setAttribute,
  write,
  type XNode,
} from './xml'

export type Kind = 'w:pPr' | 'w:rPr'
type Slot = { element: string; attributes: Record<string, string>; node?: XNode }
export type Slots = Map<string, Slot>

const ATTRIBUTES: Readonly<Record<string, Readonly<Record<string, RegExp>>>> = {
  'w:pPr/w:spacing': { before: /^w:before/, after: /^w:after/, line: /^w:line/ },
  'w:pPr/w:ind': {
    left: /^w:(?:left|start)/,
    right: /^w:(?:right|end)/,
    first: /^w:(?:firstLine|hanging)/,
  },
  'w:rPr/w:rFonts': { ascii: /^w:ascii/, hAnsi: /^w:hAnsi/, eastAsia: /^w:eastAsia/, cs: /^w:cs/ },
  'w:rPr/w:lang': { val: /^w:val$/, eastAsia: /^w:eastAsia$/, bidi: /^w:bidi$/ },
}
const NOT_LOOK = /^w:(?:pStyle|rStyle|rPr|sectPr|cnfStyle|numPr|\w+Change|ins|del|move\w+)$/

const TIMES = 'Times New Roman'
/** What holds when no default is written, for a default that only the first file has. */
const WITHOUT: Readonly<Record<string, Record<string, string>>> = {
  'w:pPr/w:spacing/before': { 'w:before': '0' },
  'w:pPr/w:spacing/after': { 'w:after': '0' },
  'w:pPr/w:spacing/line': { 'w:line': '240', 'w:lineRule': 'auto' },
  'w:pPr/w:ind/left': { 'w:left': '0' },
  'w:pPr/w:ind/right': { 'w:right': '0' },
  'w:pPr/w:ind/first': { 'w:firstLine': '0' },
  'w:pPr/w:jc': { 'w:val': 'left' },
  'w:pPr/w:textAlignment': { 'w:val': 'auto' },
  'w:rPr/w:rFonts/ascii': { 'w:ascii': TIMES },
  'w:rPr/w:rFonts/hAnsi': { 'w:hAnsi': TIMES },
  'w:rPr/w:rFonts/eastAsia': { 'w:eastAsia': TIMES },
  'w:rPr/w:rFonts/cs': { 'w:cs': TIMES },
  'w:rPr/w:sz': { 'w:val': '20' },
  'w:rPr/w:szCs': { 'w:val': '20' },
  'w:rPr/w:color': { 'w:val': 'auto' },
  'w:rPr/w:kern': { 'w:val': '0' },
  'w:rPr/w:spacing': { 'w:val': '0' },
  'w:rPr/w:position': { 'w:val': '0' },
  'w:rPr/w:w': { 'w:val': '100' },
  'w:rPr/w:u': { 'w:val': 'none' },
  'w:rPr/w:highlight': { 'w:val': 'none' },
  'w:rPr/w:vertAlign': { 'w:val': 'baseline' },
  'w:rPr/w:em': { 'w:val': 'none' },
  'w:rPr/w:effect': { 'w:val': 'none' },
  'w:rPr/w:bdr': { 'w:val': 'nil' },
  'w:rPr/w:shd': { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': 'auto' },
  'w:pPr/w:shd': { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': 'auto' },
  'w:rPr/w14:ligatures': { 'w14:val': 'none' },
  'w:rPr/w14:numForm': { 'w14:val': 'default' },
  'w:rPr/w14:numSpacing': { 'w14:val': 'default' },
  'w:rPr/w14:cntxtAlts': { 'w14:val': '0' },
}
/** An indent in characters and automatic spacing win over what is said beside them. */
const WINS = /(?:Chars|Lines|Autospacing)$/
const FIRST_LINE = /^w:(?:firstLine|hanging)Chars$/
const ON_OR_OFF =
  /^w:(?:b|bCs|i|iCs|caps|smallCaps|strike|dstrike|outline|shadow|emboss|imprint|noProof|vanish|webHidden|specVanish|rtl|cs|oMath|snapToGrid|keepNext|keepLines|pageBreakBefore|suppressLineNumbers|suppressAutoHyphens|bidi|contextualSpacing|mirrorIndents|suppressOverlap|widowControl|kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpaceDE|autoSpaceDN|adjustRightInd)$/
const ON_WITHOUT =
  /^w:pPr\/w:(?:widowControl|kinsoku|wordWrap|overflowPunct|autoSpaceDE|autoSpaceDN|adjustRightInd|snapToGrid)$/
const WITHOUT_LANGUAGE = /^w:rPr\/w:lang\//

export function slotsOf(kind: Kind, properties: XNode | undefined): Slots {
  const slots: Slots = new Map()
  for (const node of properties ? childrenOf(properties) : []) {
    const element = nameOf(node)
    if (!element || element.startsWith('#') || NOT_LOOK.test(element)) continue
    const key = `${kind}/${element}`
    const groups = ATTRIBUTES[key]
    if (!groups) {
      slots.set(key, { element, attributes: { ...attrsOf(node) }, node })
      continue
    }
    for (const [group, names] of Object.entries(groups)) {
      const attributes = Object.fromEntries(
        Object.entries(attrsOf(node)).filter(([name]) => names.test(name)),
      )
      if (Object.keys(attributes).length) slots.set(`${key}/${group}`, { element, attributes })
    }
  }
  return slots
}

const kindOf = (key: string) => key.slice(0, 'w:pPr'.length)
const said = ({ attributes, node }: Slot) =>
  node
    ? write([node])
    : JSON.stringify(Object.entries(attributes).toSorted(([a], [b]) => (a < b ? -1 : 1)))

export function whatDiffers(ours: Slots, theirs: Slots): Slots {
  const differs: Slots = new Map()
  const withoutStronger = (own: Slot, attributes: Slot['attributes']) => {
    const isReplaced = (name: string) =>
      FIRST_LINE.test(name) && Object.keys(attributes).some((each) => FIRST_LINE.test(each))
    const stronger = Object.keys(own.attributes).filter(
      (name) => WINS.test(name) && !isReplaced(name),
    )
    return { ...Object.fromEntries(stronger.map((name) => [name, '0'])), ...attributes }
  }
  for (const [key, slot] of theirs) {
    const own = ours.get(key)
    if (own && said(own) === said(slot)) continue
    const isWhole = !own || slot.node
    const attributes = isWhole ? slot.attributes : withoutStronger(own, slot.attributes)
    differs.set(key, { ...slot, attributes })
  }
  for (const [key, own] of ours) {
    const { element } = own
    if (theirs.has(key) || WITHOUT_LANGUAGE.test(key)) continue
    if (!WITHOUT[key] && !ON_OR_OFF.test(element))
      throw new CannotAppend(
        `the first file gives all text without a format something that the second cannot switch off (${element}).`,
      )
    const usual = WITHOUT[key] ?? { 'w:val': ON_WITHOUT.test(key) ? '1' : '0' }
    const attributes = ATTRIBUTES[`${kindOf(key)}/${element}`] ? withoutStronger(own, usual) : usual
    differs.set(key, { element, attributes })
  }
  return differs
}

export function putSlots(kind: Kind, properties: XNode, slots: Slots): void {
  const order = kind === 'w:pPr' ? PARAGRAPH : RUN
  for (const { element, attributes, node } of slots.values()) {
    if (!ATTRIBUTES[`${kind}/${element}`]) {
      putInOrder(properties, node ? structuredClone(node) : make(element, attributes), order)
      continue
    }
    const own = child(properties, element) ?? putInOrder(properties, make(element), order)
    for (const [name, value] of Object.entries(attributes)) setAttribute(own, name, value)
  }
}

export const missingIn = (own: ReadonlyMap<string, unknown>, slots: Slots): Slots =>
  new Map([...slots].filter(([key]) => !own.has(key)))
