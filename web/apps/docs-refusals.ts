import { inChosenLanguage } from '../runtime/language'
import { inEnglish, inKorean, reasonOf } from './refusals'

export const REFUSALS = inChosenLanguage({
  en: {
    ...inEnglish('Word'),
    hancom: 'Hancom documents are not supported. Save it as .docx in Hancom Office first.',
  },
  ko: {
    ...inKorean('Word'),
    hancom: '한컴 문서는 지원하지 않습니다. 먼저 한컴오피스에서 .docx로 저장해 주세요.',
  },
})
export type Refusal = Exclude<
  keyof typeof REFUSALS,
  'title' | 'notSaved' | 'leftOut' | 'notHere' | 'canceled'
>

export const inPlainWords = (error: unknown): Error =>
  new Error(REFUSALS[reasonOf(error)], { cause: error })
