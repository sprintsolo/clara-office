import { language } from '../runtime/language'
import { reasonOf, refusalsIn } from './refusals'

const SENTENCES = {
  en: {
    hancom: 'Hancom documents are not supported. Save it as .docx in Hancom Office first.',
  },
  ko: {
    hancom: '한컴 문서는 지원하지 않습니다. 먼저 한컴오피스에서 .docx로 저장해 주세요.',
  },
}
export const REFUSALS = {
  ...refusalsIn('Word'),
  ...SENTENCES[language.startsWith('ko') ? 'ko' : 'en'],
}
export type Refusal = Exclude<
  keyof typeof REFUSALS,
  'title' | 'notSaved' | 'leftOut' | 'notHere' | 'canceled'
>

export const inPlainWords = (error: unknown): Error =>
  new Error(REFUSALS[reasonOf(error)], { cause: error })
