import { PDFName } from 'pdf-lib'
import { LeftoverError } from '../area'
import { standardName, type NameOfCode } from './names'
import { nameOfCodes } from './names-of-codes'
import type { DrawnFont, Glyphs, NewOrder } from './order'

/** Adobe Type 1 Font Format, chapter 7. */
const [KEY_OF_PROGRAM, KEY_OF_GLYPH] = [55665, 4330]
const LEAD_OF_PROGRAM = 4

const nextKey = (key: number, coded: number) => ((coded + key) * 52845 + 22719) & 0xffff

function decoded(bytes: Buffer, key: number, lead: number): Buffer {
  const plain = Buffer.alloc(bytes.length)
  bytes.forEach((byte, index) => {
    plain[index] = byte ^ (key >> 8)
    key = nextKey(key, byte)
  })
  return plain.subarray(lead)
}

function encoded(bytes: Buffer, key: number, lead: number): Buffer {
  const coded = Buffer.concat([Buffer.alloc(lead), bytes])
  coded.forEach((byte, index) => {
    coded[index] = byte ^ (key >> 8)
    key = nextKey(key, coded[index]!)
  })
  return coded
}

function withoutMarks(program: Buffer): Buffer {
  const parts: Buffer[] = []
  let at = 0
  while (program[at] === 0x80 && program[at + 1]! < 3) {
    const end = at + 6 + program.readUInt32LE(at + 2)
    parts.push(program.subarray(at + 6, end))
    at = end
  }
  return parts.length ? Buffer.concat(parts) : program
}

const refusal = () => new LeftoverError('A Type 1 font of the file cannot be read', [])

type Routine = { name: string; start: number; data: number; end: number }
function routinesFrom(text: string, from: number, form: RegExp): Routine[] {
  const routines: Routine[] = []
  let end = from
  for (;;) {
    form.lastIndex = end
    const found = form.exec(text)
    if (
      !found ||
      /\b(?:end|def)\b/.test(
        text.slice(routines.length ? end : found.index, found.index).replace(/noaccess def/, ''),
      )
    )
      return routines
    const data = form.lastIndex
    end = data + Number(found[2])
    routines.push({ name: found[1]!, start: found.index, data, end })
  }
}

type Program = {
  plain: Buffer
  text: string
  glyphs: Map<string, Routine>
  subroutines: Map<number, Routine>
  lead: number
}

function read(plain: Buffer): Program {
  const text = plain.toString('latin1')
  const [first, second] = [...text.matchAll(/\/CharStrings\b/g)]
  if (!first || second) throw refusal()
  const glyphs = routinesFrom(
    text,
    first.index + first[0].length,
    /\/(\S*)\s+(\d+)\s+(?:RD|-\||\S+) /g,
  )
  const listed = text.indexOf('/Subrs')
  const subroutines =
    listed < 0 || listed > first.index
      ? []
      : routinesFrom(text, listed, /dup\s+(\d+)\s+(\d+)\s+\S+ /g)
  if (!glyphs.length) throw refusal()
  return {
    plain,
    text,
    glyphs: new Map(glyphs.map((each) => [each.name, each])),
    subroutines: new Map(subroutines.map((each) => [Number(each.name), each])),
    lead: Number(/\/lenIV\s+(-?\d+)/.exec(text)?.[1] ?? 4),
  }
}

/** Subroutines 0 to 3 are of the interpreter: they are called with no number in the outline. */
const OF_INTERPRETER = [0, 1, 2, 3]
const OP = {
  callsubr: 10,
  return: 11,
  escape: 12,
  endchar: 14,
  seac: 1206,
  div: 1212,
  callothersubr: 1216,
  pop: 1217,
}

function usedBy(names: Iterable<string>, program: Program) {
  const { plain, glyphs, subroutines, lead } = program
  const usedGlyphs = new Set<string>()
  const usedSubroutines = new Set(OF_INTERPRETER)
  const codeOf = ({ data, end }: Routine) =>
    lead < 0 ? plain.subarray(data, end) : decoded(plain.subarray(data, end), KEY_OF_GLYPH, lead)

  const run = (code: Buffer, stack: number[], given: number[], depth: number): void => {
    for (let at = 0; at < code.length;) {
      const byte = code[at++]!
      if (byte >= 32) {
        if (byte < 247) stack.push(byte - 139)
        else if (byte < 251) stack.push((byte - 247) * 256 + code[at++]! + 108)
        else if (byte < 255) stack.push(-(byte - 251) * 256 - code[at++]! - 108)
        else {
          stack.push(code.readInt32BE(at))
          at += 4
        }
        continue
      }
      const operator = byte === OP.escape ? 1200 + code[at++]! : byte
      if (operator === OP.return || operator === OP.endchar) return
      if (operator === OP.callsubr) {
        const number = stack.pop()
        const subroutine = subroutines.get(number ?? -1)
        if (!subroutine || depth > 10) throw refusal()
        usedSubroutines.add(number!)
        run(codeOf(subroutine), stack, given, depth + 1)
      } else if (operator === OP.callothersubr) {
        const [count = 0] = stack.splice(-2)
        given.push(...stack.splice(Math.max(0, stack.length - count)))
      } else if (operator === OP.pop) stack.push(given.pop() ?? 0)
      else if (operator === OP.div) stack.push(stack.splice(-2).reduce((a, b) => a / b))
      else {
        if (operator === OP.seac) for (const code of stack.slice(-2)) use(standardName(code))
        stack.length = 0
      }
    }
  }
  const use = (name: string | undefined): void => {
    const glyph = glyphs.get(name ?? '')
    if (!glyph || usedGlyphs.has(glyph.name)) return
    usedGlyphs.add(glyph.name)
    run(codeOf(glyph), [], [], 0)
  }
  for (const name of names) use(name)
  return { usedGlyphs, usedSubroutines }
}

const ENCODED = /dup\s+(\d+#)?(\w+)\s*\/(\S+)\s+put\b[ \t]*[\r\n]*/g

const encodedIn = (clear: string) =>
  Array.from(clear.matchAll(ENCODED), ([line, base, code, name]) => ({
    line,
    code: parseInt(code!, base ? parseInt(base) : 10),
    name: name!,
  }))

function builtInEncoding(clear: string): NameOfCode {
  if (/\/Encoding\s+StandardEncoding\b/.test(clear)) return standardName
  const names = new Map(encodedIn(clear).map(({ code, name }) => [code, name]))
  return (code) => names.get(code)
}

function withCodes(clear: string, nameNow: (name: string) => string | undefined): string {
  const lines = encodedIn(clear)
    .sort((a, b) => a.code - b.code)
    .flatMap(({ line, name }) => {
      const now = nameNow(name)
      return now === undefined ? [] : [line.replace(`/${name}`, () => `/${now}`)]
    })
  return clear.replace(ENCODED, () => lines.splice(0).join(''))
}

const ZEROS = `\n${`${'0'.repeat(64)}\n`.repeat(8)}cleartomark\n`

export type Type1 = Glyphs & {
  emptied(
    drawn: readonly DrawnFont[],
    order?: NewOrder,
  ): { program: Buffer; lengths: readonly [number, number, number] }
}

export function type1In(program: Buffer): Type1 | undefined {
  const whole = withoutMarks(program)
  const written = whole.toString('latin1')
  if (!written.startsWith('%!')) return undefined
  const start = /\beexec(?:\r\n|\s)\s*/.exec(written)
  if (!start) throw refusal()
  const clear = written.slice(0, start.index + start[0].length)
  const rest = whole.subarray(clear.length)
  const isHex = /^[\da-f\s]{8}/i.test(written.slice(clear.length))
  const packed = isHex ? Buffer.from(rest.toString('latin1').replace(/\s/g, ''), 'hex') : rest
  const all = decoded(packed, KEY_OF_PROGRAM, LEAD_OF_PROGRAM)
  const close = all.lastIndexOf('closefile', undefined, 'latin1')
  const plain =
    close < 0 ? all : Buffer.concat([all.subarray(0, close), Buffer.from('closefile\n')])

  const about = read(plain)
  const builtIn = builtInEncoding(clear)
  const names = [undefined, ...about.glyphs.keys()]
  const glyphOf = new Map(names.map((name, glyph) => [name, glyph]))
  const end = written.includes('cleartomark') ? ZEROS : ''
  return {
    count: names.length,
    isCidKeyed: false,
    glyphsOf: (font) => {
      const nameOf = nameOfCodes(font, builtIn)
      return (code) => [glyphOf.get(nameOf(code)) ?? 0]
    },
    outlineOf: (glyph) => {
      const { data, end } = about.glyphs.get(names[glyph] ?? '') ?? { data: 0, end: 0 }
      return plain.subarray(data, end)
    },
    nameOf: (glyph) => names[glyph],
    emptied: (drawn, order) => {
      if (drawn.some(({ font }) => font.has(PDFName.of('DescendantFonts')))) throw refusal()
      const used = drawn.flatMap(({ font, codes }) =>
        Array.from(codes, nameOfCodes(font, builtIn)).filter((each) => each !== undefined),
      )
      const { usedGlyphs, usedSubroutines } = usedBy(['.notdef', ...used], about)
      const nameNow = order?.nameNow ?? ((name: string) => name)
      const inOrder = order?.glyphs.map((glyph) => names[glyph]!)
      const left = withCodes(clear, (name) =>
        usedGlyphs.has(name) && !order?.haveNewCodes ? nameNow(name) : undefined,
      )
      const kept = inOrder
        ? inNewOrder(usedGlyphs, inOrder)
        : [...about.glyphs.keys()].filter((name) => usedGlyphs.has(name))
      const outlines = withOutlines(about, kept, usedSubroutines, nameNow)
      const coded = encoded(outlines, KEY_OF_PROGRAM, LEAD_OF_PROGRAM)
      return {
        program: Buffer.concat([Buffer.from(left, 'latin1'), coded, Buffer.from(end)]),
        lengths: [left.length, coded.length, end.length],
      }
    },
  }
}

const inNewOrder = (used: ReadonlySet<string>, first: readonly string[]): string[] => {
  const ordered = new Set(['.notdef', ...first].filter((name) => used.has(name)))
  return [...ordered, ...[...used].filter((name) => !ordered.has(name)).sort()]
}

const END_OF_OUTLINE = /^\s*(?:ND|\|-|noaccess def|\S+)\s*/
function withOutlines(
  { plain, text, glyphs, subroutines, lead }: Program,
  names: readonly string[],
  usedSubroutines: ReadonlySet<number>,
  nameNow: (old: string) => string,
): Buffer {
  const nothing =
    lead < 0 ? Buffer.of(OP.return) : encoded(Buffer.of(OP.return), KEY_OF_GLYPH, lead)
  const parts: Buffer[] = []
  let done = 0
  const copyTo = (end: number) => parts.push(plain.subarray(done, (done = end)))
  const inOrder = [...subroutines].sort(([, a], [, b]) => a.start - b.start)
  for (const [number, { start, data, end }] of inOrder) {
    if (usedSubroutines.has(number)) continue
    copyTo(start)
    const word = text.slice(start, data).trim().split(/\s+/).at(-1)!
    parts.push(Buffer.from(`dup ${number} ${nothing.length} ${word} `), nothing)
    done = end
  }
  const count = /\/CharStrings\s+\d+/.exec(text)
  if (!count) throw refusal()
  copyTo(count.index)
  parts.push(Buffer.from(`/CharStrings ${names.length}`))
  done += count[0].length

  const listed = [...glyphs.values()]
  const last = listed.at(-1)!
  const endOfAll = last.end + END_OF_OUTLINE.exec(text.slice(last.end, last.end + 40))![0].length
  const endOf = new Map(
    listed.map(({ name }, index) => [name, listed[index + 1]?.start ?? endOfAll]),
  )
  copyTo(listed[0]!.start)
  for (const name of names) {
    const { start } = glyphs.get(name)!
    const written = plain.subarray(start + 1 + name.length, endOf.get(name))
    parts.push(Buffer.from(`/${nameNow(name)}`, 'latin1'), written)
  }
  done = endOfAll
  copyTo(plain.length)
  return Buffer.concat(parts)
}
