import { fold } from './folded'

const FAMILY_NAMES =
  /^(?:남궁|제갈|황보|선우|독고|[김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노류곽엄])/
const FIRST_SYLLABLES =
  '가강건겸경관광교규근금기길나남다대덕도동두란래령리마만명무문미민범병보복봉빈상새서석선성세소솔수숙순슬승시신아안애양여연영예오옥완용우운웅원유윤율은의이인일자재정제조종주준중지진찬창채천철초춘충태하학한해향현형혜호홍화환효후훈흥희'
const LAST_SYLLABLES =
  '건결경곤관광구국권규균근기길나남덕돈동라란람랑래려련례록룡린림만명모미민배범별병복봉빈삼상서석선섭성세솔수숙순슬승식신실아안애양연열영엽예옥온완용우욱운웅원유윤율은의이인일임자재정제종주준중지진찬창채천철춘탁태택평표필하학헌혁현협형혜호홍화환효훈휘흔희'
const WORDS_OF_CONTRACTS = new Set([
  '임대인',
  '양도인',
  '양수인',
  '이용자',
  '서명자',
  '고용주',
  '고용인',
])

export function isKoreanName(letters: string): boolean {
  const [family] = FAMILY_NAMES.exec(letters) ?? []
  if (!family || WORDS_OF_CONTRACTS.has(letters)) return false
  const [first, last, ...more] = letters.slice(family.length)
  return (
    !!first &&
    !!last &&
    !more.length &&
    FIRST_SYLLABLES.includes(first) &&
    LAST_SYLLABLES.includes(last)
  )
}

const CAPITAL_WORDS =
  /(?<![\p{L}\p{M}\p{Nd}])\p{Lu}[\p{L}\p{M}'’.-]*(?:\s+\p{Lu}[\p{L}\p{M}'’.-]*)+/gu
const NOT_IN_NAMES = new Set(
  'a all an and any as at by each every for from if in it my no not of on or our per that the these this those to we with you your'.split(
    ' ',
  ),
)
const MOST_IN_NAME = 3

export const namesIn = (text: string): string[][] =>
  (text.match(CAPITAL_WORDS) ?? [])
    .map((words) => words.split(/\s+/))
    .filter(
      (words) =>
        words.length <= MOST_IN_NAME && !words.some((word) => NOT_IN_NAMES.has(fold(word).letters)),
    )
