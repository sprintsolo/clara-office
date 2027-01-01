import * as original from '../../../apps/pdf/src/main/image-edit'
import type { AnnotDeleteInput } from '../../../apps/pdf/src/shared/ipc'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { isFromAgent } from '../../apps/pdf-agent-text'
import { union, whereTheyDiffer, writtenAsSaved } from '../../apps/pdf-text-as-saved'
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
const MATCHES_NO_ANNOTATION: AnnotDeleteInput = {
  pageIndex: 0,
  objNum: 0,
  subtype: 'highlight',
  quadPoints: [NaN],
  rect: [0, 0, 0, 0],
}

export const renderPagePreviewPng: typeof original.renderPagePreviewPng = async (file, request) => {
  const { excludeText = [], excludeAnnots = [], pageIndex, pxWidth } = request
  const ofAgents = excludeText.filter(isFromAgent)
  if (!ofAgents.length) return original.renderPagePreviewPng(file, request)
  const written = await writtenAsSaved(
    file,
    ofAgents.map((edit) => ({ ...edit, pageIndex })),
  )
  const clip = union(request.clip, await whereTheyDiffer(file, written.bytes, request))
  const preview = await original.renderPagePreviewPng(written.bytes, {
    ...request,
    clip,
    pxWidth: Math.min(WIDEST, Math.ceil((pxWidth * clip.width) / request.clip.width)),
    excludeAnnots: [MATCHES_NO_ANNOTATION, ...excludeAnnots],
    excludeText: excludeText.filter((edit) => !isFromAgent(edit)),
  })
  if (!preview) return null
  const erased = preview.textErased.values()
  const textErased = excludeText.map((edit) => isFromAgent(edit) || erased.next().value!)
  return { ...preview, textErased, clip }
}
