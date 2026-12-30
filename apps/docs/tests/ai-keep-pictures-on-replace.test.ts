import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/renderer/editor/extensions'
import { buildDocContext, serializeRangeToHtml } from '../src/renderer/ai/protocol'
import { executeTool } from '../src/renderer/ai/tools'
import { setModuleLang } from '../src/renderer/i18n/locale'

interface JsonNode {
  type: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const picture = (marks?: Array<{ type: string; attrs?: Record<string, unknown> }>): JsonNode => ({
  type: 'docInlineImage',
  attrs: { dataUrl: PNG, widthPx: 120, heightPx: 80 },
  ...(marks ? { marks } : {}),
})
const text = (t: string): JsonNode => ({ type: 'text', text: t })
const para = (content: JsonNode[]): JsonNode => ({
  type: 'docParagraph',
  attrs: { docxIndex: null },
  content,
})
const NUM_IDS = { bullet: null, ordered: null }

const editors = new Set<Editor>()
afterEach(() => {
  for (const e of editors) e.destroy()
  editors.clear()
})

function createEditor(content: JsonNode[]): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editors.add(editor)
  return editor
}

function pictureCount(editor: Editor): number {
  let n = 0
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docInlineImage') n++
    return true
  })
  return n
}

const replace = (editor: Editor, start: number, end: number, html: string) =>
  executeTool(
    editor,
    {
      id: 't',
      name: 'replace_blocks',
      input: { startBlockIndex: start, endBlockIndex: end, html },
    },
    NUM_IDS,
  )

setModuleLang('en')

// Modified by clara-office: a rewrite that omits a picture keeps it.
describe('pictures are visible to the model and survive a block rewrite when echoed back', () => {
  it('read_blocks shows a picture-only paragraph as an img ref, not as an empty paragraph', () => {
    const editor = createEditor([
      para([picture()]),
      para([text('Caption: '), picture(), text(' end')]),
    ])
    expect(serializeRangeToHtml(editor, 0, 1)).toBe(
      '<p><img src="doc:0.0"></p>\n<p>Caption: <img src="doc:1.0"> end</p>',
    )
  })

  it('the block list names a picture-only paragraph instead of leaving the preview blank', () => {
    const editor = createEditor([para([picture()]), para([text('Body')])])
    expect(buildDocContext(editor)).toContain(
      '0|p|(1 picture, no text — use analyze_media with blockIndex 0 to see it)',
    )
  })

  it('a rewrite that omits the picture keeps it beside the new text and the result says so', async () => {
    const editor = createEditor([para([picture()]), para([text('Body')])])
    const r = await replace(editor, 0, 1, '<p>New intro</p><p>New body</p>')
    expect(r.isError).toBeFalsy()
    expect(r.output).toContain(
      '1 picture(s) that were in the replaced range are not in the new content and have been kept',
    )
    expect(pictureCount(editor)).toBe(1)
    expect(editor.state.doc.child(1).textContent).toBe('New body')
    expect(editor.state.doc.child(1).lastChild!.attrs.dataUrl).toBe(PNG)
  })

  it('echoing the img ref keeps the picture, placed where the tag sits, with no warning', async () => {
    const editor = createEditor([para([picture()]), para([text('Body')])])
    const r = await replace(
      editor,
      0,
      1,
      '<p>Figure 1 <img src="doc:0.0"> shows it</p><p>New body</p>',
    )
    expect(r.isError).toBeFalsy()
    expect(r.output).not.toContain('picture(s)')
    expect(pictureCount(editor)).toBe(1)
    expect(editor.state.doc.child(0).textContent).toBe('Figure 1  shows it')
    expect(editor.state.doc.child(0).content.child(1).type.name).toBe('docInlineImage')
    expect(editor.state.doc.child(0).content.child(1).attrs.dataUrl).toBe(PNG)
  })

  it('an unknown ref and a foreign <img> are ignored rather than inserted', async () => {
    const editor = createEditor([para([text('Body')])])
    const r = await replace(
      editor,
      0,
      0,
      '<p>A <img src="doc:9.9"> B <img src="https://x/y.png"> C</p>',
    )
    expect(r.isError).toBeFalsy()
    expect(pictureCount(editor)).toBe(0)
    expect(editor.state.doc.child(0).textContent).toBe('A  B  C')
  })

  it('a ref from outside the replaced range copies that picture in without counting as a loss', async () => {
    const editor = createEditor([para([picture()]), para([text('Body')])])
    const r = await replace(editor, 1, 1, '<p>Body with <img src="doc:0.0"></p>')
    expect(r.isError).toBeFalsy()
    expect(r.output).not.toContain('picture(s)')
    expect(pictureCount(editor)).toBe(2)
  })

  it('a withheld picture gets no ref, a guessed ref to it resolves to nothing, and a rewrite keeps it', async () => {
    const editor = createEditor([
      para([picture([{ type: 'redaction', attrs: { label: 'private' } }]), text(' after')]),
    ])
    expect(serializeRangeToHtml(editor, 0, 0)).not.toContain('doc:')
    const r = await replace(editor, 0, 0, '<p>x <img src="doc:0.0"></p>')
    expect(r.isError).toBeFalsy()
    expect(r.output).not.toContain('picture(s)')
    expect(pictureCount(editor)).toBe(1)
  })

  it('a picture pending deletion is neither numbered nor counted as lost', async () => {
    const editor = createEditor([
      para([picture([{ type: 'del', attrs: { author: 'a' } }]), picture(), text(' tail')]),
    ])
    expect(serializeRangeToHtml(editor, 0, 0)).toBe('<p><img src="doc:0.0"> tail</p>')
    const r = await replace(editor, 0, 0, '<p>kept <img src="doc:0.0"></p>')
    expect(r.output).not.toContain('picture(s)')
    const live = editor.state.doc.child(0)
    expect(live.content.child(1).type.name).toBe('docInlineImage')
    expect(live.content.child(1).marks.some((m) => m.type.name === 'del')).toBe(false)
  })

  it('replace_selection accepts an echoed ref instead of throwing', async () => {
    const editor = createEditor([para([text('Hello '), picture(), text(' world')])])
    // select "Hello <pic>" (positions 1..8 inside the paragraph)
    editor.commands.setTextSelection({ from: 1, to: 8 })
    const r = await executeTool(
      editor,
      { id: 't', name: 'replace_selection', input: { html: 'Hi <img src="doc:0.0">' } },
      NUM_IDS,
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(pictureCount(editor)).toBe(1)
    expect(editor.state.doc.child(0).textContent).toBe('Hi  world')
  })

  it('echoing one picture twice does not hide that another was dropped', async () => {
    const editor = createEditor([para([picture(), picture()])])
    const r = await replace(editor, 0, 0, '<p><img src="doc:0.0"><img src="doc:0.0"></p>')
    expect(r.output).toContain('1 picture(s) that were in the replaced range')
    expect(pictureCount(editor)).toBe(3)
  })

  it('a picture like it from another block does not hide that the one of the block was left out', async () => {
    const editor = createEditor([para([picture()]), para([text('Body'), picture()])])
    const r = await replace(editor, 1, 1, '<p>New <img src="doc:0.0"></p>')
    expect(r.output).toContain('1 picture(s) that were in the replaced range')
    expect(pictureCount(editor)).toBe(3)
  })

  const block = (label: string, attrs: Record<string, unknown>): JsonNode => ({
    type: 'docProtected',
    attrs: { docxIndex: null, label, ...attrs },
  })
  const figure = block('figure', { blockType: 'image' })
  const chart = block('chart', { chartDisplay: { kind: 'bar', categories: ['a'], series: [] } })
  const shapeOf = (editor: Editor) =>
    editor.getJSON().content!.map((n) => (n.attrs?.label as string) ?? editorText(n as JsonNode))
  const editorText = (n: JsonNode): string => n.text ?? (n.content ?? []).map(editorText).join('')

  it.each([
    ['a picture block alone', [figure], ['new', 'figure']],
    ['a picture with its caption', [figure, para([text('old')])], ['figure', 'new']],
    ['text around a chart', [para([text('old')]), chart, para([text('old')])], ['new', 'chart']],
  ])('replacing %s with text keeps what is not text', async (_name, content, expected) => {
    const editor = createEditor(content)
    const r = await replace(editor, 0, content.length - 1, '<p>new</p>')
    expect(r.output).toContain('1 picture(s) that were in the replaced range')
    expect(shapeOf(editor)).toEqual(expected)
  })

  it('a rewritten table keeps the picture of an unchanged cell once, and that of a changed cell', async () => {
    const made = createEditor([para([text('Body')])])
    await replace(made, 0, 0, '<table><tr><td>same</td><td>old</td></tr></table>')
    const table = made.getJSON() as JsonNode
    const lines = table.content![0]!.content![0]!.content!.map((cell) => cell.content![0]!)
    lines.forEach((line, i) =>
      line.content!.push({ ...picture(), attrs: { dataUrl: PNG, widthPx: i + 1 } }),
    )
    const editor = createEditor(table.content!)
    expect(pictureCount(editor)).toBe(2)
    const r = await replace(editor, 0, 0, '<table><tr><td>same</td><td>new</td></tr></table>')
    expect(r.output).toContain('1 picture(s) that were in the replaced range')
    expect(pictureCount(editor)).toBe(2)
  })

  it.each([
    ['<pre>code</pre>', 'code'],
    ['<table><tr><td>cell</td></tr></table>', 'cell'],
  ])(
    'a picture gets a paragraph of its own beside %s, and the result counts it',
    async (html, words) => {
      const editor = createEditor([para([text('Old '), picture()])])
      const r = await replace(editor, 0, 0, html)
      expect(r.output).toContain('Replaced blocks 0-0 with 2 block(s)')
      expect(shapeOf(editor)).toEqual([words, ''])
      expect(serializeRangeToHtml(editor, 0, 1)).toContain('doc:1.0')
    },
  )

  it('a tracked rewrite leaves the picture in the struck text only', async () => {
    const editor = createEditor([para([text('Old '), picture()])])
    const r = await executeTool(
      editor,
      {
        id: 't',
        name: 'replace_blocks',
        input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>New</p>' },
      },
      NUM_IDS,
      { author: 'a' },
    )
    expect(r.output).toContain('deleted (as a tracked change the user can reject)')
    expect(pictureCount(editor)).toBe(1)
  })

  it("a carried-over picture does not strip the selection's inherited run marks from the new text", async () => {
    const editor = createEditor([
      para([
        { type: 'text', text: 'Bold ', marks: [{ type: 'bold' }] },
        picture([{ type: 'docTextStyle', attrs: { color: 'FF0000' } }]),
        { type: 'text', text: ' tail', marks: [{ type: 'bold' }] },
      ]),
    ])
    editor.commands.setTextSelection({ from: 1, to: 7 })
    const r = await executeTool(
      editor,
      { id: 't', name: 'replace_selection', input: { html: 'Strong <img src="doc:0.0">' } },
      NUM_IDS,
    )
    expect(r.isError, r.output).toBeFalsy()
    const first = editor.state.doc.child(0).content.child(0)
    expect(first.text).toBe('Strong ')
    expect(first.marks.some((m) => m.type.name === 'bold')).toBe(true)
  })
})
