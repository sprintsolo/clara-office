import { PDFDocument } from 'pdf-lib'
import type { PdfProtection } from '../../../../apps/pdf/src/main/pdf-crypt'
import { shrinkDocument } from '../../../../apps/pdf/src/main/pdf-shrink'
import {
  mergePagesBytes,
  setPageSizeIn,
  splitPagesBytes,
  type MergePagesOptions,
} from '../../../../apps/pdf/src/main/save-pdf'
import { withDrawnAnnotations } from '../../../pdf/drawn-annotations'
import { hasHiddenLayers } from '../../../pdf/layers'
import { scalePatternsOf } from '../../../pdf/patterns'
import { dropWhatNothingRefersTo } from '../../../pdf/unreferenced'
import type { PdfRect } from '../contract'
import { EditRefused, WrongPlace } from '../editing'
import { flag, integer, list, object, oneOf, password } from '../fields'
import { ofKind, type Effect, type Expected } from './effect'
import { formOf } from './form'
import { whyNotLockedWith } from './passwords'
import { isTurnedOver, page, pageOf, rect, rule, WRONG_WAY, type PdfRule } from './rule'

type Permissions = PdfProtection['permissions']

const WOULD_SHOW_LAYERS =
  'The pages have layers that are switched off, and what is on them would be seen in the new file.'
function assertHidesNoLayers(document: PDFDocument): void {
  if (hasHiddenLayers(document))
    throw new EditRefused({ status: 'unsupported', edit: 0, reason: WOULD_SHOW_LAYERS })
}

const PAPER_IN_POINTS = {
  A3: [842, 1191],
  A4: [595, 842],
  A5: [420, 595],
  Letter: [612, 792],
  Legal: [612, 1008],
} as const
const HIDES_ONLY =
  'What is outside is hidden and stays in the file, where other programs can show and read it.'

function resize(document: PDFDocument, [width, height]: readonly [number, number]): void {
  const pages = document.getPages().map((page) => ({ page, before: page.getMediaBox() }))
  setPageSizeIn(document, width, height)
  for (const { page, before } of pages) {
    const now = page.getMediaBox()
    const scale = Math.min(now.width / before.width, now.height / before.height)
    if (scale !== 1) scalePatternsOf(page, scale)
  }
}

async function shrunk(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  shrinkDocument(document)
  dropWhatNothingRefersTo(document)
  return document.save({ useObjectStreams: true, updateFieldAppearances: false })
}

const isInside = ([left, bottom, right, top]: PdfRect, box: PdfRect) =>
  left >= box[0] && bottom >= box[1] && right <= box[2] && top <= box[3]

const REWRITES_OR_CROPS = ['crop', 'text', 'picture'] as const
export function assertNotCroppedAndRewritten(effect: Effect, earlier: readonly Expected[]): void {
  const mine = REWRITES_OR_CROPS.find((kind) => kind === effect.kind)
  if (!mine || !('page' in effect)) return
  const { page } = effect
  const others = mine === 'crop' ? REWRITES_OR_CROPS : (['crop'] as const)
  const other = others.flatMap((kind) => ofKind(earlier, kind, page))[0]
  if (other)
    throw new WrongPlace(
      `Edit ${other.edit} changes page ${page} as well. Crop the page in a call of its own.`,
      other.edit,
    )
}

function assertNotProtected(earlier: readonly Expected[]): void {
  const [other] = ofKind(earlier, 'protection')
  if (other)
    throw new WrongPlace(`Edit ${other.edit} sets or removes the password already.`, other.edit)
}

type Protection = {
  userPassword: string
  ownerPassword?: string
  permissions?: Partial<Permissions>
}
const asLocked = ({
  userPassword,
  ownerPassword = userPassword,
  permissions,
}: Protection): Required<PdfProtection> => ({
  userPassword,
  ownerPassword,
  permissions: {
    printing: permissions?.printing ?? true,
    modifying: permissions?.modifying ?? true,
    annotating: permissions?.annotating ?? true,
    copying: permissions?.copying ?? true,
  },
})

export const FILE_EDITS: Readonly<Record<string, PdfRule>> = {
  cropPages: rule<{ rect: PdfRect; pages?: number[] }>(
    { rect },
    { pages: list(page, 1) },
    {
      usage: '{rect:[left,bottom,right,top],pages?:[0,…]}',
      limits: `Without "pages", every page is cropped. A page whose text or pictures change in the same list can not be. ${HIDES_ONLY}`,
      problem: ({ rect }) =>
        (isTurnedOver(rect) || rect[0] === rect[2] || rect[1] === rect[3]) && WRONG_WAY,
      placesOf: ({ rect, pages = [] }) => pages.map((page) => ({ page, rect })),
      effectOf({ rect, pages }, file) {
        const named = [...new Set(pages ?? file.pages.keys())]
        return named.map((index) => {
          const { box } = pageOf(file, index)
          if (!isInside(rect, box))
            throw new WrongPlace(`This is not all on page ${index}, which is ${box.join(', ')}.`)
          return { kind: 'crop', page: index, box: rect }
        })
      },
      requestOf: ({ rect: [left, bottom, right, top], pages }) => ({
        changeDocument(document) {
          for (const index of pages ?? document.getPageIndices())
            document.getPage(index).setCropBox(left, bottom, right - left, top - bottom)
        },
      }),
    },
  ),
  setPageSize: rule<{ size: keyof typeof PAPER_IN_POINTS }>(
    { size: oneOf(Object.keys(PAPER_IN_POINTS)) },
    {},
    {
      usage: '{size:"A3"|"A4"|"A5"|"Letter"|"Legal"}',
      limits:
        'Every page becomes upright paper of this size, with all that is on it made larger or smaller to fit. What was cropped is seen again, unless the page is of this size already.',
      standsAlone: true,
      placesOf: () => [],
      effectOf: ({ size }) => ({
        kind: 'size',
        width: PAPER_IN_POINTS[size][0],
        height: PAPER_IN_POINTS[size][1],
      }),
      requestOf: ({ size }) => ({
        changeDocument: (document) => resize(document, PAPER_IN_POINTS[size]),
      }),
    },
  ),
  mergePages: rule<Pick<MergePagesOptions, 'perSheet'> & Partial<MergePagesOptions>>(
    { perSheet: integer(2, 16) },
    { direction: oneOf(['horizontal', 'vertical']), separator: flag },
    {
      usage: '{perSheet,direction?:"horizontal"|"vertical",separator?}',
      limits:
        'Puts so many pages on each sheet, in rows, or in columns with "vertical". "separator" draws a line between them. What was cropped is seen again.',
      standsAlone: true,
      placesOf: () => [],
      effectOf: ({ perSheet }) => ({ kind: 'sheets', perSheet }),
      requestOf: ({ perSheet, direction = 'horizontal', separator = false }) => ({
        async remake(file) {
          const document = await PDFDocument.load(file, { updateMetadata: false })
          assertHidesNoLayers(document)
          formOf(document)
          const drawn = await withDrawnAnnotations(document)
          return mergePagesBytes(drawn, { perSheet, direction, separator })
        },
      }),
    },
  ),
  splitPages: rule<{ perPage: 2 | 4 | 9 }>(
    { perPage: oneOf([2, 4, 9]) },
    {},
    {
      usage: '{perPage:2|4|9}',
      limits: `Makes so many pages of each, in rows. ${HIDES_ONLY}`,
      standsAlone: true,
      placesOf: () => [],
      effectOf: ({ perPage }) => ({ kind: 'parts', perPage }),
      requestOf: ({ perPage }) => ({
        async remake(file) {
          assertHidesNoLayers(await PDFDocument.load(file, { updateMetadata: false }))
          return splitPagesBytes(file, perPage)
        },
      }),
    },
  ),
  reduceFileSize: rule(
    {},
    {},
    {
      usage: '{}',
      limits:
        'Pictures of more than 2,480 pixels in width or height can become smaller. Photos in JPEG stay as they are. It fails when the file would not be smaller.',
      standsAlone: true,
      placesOf: () => [],
      effectOf: () => ({ kind: 'smaller' }),
      requestOf: () => ({ remake: shrunk }),
    },
  ),
  setProtection: rule<Protection>(
    { userPassword: password },
    {
      ownerPassword: password,
      permissions: object({}, { printing: flag, modifying: flag, annotating: flag, copying: flag }),
    },
    {
      usage:
        '{userPassword,ownerPassword?,permissions?:{printing?,modifying?,annotating?,copying?}}',
      limits:
        '"userPassword" opens the file, and "ownerPassword" also changes what it permits. What "permissions" does not name is permitted. A file that is locked already needs the password of its owner in the request.',
      problem: (edit) => whyNotLockedWith(asLocked(edit)),
      placesOf: () => [],
      effectOf(edit, _, earlier) {
        assertNotProtected(earlier)
        return { kind: 'protection', protection: asLocked(edit) }
      },
      requestOf: () => ({}),
    },
  ),
  removeProtection: rule(
    {},
    {},
    {
      usage: '{}',
      limits: 'It needs the password of the owner in the request.',
      placesOf: () => [],
      effectOf(_, __, earlier) {
        assertNotProtected(earlier)
        return { kind: 'protection', protection: null }
      },
      requestOf: () => ({}),
    },
  ),
}
