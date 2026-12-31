import { PDFDocument } from 'pdf-lib'
import { mayCarrySignature } from '../../../../apps/pdf/src/main/pdf-signatures'
import { isLocked } from '../../../pdf/lock'
import { refusalOf } from '../../pdf/refusal'
import { openSecond } from '../append/second'
import { EditRefused } from '../editing'
import { HAS_PASSWORD } from '../recognise'
import { lookAt, type Look } from './look'
import type { PdfRule } from './rule'

export const MADE_BY_XFA_REASON =
  'The pages are a form of the older kind XFA, which only its own programs show.'
const SIGNED_REASON = 'It is signed, and its pages would lose the signature in another file.'

export type AddedPdf = { bytes: Uint8Array; look: Look }

async function emptyPage(size: readonly [width: number, height: number]): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false })
  document.addPage([...size])
  return document.save()
}

const lookAtAdded = (bytes: Uint8Array) => lookAt(bytes, undefined, new Set())

/** A second file can be anything that a caller passes, and an answer about it names its edit. */
export async function openAdded(
  brought: ReturnType<NonNullable<PdfRule['brings']>>,
  edit: number,
): Promise<AddedPdf> {
  if ('emptyPage' in brought) {
    const bytes = await emptyPage(brought.emptyPage)
    return { bytes, look: await lookAtAdded(bytes) }
  }
  return openSecond(brought.file, edit, 'pdf', async (bytes) => {
    const unsupported = (reason: string) =>
      new EditRefused({ status: 'unsupported', edit, reason: `The second file: ${reason}` })
    if (await isLocked(bytes)) throw unsupported(HAS_PASSWORD)
    if (mayCarrySignature(bytes)) throw unsupported(SIGNED_REASON)
    const look = await lookAtAdded(bytes).catch((error: unknown) => {
      const refusal = refusalOf(error, undefined)
      throw new EditRefused('edit' in refusal ? { ...refusal, edit } : refusal)
    })
    if (look.isMadeByXfa) throw unsupported(MADE_BY_XFA_REASON)
    return { bytes, look }
  })
}
