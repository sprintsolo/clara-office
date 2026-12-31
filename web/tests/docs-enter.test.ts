// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import JSZip from 'jszip'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { insertPageBreak } from '../../apps/docs/src/renderer/editor/page-break'
import {
  blocksToPmDoc,
  pmDocToSavePlan,
  type PmNode,
} from '../../apps/docs/src/renderer/editor/convert'
import { EMPTY_HF_VARIANTS } from '../../apps/docs/src/renderer/doc-state'
import { editorExtensions } from '../../apps/docs/src/renderer/editor/extensions'
import { formattingMarksPluginKey } from '../../apps/docs/src/renderer/editor/formatting-marks'
import {
  headingBodyRange,
  sectionEndTest,
} from '../../apps/docs/src/renderer/editor/heading-collapse'
import { collectHeadings } from '../../apps/docs/src/renderer/editor/headings'
import { moveBlocks } from '../../apps/docs/src/renderer/editor/move-block'
import { rejectAllRevisions } from '../../apps/docs/src/renderer/editor/revisions'
import { save as saveFile, type FileActionContext } from '../../apps/docs/src/renderer/file-actions'
import { applySectPrRewrites } from '../../apps/docs/src/renderer/sectpr-rewrite'
import { parseDocx, readSections, saveDocx } from '@genoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'

const END = '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr>'
const HEADING = '<w:pStyle w:val="Heading1"/>'
const ITEM = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
const paragraph = (words: string, pPr = '') =>
  `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${words}</w:t></w:r></w:p>`

const control = (id: number, content: string, kind = '') =>
  `<w:sdt><w:sdtPr><w:tag w:val="t${id}"/><w:id w:val="${id}"/>${kind}</w:sdtPr>` +
  `<w:sdtContent>${content}</w:sdtContent></w:sdt>`

function outline(xml: string): string {
  const body = xml.slice(xml.indexOf('<w:body>'))
  const parts = /<w:sdt>[\s\S]*?<w:id w:val="(\d+)"\/>|<\/w:sdt>|<w:p[ >][\s\S]*?<\/w:p>/g
  return [...body.matchAll(parts)]
    .map(([part, id]) => {
      if (id) return `[${id}`
      if (part === '</w:sdt>') return ']'
      const text = [...part.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>/g)]
      const words = text.map(([, each]) => each ?? '|').join('')
      return `¶${words}${part.includes('<w:sectPr>') ? '§' : ''}`
    })
    .join(' ')
}

async function documentXml(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  return zip.file('word/document.xml')!.async('string')
}

function saving(editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) {
  let written = new ArrayBuffer(0)
  const saveDocxFile = async (_path: string, data: ArrayBuffer) => {
    written = data
    return { ok: true }
  }
  window.desktop = { saveDocx: saveDocxFile } as unknown as typeof window.desktop
  vi.stubGlobal('CSS', { escape: String })
  onTestFinished(() => void vi.unstubAllGlobals())
  const state: Record<string, unknown> = {
    editor,
    doc: { parsed, filePath: '/a.docx', fileName: 'a.docx', hash: 'a' },
    ...{ dirtyRef: { current: false }, saveInFlightRef: { current: false } },
    ...{ saveIncompleteRef: { current: false }, inkAnnotations: [], sectionsDirty: [] },
    ...{ sections: readSections(parsed), pgNumDirtySections: [], hfVariants: EMPTY_HF_VARIANTS },
    ...{ hfVariantsDirty: [], sectionHfEdits: {}, hfLinks: {}, styleUpserts: {} },
    pendingNumbering: { newDefs: [], restartNums: [] },
    setDoc: (next: (doc: unknown) => unknown) => (state.doc = next(state.doc)),
  }
  const context = new Proxy(state, {
    get: (target, name) =>
      name in target
        ? target[String(name)]
        : /^(?:set|on|end)[A-Z]/.test(String(name))
          ? () => {}
          : undefined,
  })
  return async () => {
    expect(await saveFile(context as unknown as FileActionContext, false)).toBe(true)
    return documentXml(written)
  }
}

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks),
  })
  onTestFinished(() => editor.destroy())
  const place = (words: string, offset = 0) => {
    let found = -1
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.text?.includes(words)) found = pos + node.text.indexOf(words) + offset
    })
    return found
  }
  return {
    editor,
    place,
    saveOn: saving(editor, parsed),
    enter(from: number, to = from) {
      editor.commands.setTextSelection({ from, to })
      const event = new KeyboardEvent('keydown', { key: 'Enter' })
      editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
    },
    paste(at: number, lines: string[]) {
      const { docParagraph } = editor.schema.nodes
      const content = lines.map((line) => docParagraph!.create(null, editor.schema.text(line)))
      const { tr } = editor.state
      editor.view.dispatch(tr.replace(at, at, new Slice(Fragment.from(content), 1, 1)))
    },
    async save(options?: Parameters<typeof saveDocx>[2], wider?: string) {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const own = parsed.blocks.find((block) => block.originalXml?.includes(END))!
      const edit = { from: END, to: wider ?? END, originalXml: own?.originalXml ?? '' }
      const blocks = wider
        ? applySectPrRewrites(
            plan.saveBlocks,
            plan.saveBlockIndexByDocx,
            new Map([[own.docxIndex!, edit]]),
          )
        : plan.saveBlocks
      return documentXml(await saveDocx(parsed, blocks, options))
    },
  }
}

describe('a section ends with the second half of its last paragraph after', () => {
  const inSection = (pPr = '') => paragraph('First') + paragraph('OneTwo', pPr) + paragraph('Next')

  test('Enter in it, and undo gives the file back', async () => {
    const { editor, enter, place, save } = await open(inSection(END))
    const before = await save()
    enter(place('OneTwo', 3))
    const after = await save()
    expect(outline(after)).toBe('¶First ¶One ¶Two§ ¶Next')
    expect(after).toContain(END)
    for (const words of ['First', 'Next']) expect(after).toContain(paragraph(words))
    expect(await save()).toBe(after)
    editor.commands.undo()
    expect(await save()).toBe(before)
    editor.commands.redo()
    expect(await save()).toBe(after)
  })

  test.each([
    ['at its end', 6, 'More', '¶First ¶OneTwo ¶More§ ¶Next'],
    ['at its start', 0, '', '¶First ¶ ¶OneTwo§ ¶Next'],
  ])('Enter %s', async (_where, offset, typed, expected) => {
    const { editor, enter, place, save } = await open(inSection(END))
    enter(place('OneTwo', offset))
    if (typed) editor.commands.insertContent(typed)
    expect(outline(await save())).toBe(expected)
  })

  test('Enter in each half again', async () => {
    const { enter, place, save } = await open(inSection(END))
    enter(place('OneTwo', 3))
    enter(place('Two', 1))
    enter(place('One', 1))
    expect(outline(await save())).toBe('¶First ¶O ¶ne ¶T ¶wo§ ¶Next')
  })

  test('Enter in it when its text was deleted', async () => {
    const { editor, enter, place, save } = await open(inSection(END))
    const start = place('OneTwo')
    editor.commands.deleteRange({ from: start, to: start + 6 })
    enter(start)
    expect(outline(await save())).toBe('¶First ¶ ¶§ ¶Next')
  })

  test.each([
    ['a heading', HEADING],
    ['an item of a list', ITEM],
  ])('Enter in %s', async (_kind, pPr) => {
    for (const [offset, expected] of [
      [3, '¶First ¶One ¶Two§ ¶Next'],
      [6, '¶First ¶OneTwo ¶§ ¶Next'],
      [0, '¶First ¶ ¶OneTwo§ ¶Next'],
    ] as const) {
      const { enter, place, save } = await open(inSection(pPr + END))
      enter(place('OneTwo', offset))
      expect(outline(await save())).toBe(expected)
    }
  })

  test('Enter over a selection that begins in another paragraph', async () => {
    const { enter, place, save } = await open(inSection(END))
    enter(place('First', 2), place('OneTwo', 3))
    expect(outline(await save())).toBe('¶Fi ¶Two§ ¶Next')
  })

  test('a paste of several paragraphs into it', async () => {
    const { editor, paste, place, save } = await open(inSection(END))
    const before = await save()
    paste(place('OneTwo', 3), ['a', 'b', 'c'])
    expect(outline(await save())).toBe('¶First ¶Onea ¶b ¶cTwo§ ¶Next')
    editor.commands.undo()
    expect(await save()).toBe(before)
  })

  test('a page break in it', async () => {
    const { editor, place, save } = await open(inSection(END))
    editor.commands.setTextSelection(place('OneTwo', 3))
    insertPageBreak(editor)
    expect(outline(await save())).toBe('¶First ¶One ¶Two§ ¶Next')
  })

  test('Enter and a paste while changes are tracked, until they are rejected', async () => {
    for (const split of ['enter', 'paste'] as const) {
      const { editor, enter, paste, place, save } = await open(inSection(END))
      Object.assign(editor.storage.trackChanges, { enabled: true, author: 'A' })
      if (split === 'enter') enter(place('OneTwo', 6))
      else paste(place('OneTwo', 6), ['x', 'More'])
      expect(outline(await save())).toBe(
        split === 'enter' ? '¶First ¶OneTwo ¶§ ¶Next' : '¶First ¶OneTwox ¶More§ ¶Next',
      )
      rejectAllRevisions(editor)
      expect(outline(await save())).toBe('¶First ¶OneTwo§ ¶Next')
    }
  })

  test('Enter, undo and redo, each with a save behind it', async () => {
    for (const pPr of ['', HEADING, ITEM])
      for (const [offset, halves] of [
        [3, '¶One ¶Two§'],
        [6, '¶OneTwo ¶§'],
        [0, '¶ ¶OneTwo§'],
      ] as const) {
        const { editor, enter, place, saveOn } = await open(inSection(pPr + END))
        enter(place('OneTwo', offset))
        expect(outline(await saveOn())).toBe(`¶First ${halves} ¶Next`)
        editor.commands.undo()
        expect(outline(await saveOn())).toBe('¶First ¶OneTwo§ ¶Next')
        editor.commands.redo()
        expect(outline(await saveOn())).toBe(`¶First ${halves} ¶Next`)
        editor.commands.undo()
        editor.commands.redo()
        expect(outline(await saveOn())).toBe(`¶First ${halves} ¶Next`)
      }
  })

  test('Enter at its end and a save, and the new line can still be typed into', async () => {
    for (const pPr of ['', HEADING, ITEM]) {
      const { editor, enter, place, saveOn } = await open(inSection(pPr + END))
      enter(place('OneTwo', 6))
      expect(outline(await saveOn())).toBe('¶First ¶OneTwo ¶§ ¶Next')
      editor.view.dispatch(closeHistory(editor.state.tr))
      editor.commands.insertContent('More')
      const typed = await saveOn()
      expect(outline(typed)).toBe('¶First ¶OneTwo ¶More§ ¶Next')
      expect(typed).toContain(END)
      editor.commands.undo()
      expect(outline(await saveOn())).toBe('¶First ¶OneTwo ¶§ ¶Next')
      editor.commands.undo()
      expect(outline(await saveOn())).toBe('¶First ¶OneTwo§ ¶Next')
    }
  })

  test('Enter at its end and a save, when the new line is deleted again', async () => {
    const press = ({ editor }: Awaited<ReturnType<typeof open>>, key: string, at: number) => {
      editor.commands.setTextSelection(at)
      const event = new KeyboardEvent('keydown', { key })
      editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
    }
    const before = (words: string) => (opened: Awaited<ReturnType<typeof open>>) =>
      press(opened, 'Backspace', opened.place(words))
    const inLine = (opened: Awaited<ReturnType<typeof open>>) =>
      press(opened, 'Delete', opened.place('Next') - 2)
    for (const [content, all] of [
      [paragraph('OneTwo', END), '#'],
      [control(7, paragraph('OneTwo', END)), '[7 # ]'],
    ] as const)
      for (const removeLine of [before('Next'), inLine])
        for (const lines of [1, 2]) {
          const opened = await open(paragraph('First') + content + paragraph('Next'))
          const { editor, enter, place, saveOn } = opened
          const outlineWith = (halves: string) => `¶First ${all.replace('#', halves)} ¶Next`
          for (let line = 0; line < lines; line++) enter(place('Next') - 2)
          const withLines = outlineWith(`¶OneTwo${' ¶'.repeat(lines)}§`)
          expect(outline(await saveOn())).toBe(withLines)
          editor.view.dispatch(closeHistory(editor.state.tr))
          for (let line = 0; line < lines; line++) removeLine(opened)
          const removed = await saveOn()
          expect(outline(removed)).toBe(outlineWith('¶OneTwo§'))
          expect(removed).toContain(END)
          editor.commands.undo()
          expect(outline(await saveOn())).toBe(withLines)
        }
  })

  test('its text and then the paragraph are deleted, and the section ends no more', async () => {
    const { editor, place, saveOn } = await open(inSection(END))
    editor.commands.deleteRange({ from: place('OneTwo'), to: place('OneTwo', 6) })
    expect(outline(await saveOn())).toBe('¶First ¶§ ¶Next')
    editor.commands.deleteRange({ from: place('Next') - 3, to: place('Next') - 1 })
    expect(outline(await saveOn())).toBe('¶First ¶Next')
  })

  test('Enter twice, when the last part comes back after a save without it', async () => {
    const { editor, enter, place, saveOn } = await open(inSection(END))
    enter(place('OneTwo', 3))
    enter(place('Two', 1))
    editor.view.dispatch(closeHistory(editor.state.tr))
    editor.commands.deleteRange({ from: place('wo') - 1, to: place('wo') + 3 })
    expect(outline(await saveOn())).toBe('¶First ¶One ¶T§ ¶Next')
    editor.commands.undo()
    expect(outline(await saveOn())).toBe('¶First ¶One ¶T ¶wo§ ¶Next')
  })

  test('it is joined to the end of the section before it, and undo gives both sections back', async () => {
    const other = END.replace('16838', '20000')
    for (const first of [paragraph('One', other), control(7, paragraph('One', other))])
      for (const second of [paragraph('Two', END), control(8, paragraph('Two', END))])
        for (const [offset, end] of [
          [3, 0],
          [1, 2],
        ] as const)
          for (const times of [1, 2]) {
            const { editor, place, saveOn } = await open(first + second + paragraph('Next'))
            const before = await saveOn()
            editor.commands.deleteRange({ from: place('One', offset), to: place('Two', end) })
            for (let more = 1; more < times; more++) {
              editor.commands.undo()
              editor.commands.redo()
            }
            editor.commands.undo()
            expect(await saveOn()).toBe(before)
          }
  })

  test('Enter on the screen as well', async () => {
    const { editor, enter, place } = await open(
      paragraph('Head', HEADING) + paragraph('OneTwo', END) + paragraph('Next'),
    )
    const { state, view } = editor
    const breaks = new Map([[1, 'nextPage']])
    view.dispatch(state.tr.setMeta(formattingMarksPluginKey, { on: true, breaks }))
    enter(place('OneTwo', 3))
    const marked = view.dom.querySelectorAll('.doc-sect-break-mark')
    expect([...marked].map((each) => each.textContent)).toEqual([expect.stringContaining('Two')])
    const { doc } = editor.state
    const hidden = headingBodyRange(doc, collectHeadings(doc), 0, sectionEndTest(new Set([1])))
    expect(doc.textBetween(hidden!.from, hidden!.to)).toBe('One')
  })

  test('Enter, with the page setup and the header that it gets in the same save', async () => {
    const { enter, place, save } = await open(inSection(END))
    enter(place('OneTwo', 3))
    const wide = END.replace('16838', '20000')
    const hf = { text: '', hasPageNumber: false, paras: [{ runs: [{ text: 'Head' }] }] }
    const xml = await save({ sectionHf: [{ lastBlockIndex: 1, kind: 'header', hf }] }, wide)
    expect(outline(xml)).toBe('¶First ¶One ¶Two§ ¶Next')
    expect(xml).toMatch(/<w:sectPr><w:headerReference [^>]*\/><w:pgSz w:w="20000"/)
  })
})

test('the bookmark and the comment of a paragraph that Enter splits stay, once each', async () => {
  for (const pPr of [END, ITEM + END, ITEM, '']) {
    const { enter, place, save } = await open(
      `<w:p><w:pPr>${pPr}</w:pPr><w:bookmarkStart w:id="9" w:name="mark"/><w:commentRangeStart w:id="0"/>` +
        '<w:r><w:t>OneTwo</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>' +
        `<w:bookmarkEnd w:id="9"/></w:p>${paragraph('Next')}`,
    )
    enter(place('OneTwo', 3))
    const xml = await save()
    expect(outline(xml)).toBe(`¶One ¶Two${pPr.includes(END) ? '§' : ''} ¶Next`)
    for (const mark of [
      'bookmarkStart',
      'commentRangeStart',
      'commentRangeEnd',
      'commentReference',
    ])
      expect(xml.match(new RegExp(`<w:${mark} `, 'g'))).toHaveLength(1)
  }
})

const around = (content: string) => paragraph('First') + content + paragraph('Next')

describe('both halves of a paragraph stay in its content control after', () => {
  test('Enter in it, and undo gives the file back', async () => {
    const { editor, enter, place, save } = await open(around(control(7, paragraph('OneTwo'))))
    const before = await save()
    enter(place('OneTwo', 3))
    const after = await save()
    expect(outline(after)).toBe('¶First [7 ¶One ¶Two ] ¶Next')
    for (const words of ['First', 'Next']) expect(after).toContain(paragraph(words))
    expect(await save()).toBe(after)
    editor.commands.undo()
    expect(await save()).toBe(before)
    editor.commands.redo()
    expect(await save()).toBe(after)
  })

  test.each([
    ['a paragraph', ''],
    ['a heading', HEADING],
    ['an item of a list', ITEM],
  ])('Enter in %s', async (_kind, pPr) => {
    for (const [offset, expected] of [
      [3, '¶First [7 ¶One ¶Two ] ¶Next'],
      [6, '¶First [7 ¶OneTwo ¶ ] ¶Next'],
      [0, '¶First [7 ¶ ¶OneTwo ] ¶Next'],
    ] as const) {
      const { enter, place, save } = await open(around(control(7, paragraph('OneTwo', pPr))))
      enter(place('OneTwo', offset))
      expect(outline(await save())).toBe(expected)
    }
  })

  test('Enter in it when it is empty, and in each half again', async () => {
    const { enter, place, save } = await open(around(control(7, paragraph(''))))
    enter(place('Next') - 2)
    expect(outline(await save())).toBe('¶First [7 ¶ ¶ ] ¶Next')
    const again = await open(around(control(7, paragraph('OneTwo'))))
    again.enter(again.place('OneTwo', 3))
    again.enter(again.place('Two', 1))
    again.enter(again.place('One', 1))
    expect(outline(await again.save())).toBe('¶First [7 ¶O ¶ne ¶T ¶wo ] ¶Next')
  })

  test('Enter twice at the end of a list', async () => {
    const { editor, enter, place, save } = await open(around(control(7, paragraph('OneTwo', ITEM))))
    enter(place('OneTwo', 6))
    enter(editor.state.selection.from)
    expect(outline(await save())).toBe('¶First [7 ¶OneTwo ¶ ] ¶Next')
  })

  test.each([
    ['a paragraph', ''],
    ['a heading', HEADING],
    ['an item of a list', ITEM],
  ])('Enter in the first, the middle and the last one of three, each %s', async (_kind, pPr) => {
    for (const [words, expected] of [
      ['Aaa', '¶First [7 ¶A ¶aa ¶Bbb ¶Ccc ] ¶Next'],
      ['Bbb', '¶First [7 ¶Aaa ¶B ¶bb ¶Ccc ] ¶Next'],
      ['Ccc', '¶First [7 ¶Aaa ¶Bbb ¶C ¶cc ] ¶Next'],
    ] as const) {
      const lines = ['Aaa', 'Bbb', 'Ccc'].map((line) => paragraph(line, pPr))
      const { enter, place, save } = await open(around(control(7, lines.join(''))))
      enter(place(words, 1))
      expect(outline(await save())).toBe(expected)
    }
  })

  test('Enter over a selection, and a paste', async () => {
    const three = around(control(7, ['Aaa', 'Bbb', 'Ccc'].map((line) => paragraph(line)).join('')))
    const selected = await open(three)
    selected.enter(selected.place('Aaa', 1), selected.place('Ccc', 1))
    expect(outline(await selected.save())).toBe('¶First [7 ¶A ¶cc ] ¶Next')
    const several = await open(three)
    several.paste(several.place('Ccc', 1), ['x', 'y', 'z'])
    expect(outline(await several.save())).toBe('¶First [7 ¶Aaa ¶Bbb ¶Cx ¶y ¶zcc ] ¶Next')
    const one = await open(around(control(7, paragraph('OneTwo'))))
    one.paste(one.place('OneTwo', 3), ['x', 'y', 'z'])
    expect(outline(await one.save())).toBe('¶First [7 ¶Onex ¶y ¶zTwo ] ¶Next')
  })

  test.each([
    ['[7 [8 ¶OneTwo ] ]', control(7, control(8, paragraph('OneTwo')))],
    ['[7 [8 ¶OneTwo ] ¶Aaa ]', control(7, control(8, paragraph('OneTwo')) + paragraph('Aaa'))],
    ['[7 ¶Aaa [8 ¶OneTwo ] ]', control(7, paragraph('Aaa') + control(8, paragraph('OneTwo')))],
    ['[7 ¶OneTwo [8 ¶Aaa ] ]', control(7, paragraph('OneTwo') + control(8, paragraph('Aaa')))],
    ['[7 ¶OneTwo ] [8 ¶Aaa ]', control(7, paragraph('OneTwo')) + control(8, paragraph('Aaa'))],
    ['[8 ¶Aaa ] [7 ¶OneTwo ]', control(8, paragraph('Aaa')) + control(7, paragraph('OneTwo'))],
  ])('Enter, with other controls around, in %s', async (before, content) => {
    for (const [offset, halves] of [
      [3, '¶One ¶Two'],
      [0, '¶ ¶OneTwo'],
    ] as const) {
      const { enter, place, save } = await open(around(content))
      enter(place('OneTwo', offset))
      expect(outline(await save())).toBe(`¶First ${before.replace('¶OneTwo', halves)} ¶Next`)
    }
  })

  test('Enter at the end of a section, or while changes are tracked', async () => {
    const both = await open(around(control(7, paragraph('OneTwo', END))))
    both.enter(both.place('OneTwo', 3))
    expect(outline(await both.save())).toBe('¶First [7 ¶One ¶Two§ ] ¶Next')
    const tracked = await open(around(control(7, paragraph('OneTwo'))))
    Object.assign(tracked.editor.storage.trackChanges, { enabled: true, author: 'A' })
    tracked.enter(tracked.place('OneTwo', 3))
    expect(outline(await tracked.save())).toBe('¶First [7 ¶One ¶Two ] ¶Next')
    rejectAllRevisions(tracked.editor)
    expect(outline(await tracked.save())).toBe('¶First [7 ¶OneTwo ] ¶Next')
  })

  test('the empty paragraph at the end of a section is moved, each time with a save behind it', async () => {
    const move = async (
      { editor, saveOn }: Awaited<ReturnType<typeof open>>,
      way: -1 | 1,
      moved: string,
    ) => {
      expect(moveBlocks(editor, way)).toBe(true)
      expect(outline(await saveOn())).toBe(moved)
      editor.commands.insertContentAt(1, 'x')
      expect(outline(await saveOn())).toBe(moved.replace('¶', '¶x'))
    }
    const emptied = await open(
      control(7, paragraph('Aaa') + paragraph('Bbb')) +
        control(8, paragraph('Two', END) + paragraph('Ccc')) +
        paragraph('Next'),
    )
    const two = emptied.place('Two')
    emptied.editor.commands.setTextSelection({ from: two, to: two + 3 })
    emptied.editor.commands.deleteSelection()
    await move(emptied, -1, '[7 ¶Aaa [8 ¶§ ¶Bbb ] ¶Ccc ] ¶Next')

    for (const [way, moved] of [
      [-1, '¶First ¶§ [7 ¶One ¶Aaa ] ¶Next'],
      [1, '¶First [7 ¶One ¶Aaa ] ¶§ ¶Next'],
    ] as const) {
      const both = await open(around(control(7, paragraph('One', END) + paragraph('Aaa'))))
      both.enter(both.place('One', 3))
      expect(outline(await both.saveOn())).toBe('¶First [7 ¶One ¶§ ¶Aaa ] ¶Next')
      await move(both, way, moved)
    }
  })

  test('its text is dragged away together with the end of the section behind it', async () => {
    const { editor, place, saveOn } = await open(
      around(control(7, paragraph('One')) + paragraph('Two', END)),
    )
    const [from, to] = [place('One'), place('Two', 3)]
    const { tr, doc } = editor.state
    editor.view.dispatch(
      tr.delete(from, to).replace(place('First'), undefined, doc.slice(from, to)),
    )
    const dragged = '¶One ¶TwoFirst [7 ¶§ ] ¶Next'
    expect(outline(await saveOn())).toBe(dragged)
    editor.commands.insertContentAt(1, 'x')
    expect(outline(await saveOn())).toBe(dragged.replace('¶', '¶x'))
  })

  test('its text at the end of a section is deleted, also in a control in another', async () => {
    const { editor, place, saveOn } = await open(
      around(control(7, control(8, paragraph('One', END)))),
    )
    editor.commands.deleteRange({ from: place('One'), to: place('One', 3) })
    expect(outline(await saveOn())).toBe('¶First [7 [8 ¶§ ] ] ¶Next')
    editor.commands.insertContentAt(1, 'x')
    expect(outline(await saveOn())).toBe('¶xFirst [7 [8 ¶§ ] ] ¶Next')
  })

  test('Enter, when one half is deleted', async () => {
    for (const [words, left] of [
      ['One', 'Two'],
      ['Two', 'One'],
    ] as const) {
      const { editor, enter, place, save } = await open(around(control(7, paragraph('OneTwo'))))
      enter(place('OneTwo', 3))
      const start = place(words) - 1
      editor.commands.deleteRange({ from: start, to: start + 5 })
      expect(outline(await save())).toBe(`¶First [7 ¶${left} ] ¶Next`)
    }
  })

  test.each([
    ['a paragraph', ''],
    ['a heading', HEADING],
    ['an item of a list', ITEM],
  ])('Enter, undo and redo, each with a save behind it, in %s', async (_kind, pPr) => {
    for (const [offset, halves] of [
      [3, '¶One ¶Two'],
      [0, '¶ ¶OneTwo'],
    ] as const) {
      const { editor, enter, place, saveOn } = await open(
        around(control(7, paragraph('OneTwo', pPr))),
      )
      enter(place('OneTwo', offset))
      expect(outline(await saveOn())).toBe(`¶First [7 ${halves} ] ¶Next`)
      editor.commands.undo()
      expect(outline(await saveOn())).toBe('¶First [7 ¶OneTwo ] ¶Next')
      editor.commands.redo()
      expect(outline(await saveOn())).toBe(`¶First [7 ${halves} ] ¶Next`)
    }
  })

  test('a paragraph comes back that a save left out', async () => {
    for (const [words, left] of [
      ['Aaa', '¶Bbb ¶Ccc'],
      ['Bbb', '¶Aaa ¶Ccc'],
      ['Ccc', '¶Aaa ¶Bbb'],
    ] as const) {
      const lines = ['Aaa', 'Bbb', 'Ccc'].map((line) => paragraph(line)).join('')
      const { editor, place, saveOn } = await open(around(control(7, lines)))
      editor.commands.deleteRange({ from: place(words) - 1, to: place(words) + 4 })
      expect(outline(await saveOn())).toBe(`¶First [7 ${left} ] ¶Next`)
      editor.commands.undo()
      expect(outline(await saveOn())).toBe('¶First [7 ¶Aaa ¶Bbb ¶Ccc ] ¶Next')
    }
  })

  test('Enter in a paragraph that came back after a save without it', async () => {
    const [aaa, both, bbb] = ['Aaa', 'OneTwo', 'Bbb'].map((words) => paragraph(words)) as string[]
    for (const [content, all] of [
      [control(7, both), '[7 # ]'],
      [control(7, both + bbb), '[7 # ¶Bbb ]'],
      [control(7, aaa + both), '[7 ¶Aaa # ]'],
      [control(7, aaa + both + bbb), '[7 ¶Aaa # ¶Bbb ]'],
      [control(7, aaa) + control(7, both) + control(7, bbb), '[7 ¶Aaa ] [7 # ] [7 ¶Bbb ]'],
    ] as const)
      for (const [offset, halves] of [
        [3, '¶One ¶Two'],
        [6, '¶OneTwo ¶'],
        [0, '¶ ¶OneTwo'],
      ] as const) {
        const { editor, enter, place, saveOn } = await open(around(content))
        const start = place('OneTwo') - 1
        editor.commands.deleteRange({ from: start, to: start + 8 })
        await saveOn()
        editor.commands.undo()
        editor.view.dispatch(closeHistory(editor.state.tr))
        enter(place('OneTwo', offset))
        expect(outline(await saveOn())).toBe(`¶First ${all.replace('#', halves)} ¶Next`)
        editor.commands.undo()
        expect(outline(await saveOn())).toBe(`¶First ${all.replace('#', '¶OneTwo')} ¶Next`)
      }
  })

  test('Enter, undo and redo between controls that look the same', async () => {
    const lookalikes = [
      (content: string) => control(7, content),
      (content: string) => control(7, content).replace('<w:id w:val="7"/>', '<w:rPr/>'),
    ]
    const beside = (xml: string) =>
      outline(xml.replaceAll('<w:rPr/></w:sdtPr>', '<w:id w:val="7"/></w:sdtPr>'))
    for (const alike of lookalikes)
      for (const [offset, halves] of [
        [3, '¶One ¶Two'],
        [6, '¶OneTwo ¶'],
        [0, '¶ ¶OneTwo'],
      ] as const) {
        const { editor, enter, place, saveOn } = await open(
          around(['Aaa', 'OneTwo', 'Bbb'].map((words) => alike(paragraph(words))).join('')),
        )
        const all = (middle: string) => `¶First [7 ¶Aaa ] [7 ${middle} ] [7 ¶Bbb ] ¶Next`
        enter(place('OneTwo', offset))
        expect(beside(await saveOn())).toBe(all(halves))
        editor.commands.undo()
        expect(beside(await saveOn())).toBe(all('¶OneTwo'))
        editor.commands.redo()
        expect(beside(await saveOn())).toBe(all(halves))
      }
  })

  test('all paragraphs come back that a save left out, also into a control in another', async () => {
    const lines = ['Aaa', 'Bbb', 'Ccc'].map((line) => paragraph(line)).join('')
    const gone = await open(around(control(7, lines)))
    gone.editor.commands.deleteRange({ from: gone.place('Aaa') - 1, to: gone.place('Ccc') + 4 })
    expect(outline(await gone.saveOn())).toBe('¶First ¶Next')
    gone.editor.commands.undo()
    expect(outline(await gone.saveOn())).toBe('¶First [7 ¶Aaa ¶Bbb ¶Ccc ] ¶Next')

    const inner = await open(around(control(7, control(8, paragraph('OneTwo')))))
    inner.paste(inner.place('OneTwo', 3), ['x', 'y', 'z'])
    const pasted = '¶First [7 [8 ¶Onex ¶y ¶zTwo ] ] ¶Next'
    expect(outline(await inner.saveOn())).toBe(pasted)
    inner.editor.commands.undo()
    expect(outline(await inner.saveOn())).toBe('¶First [7 [8 ¶OneTwo ] ] ¶Next')
    inner.editor.commands.redo()
    expect(outline(await inner.saveOn())).toBe(pasted)
  })

  test('Enter on the screen as well', async () => {
    const { editor, enter, place } = await open(
      around(control(7, paragraph('OneTwo')) + control(7, paragraph('Aaa'))),
    )
    enter(place('OneTwo', 3))
    editor.view.dom.dispatchEvent(new FocusEvent('focus'))
    const framed = [...editor.view.dom.querySelectorAll('.has-sdt')]
    expect(framed.map((each) => each.textContent)).toEqual(['One', 'Two'])
    expect(framed.map((each) => each.getAttribute('data-sdt-alias'))).toEqual(['t7', null])
  })
})

describe('a save after each of an edit, its undo and its redo writes what one save writes', () => {
  const [aaa, both, bbb] = ['Aaa', 'OneTwo', 'Bbb'].map((words) => paragraph(words)) as string[]
  const alike = (content: string) => control(7, content).replace('<w:id w:val="7"/>', '<w:rPr/>')
  type Opened = Awaited<ReturnType<typeof open>>
  const backspace = ({ editor }: Opened, at: number) => {
    editor.commands.setTextSelection(at)
    const event = new KeyboardEvent('keydown', { key: 'Backspace' })
    editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
  }
  const edits: ((opened: Opened) => unknown)[] = [
    ({ enter, place }) => enter(place('OneTwo', 3)),
    ({ enter, place }) => enter(place('OneTwo', 0)),
    ({ enter, place }) => enter(place('OneTwo', 3), place('Bbb', 1)),
    ({ paste, place }) => paste(place('OneTwo', 3), ['p', 'q']),
    ({ editor, place }) => editor.commands.insertContentAt(place('OneTwo', 3), 'x'),
    (opened) => backspace(opened, opened.place('OneTwo')),
    (opened) => backspace(opened, opened.place('Bbb')),
    ({ editor, place }) =>
      editor.commands.deleteRange({ from: place('First', 2), to: place('OneTwo', 3) }),
  ]
  const deletion: (typeof edits)[number] = ({ editor, place }) =>
    editor.commands.deleteRange({ from: place('OneTwo') - 1, to: place('OneTwo') + 7 })
  test.each([
    ['one control', control(7, aaa + both + bbb)],
    ['three of one id', control(7, aaa) + control(7, both) + control(7, bbb)],
    ['three without an id', alike(aaa) + alike(both) + alike(bbb)],
    ['two of one id', control(7, aaa + both) + control(7, bbb + paragraph('Ccc'))],
    ['one in another', control(1, aaa + control(7, both) + bbb)],
    ['two in another', control(1, control(7, aaa) + control(8, both) + bbb)],
    ['the end of a section behind it', control(7, aaa + both) + paragraph('Bbb', END)],
    ['the end of a section in it', control(7, paragraph('OneTwo', END)) + bbb],
  ])('with %s', async (where, content) => {
    const outlineOf = (xml: string) => outline(xml.replaceAll('<w:rPr/>', '<w:id w:val="7"/>'))
    const controls = (text: string) => text.match(/\[\d/g)?.sort() ?? []
    const isEndDeleted = content.includes(`${END}</w:pPr><w:r><w:t>OneTwo`)
    const possible = isEndDeleted ? edits : [...edits, deletion]
    for (const [at, edit] of possible.entries()) {
      const before = outlineOf(await (await open(around(content))).saveOn())
      const once = await open(around(content))
      edit(once)
      const after = outlineOf(await once.saveOn())
      expect(controls(before), `${where}, edit ${at}`).toEqual(
        expect.arrayContaining(controls(after)),
      )
      expect(controls(after).length).toBeLessThanOrEqual(controls(before).length)
      const opened = await open(around(content))
      const { editor, saveOn } = opened
      edit(opened)
      expect(outlineOf(await saveOn()), `${where}, edit ${at}`).toBe(after)
      for (const [step, expected] of [
        [() => editor.commands.undo(), before],
        [() => editor.commands.redo(), after],
        [() => editor.commands.undo(), before],
      ] as const) {
        step()
        expect(outlineOf(await saveOn()), `${where}, edit ${at}`).toBe(expected)
      }
    }
  })
})

describe('a content control that may have only one paragraph', () => {
  const around = (kind: string, pPr = '') =>
    paragraph('First') + control(7, paragraph('OneTwo', pPr), kind) + paragraph('Next')

  test.each([
    ['a paragraph', ''],
    ['a heading', HEADING],
    ['an item of a list', ITEM],
  ])('gets a line break from Enter when it may have several lines, in %s', async (_kind, pPr) => {
    const { editor, enter, place, save } = await open(around('<w:text w:multiLine="1"/>', pPr))
    const before = await save()
    enter(place('OneTwo', 3))
    expect(outline(await save())).toBe('¶First [7 ¶One|Two ] ¶Next')
    editor.commands.undo()
    expect(await save()).toBe(before)
    enter(place('OneTwo', 1), place('OneTwo', 5))
    expect(outline(await save())).toBe('¶First [7 ¶O|o ] ¶Next')
  })

  test.each([
    '<w:text/>',
    '<w:text w:multiLine="0"/>',
    '<w:date/>',
    '<w:comboBox/>',
    '<w:dropDownList/>',
  ])('stays as it is when Enter is pressed: %s', async (kind) => {
    for (const pPr of ['', HEADING, ITEM]) {
      const { enter, place, save } = await open(around(kind, pPr))
      const before = await save()
      for (const offset of [0, 3, 6]) enter(place('OneTwo', offset))
      enter(place('OneTwo', 1), place('OneTwo', 5))
      expect(await save()).toBe(before)
    }
  })

  test('keeps its one paragraph when more are pasted or a selection goes beyond it', async () => {
    const pasted = await open(around('<w:text/>'))
    pasted.paste(pasted.place('OneTwo', 3), ['x', 'y'])
    expect(outline(await pasted.save())).toBe('¶First [7 ¶Onex ] ¶yTwo ¶Next')
    const selected = await open(around('<w:text/>'))
    selected.enter(selected.place('OneTwo', 3), selected.place('Next', 1))
    expect(outline(await selected.save())).toBe('¶First [7 ¶One ] ¶ext')
  })
})
