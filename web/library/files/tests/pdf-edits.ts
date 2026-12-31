import type { Done, Edit, EditAnswer, PdfContent, ReadAnswer, SavedAnnotation } from '../contract'
import { run } from './library'

export async function read(source: Uint8Array, password?: string): Promise<PdfContent> {
  const { answer } = await run({
    request: { source, password, edits: [] },
    call: 'library.read({ source: request.source, password: request.password })',
  })
  const content = answer as unknown as ReadAnswer
  if (content.status !== 'done' || content.format !== 'pdf')
    throw new Error(JSON.stringify(content))
  return content.content
}

export const textsOf = ({ pages }: PdfContent, page = 0) =>
  pages[page]!.lines.map((line) => line.text)
export const lineOf = (content: PdfContent, words: string, page = 0) =>
  content.pages[page]!.lines.find((line) => line.text === words)!
export const annotOf = (content: PdfContent, words?: string): SavedAnnotation =>
  content.pages[0]!.annotations.find((each) => each.text === words)!.annot!

export const replace = (
  content: PdfContent,
  words: string,
  newText: string,
  more: object = {},
): Edit => {
  const { place, fontSize } = lineOf(content, words)
  const { page: pageIndex, rect } = place
  return {
    op: 'putTextEdit',
    input: { pageIndex, rect, oldText: words, newText, fontSize, ...more },
  }
}
export const insert = (words: string, more: object = {}): Edit => ({
  op: 'addTextInsert',
  input: { pageIndex: 0, origin: [20, 30], text: words, fontSize: 11, color: [0, 0, 0], ...more },
})
export const draw = (drawing: object): Edit => ({
  op: 'addDrawing',
  drawing: { pageIndex: 0, color: [1, 0, 0], width: 2, ...drawing },
})
export const note = (contents: string, more: object = {}): Edit => ({
  op: 'addDrawing',
  drawing: { kind: 'note', pageIndex: 0, color: [1, 0.9, 0.3], at: [100, 100], contents, ...more },
})
export const link = (more: object): Edit => ({
  op: 'addDrawing',
  drawing: { kind: 'link', pageIndex: 0, rect: [20, 20, 90, 40], ...more },
})
export const markup = (more: object = {}): Edit => ({
  op: 'addMarkup',
  markup: {
    pageIndex: 0,
    type: 'highlight',
    color: [1, 1, 0],
    quads: [[62, 700, 200, 700, 62, 688, 200, 688]],
    ...more,
  },
})
export const setMetadata = (metadata: object): Edit => ({ op: 'setMetadata', metadata })

export const done = (answer: EditAnswer): Done => {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  return answer
}
