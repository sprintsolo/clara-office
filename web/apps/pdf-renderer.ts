import { flushSync } from 'react-dom'
import { followChangesOfFile } from './pdf-file-changes'
import { exportFromWordWhenAsked } from './pdf-hidden-word'
import { tellWhenSignaturesAreNotKept } from './pdf-kept-signatures'
import { drawKoreanLettersOnPictures } from './pdf-letters-on-pictures'
import { refuseFieldsWithoutFont } from './pdf-letters-without-font'
import { answerWhetherPdfCanBeRead } from './pdf-readable'
import { tellWorkerOfUnfinishedText } from './pdf-typing'

/** GenOffice keeps the name in React state, where a save right after a rename would still find the old one. */
const { onFileRenamed } = window.pdfApi
window.pdfApi.onFileRenamed = (handler) => onFileRenamed((path) => flushSync(() => handler(path)))

/** The file may be chosen after the person closed the dialog that asked for it, and GenOffice then keeps the certificate. */
const { pickCertificate, releaseCertificate } = window.pdfApi
window.pdfApi.pickCertificate = async () => {
  const picked = await pickCertificate()
  if (picked && !document.querySelector('.pdf-cert-dialog')) releaseCertificate(picked.certId)
  return picked
}

answerWhetherPdfCanBeRead()
followChangesOfFile()
tellWorkerOfUnfinishedText()
exportFromWordWhenAsked()
refuseFieldsWithoutFont()
drawKoreanLettersOnPictures()
tellWhenSignaturesAreNotKept()
await import('../../apps/pdf/src/renderer/main')
