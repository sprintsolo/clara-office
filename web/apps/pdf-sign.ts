import { PDF_CHANNELS, type SignWithCertificateResult } from '../../apps/pdf/src/shared/ipc'
import { readPdfSignaturesAt } from '../pdf/signatures'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import { inChosenLanguage } from '../runtime/language'
import { readFileSync, rmSync } from '../runtime/node/fs'
import { shownPdf } from './pdf-document'
import { applicationHasShownPdf } from './pdf-kept-writes'

const BROKEN_BY_ONE_MORE_SIGNATURE = inChosenLanguage({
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
const BYTES_BEFORE_THE_PDF = inChosenLanguage({
  en: {
    title: 'This PDF cannot be signed',
    detail:
      'The file has other data before the beginning of the PDF, and some programs could not open a signed copy. Save it with the program that made it, and sign the new file. The PDF stays as it was.',
  },
  ko: {
    title: '이 PDF에는 서명할 수 없습니다',
    detail:
      '파일에서 PDF가 시작하기 전에 다른 데이터가 있어, 서명한 사본을 열지 못하는 프로그램이 있습니다. 이 파일을 만든 프로그램에서 다시 저장한 뒤 새 파일에 서명하세요. 문서는 그대로 두었습니다.',
  },
})

async function whyNotToSign(path: string) {
  if ((readFileSync(path) as Buffer).toString('latin1', 0, 5) !== '%PDF-')
    return BYTES_BEFORE_THE_PDF
  const signatures = await readPdfSignaturesAt(path)
  return signatures.some(({ certifiedLevel }) => certifiedLevel === 1)
    ? BROKEN_BY_ONE_MORE_SIGNATURE
    : undefined
}

let certificatePath: string | undefined
function forgetCertificate(): void {
  if (certificatePath) rmSync(certificatePath)
  certificatePath = undefined
}

let signedCopyPath: string | undefined
export const isSignedCopy = (path: string): boolean => path === signedCopyPath

const { showOpenDialog, showSaveDialog } = dialog
const optionsOf = (args: unknown[]) =>
  args.at(-1) as { filters?: { extensions: string[] }[]; defaultPath?: string }
dialog.showOpenDialog = async (...args) => {
  const answer = await showOpenDialog(...args)
  const [path] = answer.filePaths
  const isCertificate = optionsOf(args).filters?.some(({ extensions }) =>
    extensions.includes('p12'),
  )
  if (isCertificate && path) {
    forgetCertificate()
    certificatePath = path
  }
  return answer
}
dialog.showSaveDialog = async (...args) => {
  const answer = await showSaveDialog(...args)
  if (optionsOf(args).defaultPath?.endsWith('-signed.pdf')) signedCopyPath = answer.filePath
  else if (isSignedCopy(answer.filePath)) signedCopyPath = undefined
  return answer
}

export function signWithCertificateFiles(): void {
  wrapHandler(PDF_CHANNELS.pickCertificate, (pick) => async (...args) => {
    const reason = await whyNotToSign(shownPdf().path)
    if (!reason) return pick(...args)
    dialog.showErrorBox(reason.title, reason.detail)
    return null
  })
  wrapHandler(PDF_CHANNELS.signWithCertificate, (sign) => async (...args) => {
    const result = (await sign(...args)) as SignWithCertificateResult
    if (result.ok) applicationHasShownPdf()
    return result
  })
  ipcMain.on(PDF_CHANNELS.releaseCertificate, forgetCertificate)
}
