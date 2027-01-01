type Decoded = { text: string; from: readonly number[]; to: readonly number[] }

const ESCAPES =
  /(?:%[\da-f]{2})+|&(?:#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,7});|\\u[\da-f]{4}|\\x[\da-f]{2}|\\[0-3][0-7]{2}/gi
const NAMED = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['shy', '\u00ad'],
  ['szlig', 'ß'],
  ['aelig', 'æ'],
  ['oelig', 'œ'],
  ['oslash', 'ø'],
  ['lstrok', 'ł'],
  ['dstrok', 'đ'],
  ['eth', 'ð'],
  ['thorn', 'þ'],
])
const ACCENTS = new Map([
  ['grave', '\u0300'],
  ['acute', '\u0301'],
  ['circ', '\u0302'],
  ['tilde', '\u0303'],
  ['uml', '\u0308'],
  ['ring', '\u030a'],
  ['cedil', '\u0327'],
  ['caron', '\u030c'],
])
const saidByName = (name: string): string | undefined => {
  const accent = ACCENTS.get(name.slice(1))
  return NAMED.get(name) ?? (accent && (name[0]! + accent).normalize('NFC'))
}
const HIGHEST_LETTER = 0x10ffff

type Part = { said: string; length: number }

/** The words of an address are in UTF-8, or in the Korean code of the pages before it. */
function saidByPercents(written: string): Part[] {
  const bytes = Uint8Array.from(written.slice(1).split('%'), (code) => parseInt(code, 16))
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return Array.from(text, (said) => ({ said, length: 3 * new TextEncoder().encode(said).length }))
  } catch {
    return [{ said: new TextDecoder('euc-kr').decode(bytes), length: written.length }]
  }
}

function saidBy(written: string): Part[] {
  const { length } = written
  if (written.startsWith('%')) return saidByPercents(written)
  if (/^\\\d/.test(written))
    return [{ said: String.fromCharCode(parseInt(written.slice(1), 8)), length }]
  if (written.startsWith('\\'))
    return [{ said: String.fromCharCode(parseInt(written.slice(2), 16)), length }]
  const inside = written.slice(1, -1).toLowerCase()
  if (!inside.startsWith('#')) return [{ said: saidByName(inside) ?? written, length }]
  const code = inside.startsWith('#x') ? parseInt(inside.slice(2), 16) : Number(inside.slice(1))
  return [{ said: code <= HIGHEST_LETTER ? String.fromCodePoint(code) : ' ', length }]
}

export function withoutEscapes(written: string): Decoded | undefined {
  let text = ''
  let done = 0
  const [from, to]: [number[], number[]] = [[], []]
  const add = (said: string, start: number, end: number) => {
    text += said
    for (let unit = 0; unit < said.length; unit++) {
      from.push(start)
      to.push(end)
    }
  }
  const addAsItIs = (end: number) => {
    for (; done < end; done++) add(written[done]!, done, done + 1)
  }
  for (const { 0: escape, index } of written.matchAll(ESCAPES)) {
    addAsItIs(index)
    for (const { said, length } of saidBy(escape)) {
      add(said, done, done + length)
      done += length
    }
  }
  if (!done) return undefined
  addAsItIs(written.length)
  return { text, from, to }
}
