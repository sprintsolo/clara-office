import { describe, expect, test } from 'vitest'
import { readingsOf } from '../pdf/redact/text-bytes'
import type { Gone } from '../pdf/redact/text-ranges'
import { searchFor } from '../pdf/redact/bytes-of-words'
import { wordsToFind } from '../pdf/redact/words'

function removed(marked: string, ...alsoShown: string[]) {
  const runs: { start: number; end: number }[] = []
  let text = ''
  for (const part of marked.split(/(\[[^\]]*\])/)) {
    const isRemoved = part.startsWith('[')
    const said = isRemoved ? part.slice(1, -1) : part
    if (isRemoved) runs.push({ start: text.length, end: text.length + said.length })
    text += said
  }
  const gone: Gone[] = [{ text, runs, parts: runs }]
  const left = marked.replace(/\[[^\]]*\]/g, '')
  return wordsToFind(gone, [left, ...alsoShown])
}

const NAME = 'Paid to [Harriet Blackwood] in May.'
const KOREAN = '성명 [제갈민서] 귀하'
const foundIn = (marked: string, text: string, ...alsoShown: string[]) =>
  removed(marked, ...alsoShown)
    .shown.find(text)
    .map(({ start, end }) => text.slice(start, end))

describe('a name that was removed is found', () => {
  test.each([
    ['in an address', 'https://hr.example.com/people/harriet-blackwood', 'harriet-blackwood'],
    ['behind percent signs', '?n=Harriet%20Blackwood&x', 'Harriet%20Blackwood'],
    ['with a plus sign', '?n=Harriet+Blackwood', 'Harriet+Blackwood'],
    ['in a name of a file', 'letter_harriet_blackwood_v2.docx', 'harriet_blackwood'],
    ['in one word', 'letterHarrietBlackwood.docx', 'HarrietBlackwood'],
    ['in one word without capitals', 'harrietblackwoodletter.pdf', 'harrietblackwood'],
    ['in capitals', 'FOR HARRIET BLACKWOOD ONLY', 'HARRIET BLACKWOOD'],
    ['over the end of a line', 'for Harriet\r\nBlackwood.', 'Harriet\r\nBlackwood'],
    ['parted at the end of a line', 'for Harriet Black-\nwood.', 'Harriet Black-\nwood'],
    ['with soft hyphens', 'Har\u00adriet Black\u00adwood', 'Har\u00adriet Black\u00adwood'],
    [
      'with letters that nobody sees',
      'Harriet\u200b Black\u200bwood',
      'Harriet\u200b Black\u200bwood',
    ],
    ['in HTML', 'Harriet&nbsp;Bl&#97;ckwood', 'Harriet&nbsp;Bl&#97;ckwood'],
    ['in a script', "'\\u0048arriet Blackwood'", '\\u0048arriet Blackwood'],
    ['in wide letters', 'Ｈａｒｒｉｅｔ　Ｂｌａｃｋｗｏｏｄ', 'Ｈａｒｒｉｅｔ　Ｂｌａｃｋｗｏｏｄ'],
    ['by its first word', 'Dear Harriet, thanks', 'Harriet'],
    ['by its last word', "Blackwood's copy", 'Blackwood'],
  ])('%s', (_, text, found) => expect(foundIn(NAME, text)).toEqual([found]))

  test.each([
    ['with an ending', '제갈민서는 동의한다', '제갈민서'],
    ['as a part of a name', '/people/제갈민서/사진', '제갈민서'],
    [
      'in letters that are written in parts',
      '제갈민서.hwp'.normalize('NFD'),
      '제갈민서'.normalize('NFD'),
    ],
    [
      'in UTF-8 behind percent signs',
      '/%EC%A0%9C%EA%B0%88%EB%AF%BC%EC%84%9C.pdf',
      '%EC%A0%9C%EA%B0%88%EB%AF%BC%EC%84%9C',
    ],
    ['in EUC-KR behind percent signs', '/%C1%A6%B0%A5%B9%CE%BC%AD.pdf', '%C1%A6%B0%A5%B9%CE%BC%AD'],
    [
      'in parts behind percent signs',
      encodeURI('/제갈민서.pdf'.normalize('NFD')),
      encodeURI('제갈민서'.normalize('NFD')),
    ],
    ['with a space inside', '제갈 민서', '제갈 민서'],
  ])('in Korean %s', (_, text, found) => expect(foundIn(KOREAN, text)).toEqual([found]))

  test('without the ending that it had', () => {
    expect(foundIn('[홍길동은] 갑이다', '작성자 홍길동')).toEqual(['홍길동'])
    expect(foundIn('[홍길동]은 갑이다', '홍길동이')).toEqual(['홍길동'])
  })

  test('without its accents, and with them', () => {
    expect(foundIn('[Zoë Müller] signed', 'zoe-muller.pdf')).toEqual(['zoe-muller'])
    expect(foundIn('[Zoe Muller] signed', 'Zoe\u0308 Müller')).toEqual(['Zoe\u0308 Müller'])
  })

  test.each([
    ['an address inside of an address', '?to=x%3Fn%3DZo%25C3%25AB%2520M%25C3%25BCller'],
    ['HTML that names its letters', 'Zo&euml; M&uuml;ller'],
    ['HTML inside of HTML', 'Zo&amp;euml; M&amp;#252;ller'],
    ['a string with octal codes', 'Zo\\353 M\\374ller'],
  ])('in %s', (_, text) => {
    const { hidden } = removed('[Zoë Müller] signed')
    expect(hidden.isIn(text)).toBe(true)
    expect(hidden.masked(text)).not.toMatch(/ller|Zo/)
  })

  test('as the whole word of which only a part was removed', () => {
    expect(foundIn('To H[arriet] now', 'Harriet')).toEqual(['Harriet'])
    expect(foundIn('To [Harriet Black]wood now', 'Mrs Blackwood')).toEqual(['Blackwood'])
  })

  test('as the whole word when the removed text parts it at the end of a line', () => {
    for (const end of ['-\n', '\u2010\r\n', '\u00ad\u2010\r\n']) {
      const marked = `due to [Harriet Black${end}wood] in full`
      expect(foundIn(marked, 'Mr. Blackwood signs')).toEqual(['Blackwood'])
      expect(foundIn(marked, 'Black and wood')).toEqual([])
    }
    expect(foundIn('due to [Harriet Wood-\nBlack] in full', 'Mr. Black')).toEqual(['Black'])
  })

  test.each([
    ['of a mail address', 'write to hblackwood@example.com now', ['hblackwood']],
    ['of a login', 'hblackwood', ['hblackwood']],
    ['of a login with the first name', 'harrietb', ['harrietb']],
    ['of a login in capitals', 'BLACKWOOD_H', ['BLACKWOOD_H']],
    ['of a path', 'C:\\Users\\hblackwood\\cv.docx', ['hblackwood']],
    ['but not of other words', 'The harrietfield is unblackwooded', []],
  ])('as a part %s', (_, text, found) => expect(foundIn(NAME, text)).toEqual(found))

  test('by a login of a short name, and by one of three words', () => {
    expect(foundIn('[Harriet Hall]', 'C:\\Users\\hhall\\lease.docx')).toEqual(['hhall'])
    for (const login of ['mjwatson', 'mwatson', 'watsonmj'])
      expect(foundIn('[Mary Jane Watson]', login)).toEqual([login])
  })

  test('as the two words beside each other in a line of capitals', () => {
    const line = '[THIS LEASE IS MADE IN HAMBURG BETWEEN MARY HALL AND THE CITY]'
    const plain = 'this lease is made in the city'
    expect(foundIn(line, 'Signed by Mary Hall', plain)).toEqual(['Mary Hall'])
    expect(foundIn(line, 'The lease of the city is made', plain)).toEqual([])
  })

  test('in a longer text in Korean', () => {
    const line = '[본 계약은 임차인 정다은은 서울시 강남구에 있는 주택을 임대차하기로 합의한다]'
    expect(foundIn(line, '서명자: 정다은')).toEqual(['정다은'])
    expect(foundIn(line, '강남구 주택의 임차인')).toEqual([])
  })

  test('as a part of an address also when it is short', () => {
    expect(foundIn('[Kim] signs', 'jkim@example.com')).toEqual(['kim'])
    expect(foundIn('[Kim] signs', 'jkim')).toEqual(['kim'])
    expect(foundIn('[Kim] signs', 'akimbo@example.com')).toEqual([])
    expect(foundIn('[Kim] signs', 'Kimono')).toEqual([])
  })

  test('in Chinese, where no space parts the words', () => {
    expect(foundIn('签署人：[王小明]。', '我是王小明的朋友')).toEqual(['王小明'])
  })
})

describe('a number that was removed', () => {
  test.each([
    ['is found however it is parted', '[010-1234-5678]', 'call 010 1234 5678', ['010 1234 5678']],
    ['is found with other marks', 'KRW [48,500,000]', '48500000', ['48500000']],
    ['is found in wide digits', '[48,500,000]', '４８５０００００', ['４８５０００００']],
    ['is not found in a longer one', 'on [1234]', '91234 12345 1,234,567 1234.5', []],
    ['is not found by a part', '[010-1234-5678]', 'room 1234', []],
    ['is found beside letters', 'No. [20271234]', 'INV20271234', ['20271234']],
    ['is found before a Korean word', '[48500000]원', '금 48,500,000원정', ['48,500,000']],
  ])('%s', (_, marked, text, found) => expect(foundIn(marked, text)).toEqual(found))
})

describe('in a longer text that was removed', () => {
  test.each([
    [
      'a Korean name is found',
      '[위 사람 홍길동은 다음 내용을 모두 확인한다]',
      '담당자 홍길동 확인',
      ['홍길동'],
    ],
    [
      'a Korean name of four letters is found',
      '[위 사람 남궁민수는 다음 내용을 모두 확인한다]',
      '남궁민수 귀하',
      ['남궁민수'],
    ],
    [
      'other Korean words are not',
      '[위 사람 홍길동은 다음 내용을 모두 확인한다]',
      '내용을 확인한다',
      [],
    ],
    [
      'an address is found',
      '[Write to jsmith@example.com for the forms you need]',
      'jsmith@example.com',
      ['jsmith@example.com'],
    ],
    ['a login is found', '[Sign in as jsmith_84 to see the forms]', 'by jsmith_84', ['jsmith_84']],
  ])('%s', (_, marked, text, found) => expect(foundIn(marked, text)).toEqual(found))
})

test('a heading is found that was removed with the text under it', () => {
  const marked =
    '[Reasons for the dismissal\r\nThe work that was given to them was not done\r\nin due time.]'
  expect(foundIn(marked, '2. Reasons for the dismissal')).toEqual(['Reasons for the dismissal'])
  expect(foundIn(marked, 'Pay in due time')).toEqual([])
})

describe('a name of two words is found by each of them', () => {
  test.each([
    ['in short capitals', '[NAME: JOHN DOE]', 'Signed by John Doe', ['John', 'Doe']],
    ['in short capitals, by the last', '[NAME: JOHN DOE]', 'Mr. Doe', ['Doe']],
    ['when it is also a word', '[Patient: Rose Brown]', 'Mrs. Brown, brown hair', ['Brown']],
    ['with two letters', '[Patient: Li Na]', 'Author Li Na', ['Li Na']],
    ['but not without its capital', '[Patient: Li Na]', 'li na', []],
  ])('%s', (_, marked, text, found) =>
    expect(foundIn(marked, text, 'a rose is not brown')).toEqual(found),
  )
})

describe('a short text without a name is found by each of its words', () => {
  test.each([
    ['an illness', '[severe diabetes] since May', 'The diabetes ward', ['diabetes']],
    ['an illness with a capital', '[severe diabetes] since May', 'DIABETES', ['DIABETES']],
    ['a reason', '[terminated for theft] today', 'theft, and not for a loss', ['theft']],
    ['a short word of capitals', '[HIV positive] today', 'The HIV ward', ['HIV']],
    ['a short number', '[Room 412] today', 'Meet in 412', ['412']],
    ['but not by its small words', '[theft by the van] today', 'the end by the van der Meer', []],
  ])('%s', (_, marked, text, found) => expect(foundIn(marked, text)).toEqual(found))
})

describe('words that any text has are left alone', () => {
  test('when only one of them has a capital', () => {
    const marked = '[The company pays Harriet Blackwood on time.] Then the end.'
    expect(foundIn(marked, 'The company sent the bill to Harriet.')).toEqual(['Harriet'])
  })

  test('when it is a name that other texts use as a word', () => {
    const inText = 'Please return the form in the brown envelope.'
    expect(foundIn('[James Brown]', inText, inText)).toEqual([])
    for (const text of ['Mr. Brown', 'brown@example.com', '/files/brown/letters', 'jbrown'])
      expect(foundIn('[James Brown]', text, inText)).toHaveLength(1)
  })

  test('when a page writes them without a capital', () => {
    const marked = '[Severance is due to Harriet.]'
    expect(foundIn(marked, 'Severance', 'the severance is due')).toEqual([])
    expect(foundIn(marked, 'Severance')).toEqual(['Severance'])
  })

  test('when they are a short word of capitals', () => {
    expect(foundIn('[KRW 48,500,000] due', 'KRW 100')).toEqual([])
    expect(foundIn('[KRW] due', 'KRW 100')).toEqual(['KRW'])
  })

  test('when a short word is a part of another one', () => {
    expect(foundIn('[Kim] signs', 'Kimono, akimbo, kim')).toEqual(['kim'])
    expect(foundIn('[of a] kind', 'sofa, golf ace')).toEqual([])
    expect(foundIn('[이준] 귀하', '아이준비 이준석')).toEqual(['이준'])
  })

  test('when only a letter or a short number was removed', () => {
    expect(foundIn('Article [7] applies', '7 of 17, Article 7')).toEqual(['Article 7'])
    expect(foundIn('Plan [B] holds', 'B, a plan b, plan by')).toEqual(['plan b'])
    expect(foundIn('[7]', '7')).toEqual([])
    expect(foundIn('[—]', '— a')).toEqual([])
  })
})

describe('places that nobody sees', () => {
  const marked = '[Her monthly salary follows the wage table of Harriet] and salary.'

  test('may have no word that the pages do not show any more', () => {
    const { hidden, shown } = removed(marked)
    expect(hidden.masked('Monthly salary of harriet')).toBe('■■■ salary of ■■■')
    expect(shown.find('Monthly salary')).toEqual([])
  })

  test('lose the words and keep the rest', () => {
    const { hidden } = removed(NAME)
    expect(hidden.masked('Letter to Harriet Blackwood (final)')).toBe('Letter to ■■■ (final)')
    expect(hidden.masked('?n=Harriet%20Blackwood')).toBe('?n=■■■')
    expect(hidden.masked('No name')).toBe('No name')
  })

  test('have no word left that comes together when another one is taken out', () => {
    const { hidden } = removed(NAME)
    expect(hidden.isIn(hidden.masked('Harriet Harriet Blackwood Blackwood'))).toBe(false)
  })
})

test('a removed text of many pages is searched for in many texts', () => {
  const page = 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod. '.repeat(100)
  const { shown } = removed(`[${page}]`, ...Array<string>(20).fill(page.toUpperCase()))
  expect(shown.find(page)).toHaveLength(1)
})

test.each([
  ['Škoda', '8a6b6f6461'],
  ['Dvořák', '44766ff8e16b'],
  ['Иванов', 'c8e2e0edeee2'],
  ['Muñoz', '4d75966f7a'],
  ['山田太郎', '8e52936391be9859'],
  ['王小明', 'cdf5d0a1c3f7'],
  ['陳大文', 'b3afa46aa4e5'],
  ['홍길동', 'c8abb1e6b5bf'],
])('%s is found in the code of its country', (said, digits) => {
  const { hidden } = removed(`[${said}]`)
  expect(readingsOf(Buffer.from(digits, 'hex')).some((text) => hidden.isIn(text))).toBe(true)
})

describe('the bytes of a removed text', () => {
  const inUtf16 = (words: string) => Buffer.from(words, 'utf16le')
  const WAYS: [string, (words: string) => Buffer][] = [
    ['UTF-8', (words) => Buffer.from(words)],
    ['UTF-16', inUtf16],
    ['UTF-16 with the high byte first', (words) => inUtf16(words).swap16()],
  ]
  const all = WAYS.flatMap(([way, write]): typeof WAYS => [
    [way, write],
    [`digits of ${way}`, (words) => Buffer.from(write(words).toString('hex'))],
    [
      `capital digits of ${way}`,
      (words) => Buffer.from(write(words).toString('hex').toUpperCase()),
    ],
  ])
  const isIn = (removed: string, bytes: Buffer) => searchFor([removed])(bytes)
  const between = (bytes: Buffer) => Buffer.concat([Buffer.from('/T <('), bytes, Buffer.from(')>')])

  test.each(all)('are found in %s', (_, write) => {
    for (const written of ['Agreement', 'An Agreement, signed', '동의 Agreement 갑'])
      expect(isIn('Agreement', between(write(written))), written).toBe(true)
    for (const written of ['홍길동전기', '홍길동전기는'])
      expect(isIn('홍길동전기', between(write(written))), written).toBe(true)
  })

  test.each(all)('are told from the start of a longer word in %s', (_, write) => {
    for (const written of ['Agreements', 'Two Agreements, signed', 'Disagreement'])
      expect(isIn('Agreement', between(write(written))), written).toBe(false)
  })
})
