import { inChosenLanguage } from '../runtime/language'
import type { Refusal } from '../runtime/protocol'

export const LARGEST_FILE = 512 * 1024 * 1024

export type Editor = 'Word' | 'Excel' | 'PowerPoint' | 'PDF'

const KOREAN_NAMES: Record<Editor, string> = {
  Word: '워드',
  Excel: '엑셀',
  PowerPoint: '파워포인트',
  PDF: 'PDF',
}
export const inEnglish = (editor: Editor) => ({
  title: 'This file cannot be opened',
  otherKind: `The ${editor} editor does not open files of this kind.`,
  tooLarge: 'It is too large.',
  canceled: 'Opening it was cancelled.',
  password: `It is protected with a password. Remove the password in ${editor} first.`,
  unreadable: 'It is damaged or not a document the editor can read.',
  notSaved: {
    title: 'This file was not opened',
    detail: 'The present document was changed or could not be saved. Open the file again.',
  },
  leftOut: {
    title: 'These files were not opened',
    detail: 'The window shows one document. Drop the files one at a time.',
  },
  notHere: {
    title: 'These files were not opened',
    detail: 'The page around this editor decides which document it shows.',
  },
})
export const inKorean = (editor: Editor): ReturnType<typeof inEnglish> => ({
  title: '파일을 열 수 없습니다',
  otherKind: `${KOREAN_NAMES[editor]} 편집기가 여는 종류의 파일이 아닙니다.`,
  tooLarge: '파일이 너무 큽니다.',
  canceled: '여는 것을 취소했습니다.',
  password: `암호로 보호된 문서입니다. 먼저 ${editor}에서 암호를 해제해 주세요.`,
  unreadable: `파일이 손상되었거나 ${KOREAN_NAMES[editor]} 편집기가 읽을 수 없는 문서입니다.`,
  notSaved: {
    title: '파일을 열지 않았습니다',
    detail: '지금 문서가 그 사이에 바뀌었거나 저장되지 않았습니다. 다시 열어 주세요.',
  },
  leftOut: {
    title: '열지 않은 파일이 있습니다',
    detail: '한 창에는 문서가 하나만 열립니다. 하나씩 놓아 주세요.',
  },
  notHere: {
    title: '열지 않은 파일이 있습니다',
    detail: '이 편집기에 어떤 문서를 열지는 편집기를 담은 페이지가 정합니다.',
  },
})
export const refusalsIn = (editor: Editor) =>
  inChosenLanguage({ en: inEnglish(editor), ko: inKorean(editor) })

export const REASONS = {
  otherKind: 'unsupported-type',
  hancom: 'unsupported-type',
  tooLarge: 'too-large',
  unreadable: 'damaged',
  password: 'password-protected',
  canceled: 'canceled',
} satisfies Record<string, Refusal>

const LIMIT_EXCEEDED = [
  /^(?:Error: )?(?:zip|pptx) rejected: .*(?:limit \d|\d limit)/,
  /^(?:Error: )?parse worker failed/,
  /too large|too many ZIP entries|part limit|patch limit/,
  /\(\d+\.\d MB\)$/,
]
export function reasonOf(error: unknown): 'tooLarge' | 'unreadable' | 'password' {
  const message = String(error)
  if (/password protected/.test(message)) return 'password'
  const isTooLarge =
    error instanceof RangeError || LIMIT_EXCEEDED.some((limit) => limit.test(message))
  return isTooLarge ? 'tooLarge' : 'unreadable'
}
