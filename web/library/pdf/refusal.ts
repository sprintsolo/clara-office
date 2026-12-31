import type { Failed, Refusal } from '../files/contract'
import { notOpenedBy } from '../files/recognise'
import { NotOpened, PageNotRead } from './open'
import { TooLargeForPdfium } from './pdfium'

const notRead = (reason: string, places: Failed['places'] = []): Failed => ({
  status: 'failed',
  edit: null,
  step: 'open',
  earlierEdit: null,
  reason,
  places,
})

export function refusalOf(error: unknown, password: string | undefined): Refusal {
  if (error instanceof TooLargeForPdfium)
    return { status: 'tooLarge', limit: 'size', reason: error.message }
  if (error instanceof PageNotRead) return notRead(error.message, [{ page: error.page }])
  if (error instanceof WebAssembly.RuntimeError)
    return notRead('PDFium stopped while it read the file, which may be damaged.')
  if (!(error instanceof NotOpened)) throw error
  if (error.obstacle === 'damage') return notRead('The file is damaged and can not be read.')
  if (error.obstacle === 'lock without a password')
    return {
      status: 'unsupported',
      edit: null,
      reason: 'The file is locked in a way that has no password, such as with a certificate.',
    }
  return notOpenedBy(password)
}
