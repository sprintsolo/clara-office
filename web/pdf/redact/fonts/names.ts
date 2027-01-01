import { Encodings } from '@pdf-lib/standard-fonts'

const words = (text: string) => text.trim().split(/\s+/)

/** Compact Font Format, appendix A: the names that a font has without writing them. */
export const STANDARD_STRINGS: readonly string[] = words(`
  .notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft
  parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight
  nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V
  W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j
  k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling
  fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft
  guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase
  quotedblbase quotedblright guillemotright ellipsis perthousand questiondown grave acute
  circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash
  AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior
  logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn
  threequarters twosuperior registered minus eth multiply threesuperior copyright Aacute
  Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute
  Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute
  Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring
  atilde ccedilla eacute ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde
  oacute ocircumflex odieresis ograve otilde scaron uacute ucircumflex udieresis ugrave yacute
  ydieresis zcaron exclamsmall Hungarumlautsmall dollaroldstyle dollarsuperior ampersandsmall
  Acutesmall parenleftsuperior parenrightsuperior twodotenleader onedotenleader zerooldstyle
  oneoldstyle twooldstyle threeoldstyle fouroldstyle fiveoldstyle sixoldstyle sevenoldstyle
  eightoldstyle nineoldstyle commasuperior threequartersemdash periodsuperior questionsmall
  asuperior bsuperior centsuperior dsuperior esuperior isuperior lsuperior msuperior nsuperior
  osuperior rsuperior ssuperior tsuperior ff ffi ffl parenleftinferior parenrightinferior
  Circumflexsmall hyphensuperior Gravesmall Asmall Bsmall Csmall Dsmall Esmall Fsmall Gsmall
  Hsmall Ismall Jsmall Ksmall Lsmall Msmall Nsmall Osmall Psmall Qsmall Rsmall Ssmall Tsmall
  Usmall Vsmall Wsmall Xsmall Ysmall Zsmall colonmonetary onefitted rupiah Tildesmall
  exclamdownsmall centoldstyle Lslashsmall Scaronsmall Zcaronsmall Dieresissmall Brevesmall
  Caronsmall Dotaccentsmall Macronsmall figuredash hypheninferior Ogoneksmall Ringsmall
  Cedillasmall questiondownsmall oneeighth threeeighths fiveeighths seveneighths onethird
  twothirds zerosuperior foursuperior fivesuperior sixsuperior sevensuperior eightsuperior
  ninesuperior zeroinferior oneinferior twoinferior threeinferior fourinferior fiveinferior
  sixinferior seveninferior eightinferior nineinferior centinferior dollarinferior periodinferior
  commainferior Agravesmall Aacutesmall Acircumflexsmall Atildesmall Adieresissmall Aringsmall
  AEsmall Ccedillasmall Egravesmall Eacutesmall Ecircumflexsmall Edieresissmall Igravesmall
  Iacutesmall Icircumflexsmall Idieresissmall Ethsmall Ntildesmall Ogravesmall Oacutesmall
  Ocircumflexsmall Otildesmall Odieresissmall OEsmall Oslashsmall Ugravesmall Uacutesmall
  Ucircumflexsmall Udieresissmall Yacutesmall Thornsmall Ydieresissmall 001.000 001.001 001.002
  001.003 Black Bold Book Light Medium Regular Roman Semibold
`)

/** OpenType, `post`: the names of the 258 glyphs of the Macintosh, those of its letters in the order of their codes. */
export const MACINTOSH_GLYPHS: readonly string[] = words(`
  .notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand
  quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four
  five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L
  M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b
  c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis
  Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave acircumflex adieresis atilde
  aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde
  oacute ograve ocircumflex odieresis otilde uacute ugrave ucircumflex udieresis dagger degree
  cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis
  notequal AE Oslash infinity plusminus lessequal greaterequal yen mu partialdiff summation
  product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot
  radical florin approxequal Delta guillemotleft guillemotright ellipsis nonbreakingspace Agrave
  Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge
  ydieresis Ydieresis fraction currency guilsinglleft guilsinglright fi fl daggerdbl
  periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis
  Egrave Iacute Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex
  Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron
  Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus
  multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc Gbreve
  gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat
`)

/** ISO 32000-2, D.2. */
// prettier-ignore
const STANDARD_ENCODING: readonly (readonly [number, number, number])[] = [
  [32, 1, 95], [161, 96, 15], [177, 111, 4], [182, 115, 8], [191, 123, 1], [193, 124, 8], [202, 132, 2],
  [205, 134, 4], [225, 138, 1], [227, 139, 1], [232, 140, 4], [241, 144, 1], [245, 145, 1], [248, 146, 4],
]

export type NameOfCode = (code: number) => string | undefined

export const standardName: NameOfCode = (code) => {
  const run = STANDARD_ENCODING.find(([first, , count]) => code >= first && code < first + count)
  return run && STANDARD_STRINGS[run[1] + code - run[0]]
}
const macintoshName: NameOfCode = (code) =>
  code === 202
    ? 'space'
    : code > 31 && code !== 127
      ? MACINTOSH_GLYPHS[code - (code < 127 ? 29 : 30)]
      : undefined

const lettersIn = (
  encoding: (typeof Encodings)['WinAnsi'],
): { letter: number; code: number; name: string }[] =>
  encoding.supportedCodePoints.map((letter) => ({
    letter,
    ...encoding.encodeUnicodeCodePoint(letter),
    ...(letter === YDIERESIS ? { name: 'Ydieresis' } : {}),
  }))
const YDIERESIS = 0x178
const WINDOWS = new Map(lettersIn(Encodings.WinAnsi).map(({ code, name }) => [code, name]))
const windowsName: NameOfCode = (code) => WINDOWS.get(code) ?? (code > 126 ? 'bullet' : undefined)

export const ENCODINGS: ReadonlyMap<string, NameOfCode> = new Map([
  ['StandardEncoding', standardName],
  ['MacRomanEncoding', macintoshName],
  ['WinAnsiEncoding', windowsName],
])

const macintosh = new TextDecoder('macintosh')
const LETTERS = new Map<string, number>([
  ...Array.from({ length: 224 }, (_, index) => index + 32).flatMap((code): [string, number][] => {
    const called = macintoshName(code)
    return called ? [[called, macintosh.decode(Uint8Array.of(code)).codePointAt(0)!]] : []
  }),
  ...[Encodings.WinAnsi, Encodings.Symbol]
    .flatMap(lettersIn)
    .map(({ name, letter }): [string, number] => [name, letter]),
  ['space', 0x20],
  ['hyphen', 0x2d],
  ['Lslash', 0x141],
  ['lslash', 0x142],
  ['Dcroat', 0x110],
  ['dcroat', 0x111],
])
// prettier-ignore
const ACCENTS = new Map<string, number>([
  ['grave', 0x300], ['acute', 0x301], ['circumflex', 0x302], ['tilde', 0x303], ['macron', 0x304], ['breve', 0x306],
  ['dotaccent', 0x307], ['dot', 0x307], ['dieresis', 0x308], ['ring', 0x30a], ['hungarumlaut', 0x30b],
  ['caron', 0x30c], ['commaaccent', 0x327], ['cedilla', 0x327], ['ogonek', 0x328],
])

/** The names of the Adobe Glyph List that end in a number, which is the same in every font. */
export const isNumberOfLetter = (name: string): boolean =>
  /^(?:afii\d{3,5}|SF\d{6}|H\d{5})$/.test(name)

export function letterNamed(called: string): number | undefined {
  const name = called.replace(/(?<=.)\..*/, '')
  const known = LETTERS.get(name)
  if (known !== undefined) return known
  const hex = /^(?:uni([\dA-F]{4})|u([\dA-F]{4,6}))$/.exec(name)
  if (hex) return parseInt((hex[1] ?? hex[2])!, 16)
  const [, letter, accent] = /^([A-Za-z])([a-z]+)$/.exec(name) ?? []
  const mark = accent && ACCENTS.get(accent)
  const whole = mark && (letter + String.fromCharCode(mark)).normalize('NFC')
  return whole && whole.length === 1 ? whole.charCodeAt(0) : undefined
}
