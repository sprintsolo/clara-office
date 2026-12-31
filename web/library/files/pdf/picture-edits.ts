import type { ImageEditInput } from '../../../../apps/pdf/src/shared/ipc'
import type { PdfContent, PdfRect } from '../contract'
import { WrongPlace } from '../editing'
import { bytes, either, integer, object, oneOf } from '../fields'
import type { Fields } from '../rules'
import { ofKind, type Expected } from './effect'
import { pixelsOf, pngOf } from './pixels'
import { distance } from './rects'
import { assertOnPage, page, pageOf, placeOf, rect, rule, WRONG_WAY, type PdfRule } from './rule'

type Input = ImageEditInput extends infer Each
  ? Each extends { image: string }
    ? Omit<Each, 'image'> & { image: Uint8Array | string }
    : Each
  : never

const FARTHEST_THAT_GENOFFICE_FINDS_A_PICTURE = 2

const layer = oneOf(['belowText', 'aboveText'])
const quarterTurns = integer(0, 3)
const kind = (name: ImageEditInput['kind'], required: Fields, optional: Fields = {}) =>
  object({ kind: oneOf([name]), pageIndex: page, ...required }, optional)
const INPUT = either(
  kind('insertImage', { image: bytes, rect, layer }, { rotate: oneOf([0, 90, 180, 270]) }),
  kind('transformImage', { oldRect: rect, rect }, { layer, quarterTurns }),
  kind('replaceImage', { oldRect: rect, rect, image: bytes }, { layer, quarterTurns }),
  kind('deleteImage', { oldRect: rect }),
)

export const isFlat = ([left, bottom, right, top]: PdfRect) => left >= right || bottom >= top
export const NO_ROOM = `${WRONG_WAY} It has a width and a height.`

function pictureAt(
  file: PdfContent,
  { pageIndex, oldRect }: { pageIndex: number; oldRect: PdfRect },
  earlier: readonly Expected[],
): PdfRect {
  const pictures = pageOf(file, pageIndex).pictures.map(({ place }) => place.rect)
  const found = pictures.filter(
    (each) => distance(each, oldRect) < FARTHEST_THAT_GENOFFICE_FINDS_A_PICTURE,
  )
  const [nearest] = found.toSorted((a, b) => distance(a, oldRect) - distance(b, oldRect))
  if (!nearest)
    throw new WrongPlace(
      `Page ${pageIndex} has no picture at ${oldRect.join(', ')}. Pass the "rect" that \`read\` gives for it.`,
    )
  const isThere = (each: PdfRect | null) => !!each && distance(each, nearest) === 0
  if (pictures.filter(isThere).length > 1)
    throw new WrongPlace(
      `Several pictures of page ${pageIndex} are at this place, so it does not say which one is meant.`,
    )
  const onPage = ofKind(earlier, 'picture', pageIndex)
  const other = onPage.find(({ effect }) => isThere(effect.before))
  if (other) throw new WrongPlace(`Edit ${other.edit} already changes this picture.`, other.edit)
  const inTheWay = onPage.find(
    ({ effect }) =>
      effect.after && distance(effect.after, nearest) <= FARTHEST_THAT_GENOFFICE_FINDS_A_PICTURE,
  )
  if (inTheWay)
    throw new WrongPlace(
      `Edit ${inTheWay.edit} puts a picture at the same place. Pass this edit before that one.`,
      inTheWay.edit,
    )
  return nearest
}

export const PICTURE_EDITS: Readonly<Record<string, PdfRule>> = {
  addImageEdit: rule<{ input: Input }>(
    { input: INPUT },
    {},
    {
      rewritesPage: true,
      usage:
        '{input:{kind:"insertImage",pageIndex,image,rect,layer:"belowText"|"aboveText",rotate?}|{kind:"transformImage",pageIndex,oldRect,rect,layer?,quarterTurns?}|{kind:"replaceImage",pageIndex,oldRect,rect,image,layer?,quarterTurns?}|{kind:"deleteImage",pageIndex,oldRect}}',
      limits:
        '"image" is a PNG or a JPEG. "oldRect" is where `read` finds the picture, and "rect" is where it goes: the picture fills it, so keep the proportions of its sides. "quarterTurns" turns it to the right. On a page that is turned, an inserted picture stands upright, and one that replaces another lies as that one did. A picture in a part that is drawn more than once can not be changed.',
      problem: ({ input }) => 'rect' in input && isFlat(input.rect) && NO_ROOM,
      placesOf: ({ input }) => [
        placeOf({
          pageIndex: input.pageIndex,
          rect: input.kind === 'insertImage' ? input.rect : input.oldRect,
        }),
      ],
      prepare({ op, input }) {
        if (!('image' in input)) return { op, input }
        return { op, input: { ...input, image: pngOf(pixelsOf(input.image)) } }
      },
      effectOf({ input }, file, earlier) {
        const { pageIndex } = input
        const onPage = pageOf(file, pageIndex)
        const before = input.kind === 'insertImage' ? null : pictureAt(file, input, earlier)
        const after = input.kind === 'deleteImage' ? null : input.rect
        if (after) assertOnPage(onPage, [after.slice(0, 2), after.slice(2)])
        return {
          ...{ kind: 'picture', page: pageIndex, before, after },
          ...('layer' in input && { layer: input.layer }),
          ...(input.kind === 'transformImage' && { quarterTurns: input.quarterTurns ?? 0 }),
        }
      },
      requestOf({ input }, file) {
        const edit = input as ImageEditInput
        const { rotation } = pageOf(file, edit.pageIndex)
        return {
          imageEdits: [
            edit.kind === 'insertImage' ? { ...edit, rotate: edit.rotate ?? rotation } : edit,
          ],
        }
      },
    },
  ),
}
