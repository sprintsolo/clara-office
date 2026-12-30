// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import JSZip from 'jszip'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { parseDocx, readSections } from '@genoffice/docx-engine'
import { parseHtmlFragment, replaceBlockRange } from '../../apps/docs/src/renderer/ai/protocol'
import { EMPTY_HF_VARIANTS } from '../../apps/docs/src/renderer/doc-state'
import { blocksToPmDoc } from '../../apps/docs/src/renderer/editor/convert'
import { editorExtensions } from '../../apps/docs/src/renderer/editor/extensions'
import { acceptAllRevisions } from '../../apps/docs/src/renderer/editor/revisions'
import { save, type FileActionContext } from '../../apps/docs/src/renderer/file-actions'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'

const words = (text: string, look = '') =>
  `<w:p><w:pPr>${look}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
const control = (tag: string, content: string, id = '') =>
  `<w:sdt><w:sdtPr>${id && `<w:id w:val="${id}"/>`}<w:tag w:val="${tag}"/></w:sdtPr>` +
  `<w:sdtContent>${content}</w:sdtContent></w:sdt>`
const [before, after] = [words('Before'), words('After')]
const heading = words('Heading', '<w:pStyle w:val="Heading2"/>')
const lines = ['Line1', 'Line2', 'Line3'].map((text) => words(text)).join('')

function outlineOf(xml: string): string {
  const pieces =
    /<w:tag w:val="([^"]*)"\/><\/w:sdtPr>|(<\/w:sdt>)|<w:(?:t|delText)(?: [^>]*)?>([^<]*)/g
  return [...xml.matchAll(pieces)]
    .map(([, tag, isEnd, text]) => (isEnd ? ']' : tag === undefined ? text : `${tag} [`))
    .join(' ')
}

async function open(...content: string[]) {
  const parsed = await parseDocx(await buildDocx({ bodyXml: content.join('') }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks),
  })
  let written = new ArrayBuffer(0)
  const saveDocx = async (_path: string, data: ArrayBuffer) => {
    written = data
    return { ok: true }
  }
  window.desktop = { saveDocx } as unknown as typeof window.desktop
  vi.stubGlobal('CSS', { escape: String })
  onTestFinished(() => {
    editor.destroy()
    vi.unstubAllGlobals()
  })
  const state: Record<string, unknown> = {
    editor,
    doc: { parsed, filePath: '/a.docx', fileName: 'a.docx', hash: 'a' },
    dirtyRef: { current: false },
    saveInFlightRef: { current: false },
    saveIncompleteRef: { current: false },
    inkAnnotations: [],
    sections: readSections(parsed),
    sectionsDirty: [],
    pgNumDirtySections: [],
    hfVariants: EMPTY_HF_VARIANTS,
    hfVariantsDirty: [],
    sectionHfEdits: {},
    hfLinks: {},
    styleUpserts: {},
    pendingNumbering: { newDefs: [], restartNums: [] },
    setDoc: (next: (doc: unknown) => unknown) => (state.doc = next(state.doc)),
  }
  const context = new Proxy(state, {
    get: (target, name) =>
      name in target || !/^(?:set|on|end)[A-Z]/.test(String(name))
        ? target[String(name)]
        : () => {},
  }) as unknown as FileActionContext
  const startOf = (block: number) => {
    let at = 0
    for (let i = 0; i < block; i++) at += editor.state.doc.child(i).nodeSize
    return at
  }
  return {
    editor,
    replace(from: number, to: number, html: string, track?: { author: string }) {
      const nodes = parseHtmlFragment(html, { bullet: '1', ordered: '2' })
      replaceBlockRange(editor, from, to, nodes, track)
    },
    remove: (from: number, count: number) =>
      editor.view.dispatch(editor.state.tr.delete(startOf(from), startOf(from + count))),
    async save() {
      expect(await save(context, false)).toBe(true)
      editor.view.dispatch(closeHistory(editor.state.tr))
      const zip = await JSZip.loadAsync(written)
      return outlineOf(await zip.file('word/document.xml')!.async('string'))
    },
  }
}

describe('a content control that undo brings back after a save', () => {
  const nested = control(
    'out',
    words('O1') + control('in', words('I1') + words('I2'), '2') + words('O2'),
    '1',
  )
  test.each([
    ['of three paragraphs', control('a', lines, '1'), 'a [ Line1 Line2 Line3 ]'],
    ['around another one', nested, 'out [ O1 in [ I1 I2 ] O2 ]'],
  ])('%s is in the file again, when the whole text was typed over', async (_, content, kept) => {
    const { editor, save } = await open(before, content, after)
    editor.commands.selectAll()
    editor.view.dispatch(editor.state.tr.insertText('q'))
    expect(await save()).toBe('q')
    editor.commands.undo()
    expect(await save()).toBe(`Before ${kept} After`)
  })

  test('is in the file again, when only its paragraphs were deleted', async () => {
    const { editor, remove, save } = await open(before, control('a', lines, '1'), after)
    remove(1, 3)
    expect(await save()).toBe('Before After')
    editor.commands.undo()
    expect(await save()).toBe('Before a [ Line1 Line2 Line3 ] After')
  })

  test.each([
    ['id', '7'],
    ['tag and no id', ''],
  ])('is beside the one of the same %s, and not in it', async (_, id) => {
    const twins = [control('a', words('X'), id), control('a', words('Y'), id)]
    const { editor, remove, save } = await open(before, ...twins, after)
    remove(2, 1)
    expect(await save()).toBe('Before a [ X ] After')
    editor.commands.undo()
    expect(await save()).toBe('Before a [ X ] a [ Y ] After')
  })
})

describe('text that takes the place of a content control and of what follows it', () => {
  test('leaves one control', async () => {
    const { replace, save } = await open(before, control('a', words('X'), '1'), heading, after)
    replace(1, 2, '<p>N1</p><h2>K</h2><p>N2</p>')
    expect(await save()).toBe('Before a [ N1 ] K N2 After')
  })

  test('is not in the control beside its own, when the rest of its own is deleted', async () => {
    const inner = [control('b', words('X') + words('Y'), '2'), control('c', words('Z'), '3')]
    const { remove, replace, save } = await open(before, control('a', inner.join(''), '1'), after)
    replace(2, 2, '<p>N1</p><p>N2</p>')
    remove(1, 2)
    expect(await save()).toBe('Before N2 a [ b [ ] c [ Z ] ] After')
  })

  test('leaves one control, when the change is tracked', async () => {
    const { editor, replace, save } = await open(
      ...[before, control('a', words('X'), '1'), words('Y'), after],
    )
    replace(1, 2, '<p>N1</p><p>N2</p>', { author: 'R' })
    expect(await save()).toBe('Before a [ X ] Y N1 N2 After')
    acceptAllRevisions(editor)
    expect(await save()).toBe('Before N1 N2 After')
  })
})

test('all new paragraphs are in the control also when the change is tracked', async () => {
  const { editor, replace, save } = await open(before, control('a', words('X'), '1'), after)
  replace(1, 1, '<p>N1</p><p>N2</p>', { author: 'R' })
  expect(await save()).toBe('Before a [ X N1 N2 ] After')
  acceptAllRevisions(editor)
  expect(await save()).toBe('Before a [ N1 N2 ] After')
})
