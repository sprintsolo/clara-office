import { language } from '../runtime/language'

const SENTENCES = {
  en: {
    title: 'This file cannot be opened',
    hancom: 'Hancom documents are not supported. Save it as .docx in Hancom Office first.',
    otherKind: 'The Word editor does not open files of this kind.',
    password: 'It is protected with a password. Remove the password in Word first.',
    tooLarge: 'It is too large.',
    unreadable: 'It is damaged or not a document the editor can read.',
  },
  ko: {
    title: '파일을 열 수 없습니다',
    hancom: '한컴 문서는 지원하지 않습니다. 먼저 한컴오피스에서 .docx로 저장해 주세요.',
    otherKind: '워드 편집기가 여는 종류의 파일이 아닙니다.',
    password: '암호로 보호된 문서입니다. 먼저 Word에서 암호를 해제해 주세요.',
    tooLarge: '파일이 너무 큽니다.',
    unreadable: '파일이 손상되었거나 워드 편집기가 읽을 수 없는 문서입니다.',
  },
}
export const REFUSALS = SENTENCES[language.startsWith('ko') ? 'ko' : 'en']
export type Refusal = Exclude<keyof typeof REFUSALS, 'title'>

const LIMIT_EXCEEDED = /^(?:Error: )?(?:zip rejected: .*(?:limit \d|\d limit)|parse worker failed)/
const reasonOf = (error: unknown): Refusal =>
  error instanceof RangeError || LIMIT_EXCEEDED.test(String(error)) ? 'tooLarge' : 'unreadable'
export const inPlainWords = (error: unknown): Error =>
  new Error(REFUSALS[reasonOf(error)], { cause: error })
