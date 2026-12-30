import { decodeXmlText } from '../../../../packages/docx-engine/src/zotero-doc-props'
import type { Cell } from './holdings'

export type Gone = 'del' | 'ins'
export type Settled = ReadonlySet<string>

/** GenOffice reads a change without an author as one of "unknown". */
export const trackedAs = (gone: Gone, author: string | undefined, date: string | undefined) =>
  JSON.stringify([gone, author || 'unknown', date ?? ''])

const RUNS = {
  del: /<w:(del|moveFrom)\b([^>]*[^/])>[\s\S]*?<\/w:\1>/g,
  ins: /<w:(ins|moveTo)\b([^>]*[^/])>[\s\S]*?<\/w:\1>/g,
}
const OWN_MARK = {
  del: /^<w:p\b[^>]*><w:pPr>(?:(?!<\/w:pPr>)[\s\S])*?<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:(?:del|moveFrom)\b([^>]*)>/,
  ins: /^<w:p\b[^>]*><w:pPr>(?:(?!<\/w:pPr>)[\s\S])*?<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:(?:ins|moveTo)\b([^>]*)>/,
}
const CELL_MARKS = {
  del: /<w:(?:del|moveFrom|cellDel)\b([^>]*)>/g,
  ins: /<w:(?:ins|moveTo|cellIns)\b([^>]*)>/g,
}
const KINDS: readonly Gone[] = ['del', 'ins']

function isSettled(settled: Settled, gone: Gone, attributes: string): boolean {
  const [author, date] = ['author', 'date'].map((name) => {
    const value = new RegExp(`\\bw:${name}="([^"]*)"`).exec(attributes)?.[1]
    return value && decodeXmlText(value)
  })
  return settled.has(trackedAs(gone, author, date))
}

const isMarkSettled = (settled: Settled, gone: Gone, paragraph: string) => {
  const attributes = OWN_MARK[gone].exec(paragraph)?.[1]
  return attributes !== undefined && isSettled(settled, gone, attributes)
}

export const withoutSettled = (settled: Settled, whole: string): string =>
  KINDS.reduce((xml, gone) => {
    const left = xml.replace(RUNS[gone], (all, _kind, attributes: string) =>
      isSettled(settled, gone, attributes) ? '' : all,
    )
    return isMarkSettled(settled, gone, xml)
      ? left.replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/, '')
      : left
  }, whole)

/** GenOffice takes the paragraph away when a change held all of its text, also when its own mark stays. */
export function isWhollySettled(settled: Settled, paragraph: string): boolean {
  const left = withoutSettled(settled, paragraph)
  return KINDS.some((gone) => isMarkSettled(settled, gone, paragraph))
    ? !/<w:r\b|<m:oMath\b/.test(left)
    : !/<w:(?:r|sdt|bookmarkStart|sectPr)\b|<m:oMath\b/.test(left)
}

export const isCellSettled = (settled: Settled, { line, xml }: Cell): boolean =>
  KINDS.some((gone) =>
    [line, /^\s*<w:tcPr>[\s\S]*?<\/w:tcPr>/.exec(xml)?.[0] ?? ''].some((properties) =>
      [...properties.matchAll(CELL_MARKS[gone])].some(([, attributes]) =>
        isSettled(settled, gone, attributes!),
      ),
    ),
  )
