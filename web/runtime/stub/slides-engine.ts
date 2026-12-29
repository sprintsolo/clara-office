import * as original from '@genoffice/pptx-engine'
import { reading } from '../../apps/slides-copies'

export * from '@genoffice/pptx-engine'

/**
 * GenOffice keeps its last copy in variables that only its own copy commands set. These are the functions with which
 * the commands read the deck. While a copy from another tab arrives they give the commands that copy instead.
 */
const arrivingItems = () => (reading.arriving?.kind === 'elements' ? reading.arriving.items : null)

export const copySlide: typeof original.copySlide = (opened, index) => {
  const bundle =
    reading.arriving?.kind === 'slides'
      ? reading.arriving.bundles[index]!
      : original.copySlide(opened, index)
  if (bundle) reading.taken?.bundles.push(bundle)
  return bundle
}
export const copyElementData: typeof original.copyElementData = (...from) => {
  const item = original.copyElementData(...from)
  reading.taken?.items.push(item)
  return item
}
export const findGroupChild: typeof original.findGroupChild = (slide, groupId, id) =>
  arrivingItems()
    ? ({ child: { id }, chain: [] } as unknown as ReturnType<typeof original.findGroupChild>)
    : original.findGroupChild(slide, groupId, id)
export const copyGroupMemberData: typeof original.copyGroupMemberData = (...from) => {
  const item = arrivingItems()?.[Number(from[3])] ?? original.copyGroupMemberData(...from)
  if (item) reading.taken?.items.push(item)
  return item
}
