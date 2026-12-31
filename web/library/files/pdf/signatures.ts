import type { PdfSignatureInfo, PdfSignatureProblem } from '../../../../apps/pdf/src/shared/ipc'
import { readPdfSignatures } from '../../../pdf/signatures'
import type { PdfSignature } from '../contract'

export const ADDED_TO: PdfSignatureProblem = 'document-changed-after-signing'

function stateOf({ status, problems }: PdfSignatureInfo): PdfSignature['state'] {
  if (status === 'invalid') return 'broken'
  if (problems.includes('unsupported-algorithm')) return 'unknown'
  return problems.includes(ADDED_TO) ? 'addedTo' : 'intact'
}

const isKnownToBeAddedTo = (info: PdfSignatureInfo) =>
  stateOf(info) === 'unknown' && info.subFilter !== '' && !info.coversWholeDocument

const asAnswered = (info: PdfSignatureInfo): PdfSignature => ({
  place: { field: info.fieldName },
  ...(info.pageIndex >= 0 && { page: info.pageIndex }),
  kind: info.kind,
  state: stateOf(info),
  trusted: info.trusted,
  problems: [
    ...info.problems.filter((problem) => problem !== ADDED_TO),
    ...(isKnownToBeAddedTo(info) ? [ADDED_TO] : []),
  ],
  ...(info.signer && { signer: info.signer.commonName }),
  ...(info.signingTime && { signedAt: info.signingTime }),
  ...(info.certifiedLevel && { certifies: info.certifiedLevel }),
})

export const signaturesOf = async (file: Uint8Array): Promise<PdfSignature[]> =>
  (await readPdfSignatures(file)).map(asAnswered)
