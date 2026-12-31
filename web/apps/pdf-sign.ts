import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { readPdfSignaturesAt } from '../pdf/signatures'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import { WORK } from '../runtime/host'
import { inChosenLanguage } from '../runtime/language'
import { rmSync } from '../runtime/node/fs'
import { shownPdf } from './pdf-document'

const REFUSED_AS_CERTIFIED = inChosenLanguage({
  en: {
    title: 'This PDF cannot be signed',
    detail:
      'Its author certified it with "No changes allowed". One more signature would break that certification. The PDF stays as it was.',
  },
  ko: {
    title: '이 PDF에는 서명할 수 없습니다',
    detail:
      '작성자가 「변경 허용 안 함」으로 인증한 문서입니다. 서명을 더하면 그 인증이 깨집니다. 문서는 그대로 두었습니다.',
  },
})

let certificatePath: string | null = null
function forgetCertificate(): void {
  if (certificatePath) rmSync(certificatePath, { force: true })
  certificatePath = null
}

let isSigning = false
export const isSignedCopyBeingWritten = (): boolean => isSigning

export function signWithCertificateFiles(): void {
  wrapHandler(PDF_CHANNELS.pickCertificate, (pick) => async (...args) => {
    const signatures = await readPdfSignaturesAt(shownPdf().path)
    if (signatures.some(({ certifiedLevel }) => certifiedLevel === 1)) {
      dialog.showErrorBox(REFUSED_AS_CERTIFIED.title, REFUSED_AS_CERTIFIED.detail)
      return null
    }
    const picked = (await pick(...args)) as { fileName: string } | null
    if (!picked) return null
    const path = `${WORK}/${picked.fileName}`
    if (path !== certificatePath) forgetCertificate()
    if (path !== shownPdf().path) certificatePath = path
    return picked
  })
  ipcMain.on(PDF_CHANNELS.releaseCertificate, forgetCertificate)
  wrapHandler(PDF_CHANNELS.signWithCertificate, (sign) => async (...args) => {
    isSigning = true
    try {
      return await sign(...args)
    } finally {
      isSigning = false
    }
  })
}
