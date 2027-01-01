const FAMILY_NAMES =
  /^(?:남궁|제갈|황보|선우|독고|[김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노류곽엄])/
const RARER_FAMILY_NAMES =
  /^[차구민성우지진주방천변함공현여설마하길원표도소석선위채염반명기왕금옥육인맹제모탁국추연라봉]/
const FIRST_SYLLABLES =
  '가강건겸경관광교규근금기길나남다대덕도동두란래령리마만명무문미민범병보복봉빈상새서석선성세소솔수숙순슬승시신아안애양여연영예오옥완용우운웅원유윤율은의이인일자재정제조종주준중지진찬창채천철초춘충태하학한해향현형혜호홍화환효후훈흥희'
const LAST_SYLLABLES =
  '건결경곤관광구국권규균근기길나남덕돈동라란람랑래려련례록룡린림만명모미민배범별병복봉빈삼상서석선섭성세솔수숙순슬승식신실아안애양연열영엽예옥온완용우욱운웅원유윤율은인일임자재정제종주준중지진찬창채천철춘탁태택평표필하학헌혁현협형혜호홍화환효훈휘흔희'
const ENDINGS_OF_OTHER_WORDS = '국권기나별선성세안원율은인일자주지하형화'
const GIVEN_NAMES = new Set(
  '가람 고은 나루 나리 노을 다솔 다솜 다운 단비 루리 마루 미리 바다 보검 보라 봄이 빛나 새롬 새봄 샛별 소담 솔비 슬기 아라 아름 예솔 우람 유리 은결 은비 은별 은솔 장훈 초롱 하나 하늘 하람 한결 한별 한솔'.split(
    ' ',
  ),
)
const OTHER_WORDS = new Set(
  '강남구 강원도 고령자 고시원 고시하 고양이 고용인 고용주 공무상 공정표 구성표 권리자 권한은 기관명 기다려 기다리 기준표 노동자 노숙인 도서관 도우미 모서리 문자열 문화재 민원실 반자동 배상하 배우자 서기관 서명은 서명자 서초구 선순환 소규모 손상하 송신하 신고인 안전성 안정성 양도인 양도하 양성하 양수인 어두운 오남용 원자재 위아래 유형별 유효성 이동하 이미지 이상은 이상인 이용자 이용하 이정표 이주민 이하인 이해하 임금은 임대인 장관은 장애인 전문성 전문은 전문화 전세권 전시관 전시하 전용은 전환은 전환하 정규식 정도하 정보화 정상인 정하기 정하지 정해서 정해진 제자리 조건은 조정은 조정하 주소록 지하철 최소화 최신성 최우선 하도록 허가제 허용하'.split(
    ' ',
  ),
)

export function isKoreanName(letters: string): boolean {
  if (OTHER_WORDS.has(letters)) return false
  const [family] = FAMILY_NAMES.exec(letters) ?? []
  const [rarer] = RARER_FAMILY_NAMES.exec(letters) ?? []
  const given = letters.slice((family ?? rarer)?.length)
  const [first, last, ...more] = given
  if (!(family ?? rarer) || !first || !last || more.length) return false
  if (GIVEN_NAMES.has(given)) return true
  return (
    FIRST_SYLLABLES.includes(first) &&
    LAST_SYLLABLES.includes(last) &&
    (!!family || !ENDINGS_OF_OTHER_WORDS.includes(last))
  )
}
