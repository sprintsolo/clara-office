import { language } from '../runtime/language'

export type Editor = 'Word' | 'Excel' | 'PowerPoint'

const KOREAN_NAMES: Record<Editor, string> = {
  Word: '워드',
  Excel: '엑셀',
  PowerPoint: '파워포인트',
}
const inEnglish = (editor: Editor) => ({
  title: 'This file cannot be opened',
  otherKind: `The ${editor} editor does not open files of this kind.`,
  tooLarge: 'It is too large.',
  unreadable: 'It is damaged or not a document the editor can read.',
  onlyOneOpened: {
    title: 'Only one file was opened',
    detail: 'The window shows one document. Open the others one at a time.',
  },
})
const inKorean = (editor: Editor): ReturnType<typeof inEnglish> => ({
  title: '파일을 열 수 없습니다',
  otherKind: `${KOREAN_NAMES[editor]} 편집기가 여는 종류의 파일이 아닙니다.`,
  tooLarge: '파일이 너무 큽니다.',
  unreadable: `파일이 손상되었거나 ${KOREAN_NAMES[editor]} 편집기가 읽을 수 없는 문서입니다.`,
  onlyOneOpened: {
    title: '파일을 하나만 열었습니다',
    detail: '한 창에는 문서가 하나만 열립니다. 나머지는 하나씩 열어 주세요.',
  },
})
export const refusalsIn = language.startsWith('ko') ? inKorean : inEnglish

const LIMIT_EXCEEDED = [
  /^(?:Error: )?(?:zip|pptx) rejected: .*(?:limit \d|\d limit)/,
  /^(?:Error: )?parse worker failed/,
  /too large|too many ZIP entries|part limit|patch limit/,
  /\(\d+\.\d MB\)$/,
]
export const reasonOf = (error: unknown): 'tooLarge' | 'unreadable' =>
  error instanceof RangeError || LIMIT_EXCEEDED.some((limit) => limit.test(String(error)))
    ? 'tooLarge'
    : 'unreadable'
