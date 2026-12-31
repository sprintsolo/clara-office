import { PDFArray, PDFDict, PDFName, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'

const name = (text: string) => PDFName.of(text)
const [GROUP, MEMBERSHIP] = [name('OCG'), name('OCMD')]

const itemsOf = (value: PDFObject | undefined): (PDFObject | undefined)[] => {
  if (value instanceof PDFArray) return value.asArray().map((_, index) => value.lookup(index))
  return value instanceof PDFDict ? [value] : []
}
const listIn = (dict: PDFDict | undefined, key: string) => itemsOf(dict?.lookup(name(key)))
const dictsIn = (dict: PDFDict | undefined, key: string) =>
  listIn(dict, key).filter((value) => value instanceof PDFDict)

function isOffOnScreen(group: PDFDict): boolean {
  const view = group.lookupMaybe(name('Usage'), PDFDict)?.lookupMaybe(name('View'), PDFDict)
  return view?.lookup(name('ViewState')) === name('OFF')
}

/** The catalog says which layers are on (ISO 32000-2, 8.11.4). */
function groupsThatAreOff({ catalog }: PDFDocument): Set<PDFObject | undefined> {
  const layers = catalog.lookupMaybe(name('OCProperties'), PDFDict)
  const shown = layers?.lookupMaybe(name('D'), PDFDict)
  const off = new Set(
    shown?.lookup(name('BaseState')) === name('OFF') ? listIn(layers, 'OCGs') : [],
  )
  for (const group of listIn(shown, 'ON')) off.delete(group)
  for (const group of listIn(shown, 'OFF')) off.add(group)
  for (const group of dictsIn(layers, 'OCGs').filter(isOffOnScreen)) off.add(group)
  return off
}

function isShown(layer: PDFObject | undefined, off: ReadonlySet<PDFObject | undefined>): boolean {
  if (layer instanceof PDFArray) {
    const [operator, ...operands] = itemsOf(layer)
    if (operator === name('Not')) return !isShown(operands[0], off)
    return operator === name('Or')
      ? operands.some((each) => isShown(each, off))
      : operands.every((each) => isShown(each, off))
  }
  if (!(layer instanceof PDFDict) || layer.lookup(name('Type')) !== MEMBERSHIP)
    return !off.has(layer)
  const expression = layer.lookup(name('VE'))
  if (expression instanceof PDFArray) return isShown(expression, off)
  const groups = dictsIn(layer, 'OCGs')
  if (!groups.length) return true
  const isOff = (group: PDFObject | undefined) => off.has(group)
  switch (layer.lookup(name('P'))) {
    case name('AllOn'):
      return !groups.some(isOff)
    case name('AnyOff'):
      return groups.some(isOff)
    case name('AllOff'):
      return groups.every(isOff)
    default:
      return !groups.every(isOff)
  }
}

function layersOnPages(document: PDFDocument): Set<PDFDict> {
  const layers = new Set<PDFDict>()
  const seen = new Set<PDFObject>()
  const left: (PDFObject | undefined)[] = document
    .getPages()
    .flatMap(({ node }) => [
      node.Resources(),
      ...dictsIn(node, 'Annots').flatMap((each) => [each.get(name('AP')), each.get(name('OC'))]),
    ])
  while (left.length) {
    const value = document.context.lookup(left.pop())
    if (!value || seen.has(value)) continue
    seen.add(value)
    const dict = value instanceof PDFStream ? value.dict : value
    if (dict instanceof PDFArray) left.push(...dict.asArray())
    if (!(dict instanceof PDFDict)) continue
    const type = dict.lookup(name('Type'))
    if (type === GROUP || type === MEMBERSHIP) layers.add(dict)
    else left.push(...dict.values())
  }
  return layers
}

export function hasHiddenLayers(document: PDFDocument): boolean {
  const off = groupsThatAreOff(document)
  return Array.from(layersOnPages(document)).some((layer) => !isShown(layer, off))
}
