import { certSignStringsFor as originalFor } from '../../../apps/pdf/src/renderer/i18n/cert-sign-strings'

type Strings = ReturnType<typeof originalFor>

const en = {
  certErrFailed:
    'The signed copy could not be made or stored. The PDF may be damaged or too large, and stays as it was',
  sigStatusWarning: 'Needs your attention',
  sigCoversPart: 'Not the whole document',
  sigChainTrusted: 'Chain reaches a root on the Mozilla list',
  sigChainUntrusted: 'No valid chain to a root on the Mozilla list',
  sigTrustRoots:
    'Trust is judged by the list of root certificates that Mozilla trusts for e-mail, as it was when this version of the editor was made. It is not judged by the certificates of this computer, nor by the Adobe AATL or EU trusted lists for document signing.',
  sigProblemUntrusted: 'No valid chain leads from the certificate to a root on the Mozilla list',
  sigProblemExpired:
    'The certificate has expired, and nobody confirms that it was valid when it was used to sign',
}
const zh: typeof en = {
  certErrFailed: '无法生成或保存签名副本。该 PDF 可能已损坏或过大，原文件保持不变',
  sigStatusWarning: '需要留意',
  sigCoversPart: '并非整个文档',
  sigChainTrusted: '证书链指向 Mozilla 列表中的根证书',
  sigChainUntrusted: '没有通往 Mozilla 列表中根证书的有效证书链',
  sigTrustRoots:
    '信任判断依据此版本编辑器制作时 Mozilla 信任用于电子邮件的根证书列表，而非本机的证书，也非 Adobe AATL 或欧盟文档签名信任列表。',
  sigProblemUntrusted: '该证书没有通往 Mozilla 列表中根证书的有效证书链',
  sigProblemExpired: '证书已过期，且无法证实签名时证书仍然有效',
}
const zhTW: typeof en = {
  certErrFailed: '無法產生或儲存簽署副本。該 PDF 可能已損毀或過大，原檔案保持不變',
  sigStatusWarning: '需要留意',
  sigCoversPart: '並非整份文件',
  sigChainTrusted: '憑證鏈指向 Mozilla 清單中的根憑證',
  sigChainUntrusted: '沒有通往 Mozilla 清單中根憑證的有效憑證鏈',
  sigTrustRoots:
    '信任判斷依據此版本編輯器製作時 Mozilla 信任用於電子郵件的根憑證清單，而非本機的憑證，也非 Adobe AATL 或歐盟文件簽署信任清單。',
  sigProblemUntrusted: '該憑證沒有通往 Mozilla 清單中根憑證的有效憑證鏈',
  sigProblemExpired: '憑證已過期，且無法證實簽署時憑證仍然有效',
}
const translated: Record<string, typeof en> = { zh, 'zh-TW': zhTW }

export const certSignStringsFor = (language: string): { [Key in keyof Strings]: string } => ({
  ...originalFor(language),
  ...(translated[language] ?? en),
})
