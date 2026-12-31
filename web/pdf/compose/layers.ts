import { PDFArray, PDFDict, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import {
  arrayAt,
  at,
  dictAt,
  itemsAt,
  keepOnly,
  name,
  ownDictAt,
  setItems,
  type Refs,
} from './objects'

const PROPERTIES = 'OCProperties'

export function dropLayers({ catalog, context }: PDFDocument, shown: Refs, gone: Set<PDFRef>) {
  const properties = dictAt(catalog, PROPERTIES)
  const layers = new Set(itemsAt(properties, 'OCGs'))
  const dropped = new Set([...layers].filter((layer) => !shown.has(layer)))
  for (const layer of dropped) if (layer instanceof PDFRef) gone.add(layer)
  if (dropped.size === layers.size) return void catalog.delete(name(PROPERTIES))
  const seen = new Set<PDFObject>()
  const hasLayer = (item: PDFObject): boolean => {
    const list = context.lookup(item)
    return layers.has(item) || (list instanceof PDFArray && list.asArray().some(hasLayer))
  }
  const clean = (entry: PDFObject): void => {
    const object = context.lookup(entry)
    if (object === undefined || seen.has(object)) return
    seen.add(object)
    if (object instanceof PDFDict) object.values().forEach(clean)
    if (!(object instanceof PDFArray)) return
    keepOnly(object, (item) => {
      if (layers.has(item)) return !dropped.has(item)
      clean(item)
      return !(context.lookup(item) instanceof PDFArray) || hasLayer(item)
    })
  }
  clean(properties!)
}

const isOnIn = (settings: PDFDict | undefined) => {
  const [on, off] = ['ON', 'OFF'].map((key) => new Set(itemsAt(settings, key)))
  const isOffAtFirst = at(settings, 'BaseState') === name('OFF')
  return (layer: PDFObject) => (isOffAtFirst ? on!.has(layer) : !off!.has(layer))
}

const LISTS = ['RBGroups', 'Locked', 'AS']

export function addLayers({ catalog }: PDFDocument, added: PDFDict | undefined): void {
  const layers = itemsAt(added, 'OCGs')
  if (!layers.length) return
  const properties = ownDictAt(catalog, PROPERTIES)
  const own = itemsAt(properties, 'OCGs')
  setItems(properties, 'OCGs', [...own, ...layers])
  setItems(properties, 'Configs', [...itemsAt(properties, 'Configs'), ...itemsAt(added, 'Configs')])
  const settings = ownDictAt(properties, 'D')
  const addedSettings = dictAt(added, 'D')
  const [wasOn, isOn] = [isOnIn(addedSettings), isOnIn(settings)]
  const append = (key: string, items: readonly PDFObject[]) => {
    if (items.length) setItems(settings, key, [...itemsAt(settings, key), ...items])
  }
  append(
    'ON',
    layers.filter((layer) => wasOn(layer) && !isOn(layer)),
  )
  append(
    'OFF',
    layers.filter((layer) => !wasOn(layer) && isOn(layer)),
  )
  const [order, addedOrder] = [settings, addedSettings].map((each) => arrayAt(each, 'Order'))
  if (order || addedOrder)
    setItems(settings, 'Order', [
      ...(order?.asArray() ?? own),
      ...(addedOrder?.asArray() ?? layers),
    ])
  for (const key of LISTS) if (arrayAt(addedSettings, key)) append(key, itemsAt(addedSettings, key))
}
