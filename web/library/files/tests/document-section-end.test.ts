// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import JSZip from 'jszip'
import { describe, expect, onTestFinished, test } from 'vitest'
import {
  blocksToPmDoc,
  pmDocToSavePlan,
  type PmNode,
} from '../../../../apps/docs/src/renderer/editor/convert'
import { editorExtensions } from '../../../../apps/docs/src/renderer/editor/extensions'
import { parseDocx, saveDocx } from '@genoffice/docx-engine'
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'

const END = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>'
const text = (words: string, pPr = '') =>
  `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${words}</w:t></w:r></w:p>`
const control = (tag: string, content: string) =>
  `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const ITEM = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks),
  })
  onTestFinished(() => editor.destroy())
  const startOf = (words: string) => {
    let start = 0
    editor.state.doc.descendants((node, pos) => {
      if (node.text?.startsWith(words)) start = pos
    })
    return start
  }
  return {
    editor,
    startOf,
    texts: () => editor.state.doc.textBetween(0, editor.state.doc.content.size, '|'),
    async save() {
      const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const zip = await JSZip.loadAsync(await saveDocx(parsed, saveBlocks))
      return zip.file('word/document.xml')!.async('string')
    },
    press(key: string, words: string, offset = 0) {
      editor.commands.setTextSelection(startOf(words) + offset)
      const event = new KeyboardEvent('keydown', { key })
      editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
    },
  }
}
const paragraphs = (xml: string) => xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g)!

describe('a section stays when its last paragraph is', () => {
  test('joined to the one before it, and undo gives both back', async () => {
    const { editor, press, save, texts } = await open(
      text('One') + text('Two', END) + text('Three'),
    )
    const before = await save()
    press('Backspace', 'Two')
    expect(texts()).toBe('OneTwo|Three')
    const [joined, last] = paragraphs(await save())
    expect(joined).toContain(END)
    expect(last).not.toContain('<w:sectPr>')
    editor.commands.undo()
    expect(await save()).toBe(before)
  })

  test('an item of a list that is split and joined again', async () => {
    const { press, save, startOf, texts } = await open(text('OneTwo', ITEM + END) + text('Three'))
    press('Enter', 'One', 3)
    expect(startOf('Two')).toBeGreaterThan(0)
    for (const _step of ['number', 'indent', 'paragraph']) press('Backspace', 'Two')
    expect(texts()).toBe('OneTwo|Three')
    expect(paragraphs(await save())[0]).toContain(END)
  })

  test('an item of a list that loses its number and is joined', async () => {
    const { press, save, texts } = await open(text('One') + text('Two', ITEM + END) + text('Three'))
    press('Backspace', 'Two')
    expect(paragraphs(await save())[1]).toContain(END)
    for (const _step of ['indent', 'paragraph']) press('Backspace', 'Two')
    expect(texts()).toBe('OneTwo|Three')
    expect(paragraphs(await save())[0]).toContain(END)
  })

  test('partly replaced by a paste that begins in the one before it', async () => {
    const { editor, save, startOf, texts } = await open(
      text('One') + text('Two', END) + text('Three'),
    )
    editor.commands.setTextSelection({ from: startOf('One') + 1, to: startOf('Two') + 1 })
    const lines = ['new', 'lines'].map((words) =>
      editor.schema.nodes.docParagraph!.create(null, editor.schema.text(words)),
    )
    editor.view.dispatch(editor.state.tr.replaceSelection(new Slice(Fragment.from(lines), 1, 1)))
    expect(texts()).toBe('Onew|lineswo|Three')
    const [first, second, last] = paragraphs(await save())
    expect(second).toContain(END)
    expect(first! + last!).not.toContain('<w:sectPr>')
  })
})

test('a content control stays around a paragraph that is joined to the end of a section', async () => {
  const { press, save } = await open(
    control('part', text('One')) + text('Two', END) + text('Three'),
  )
  press('Backspace', 'Two')
  const xml = await save()
  expect(xml).toMatch(/<w:tag w:val="part"\/>(?:(?!<\/w:sdt>)[\s\S])*One[\s\S]*Two[\s\S]*<\/w:sdt>/)
  expect(paragraphs(xml)[0]).toContain(END)
})

test('a second save closes a content control once, after a part of it became a heading', async () => {
  const { editor, save, startOf } = await open(
    control('part', text('One') + text('Two')) + text('Three'),
  )
  editor.commands.setTextSelection(startOf('One'))
  editor.commands.setNode('docHeading', { level: 1 })
  editor.commands.deleteRange({ from: startOf('Two') - 1, to: startOf('Two') + 4 })
  const first = await save()
  expect(first.match(/<\/w:sdt>/g)).toHaveLength(1)
  expect(await save()).toBe(first)
})
