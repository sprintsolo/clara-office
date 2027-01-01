import * as original from '../../../apps/pdf/src/main/image-edit'
import type { AnnotDeleteInput } from '../../../apps/pdf/src/shared/ipc'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { isAsSaved } from '../../apps/pdf-new-text'
import { around, whereTheyDiffer, writtenAsSaved } from '../../apps/pdf-text-as-saved'
import { unlockedIfPdfiumRefusesLock } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/image-edit'

export const verifyImageEdits: typeof original.verifyImageEdits = async (saved, edits, password) =>
  original.verifyImageEdits(
    await unlockedIfPdfiumRefusesLock(saved, password, loadPdfium),
    edits,
    password,
  )

const WIDEST = 2800

/** GenOffice draws the annotations of the page only when it leaves one out. */
const LEAVES_NONE_OUT: AnnotDeleteInput = {
  pageIndex: 0,
  objNum: 0,
  subtype: 'highlight',
  quadPoints: [NaN],
  rect: [0, 0, 0, 0],
}

export const renderPagePreviewPng: typeof original.renderPagePreviewPng = async (file, request) => {
  const { excludeText = [], excludeAnnots = [], pageIndex, pxWidth } = request
  const asSaved = excludeText.filter(isAsSaved)
  if (!asSaved.length) return original.renderPagePreviewPng(file, request)
  const written = await writtenAsSaved(
    file,
    asSaved.map((edit) => ({ ...edit, pageIndex })),
  )
  const clip = around(request.clip, await whereTheyDiffer(file, written.file, request))
  const preview = await original.renderPagePreviewPng(written.file, {
    ...request,
    clip,
    pxWidth: Math.min(WIDEST, Math.ceil((pxWidth * clip.width) / request.clip.width)),
    excludeAnnots: [LEAVES_NONE_OUT, ...excludeAnnots],
    excludeText: excludeText.filter((edit) => !isAsSaved(edit)),
  })
  if (!preview) return null
  const erased = preview.textErased.values()
  const textErased = excludeText.map((edit) =>
    isAsSaved(edit) ? written.isWritten(edit) : erased.next().value!,
  )
  return { ...preview, textErased, clip }
}
