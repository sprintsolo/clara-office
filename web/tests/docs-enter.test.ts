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

/** Each paragraph as `¶` and its text, with `§` behind the text when a section ends there. */
function outline(xml: string): string {
  const body = xml.slice(xml.indexOf('<w:body>'))
  return [...body.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map(([part]) => {
      const text = [...part.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((each) => each[1])
      return `¶${text.join('')}${part.includes('<w:sectPr>') ? '§' : ''}`
    })
    .join(' ')
}

async function documentXml(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  return zip.file('word/document.xml')!.async('string')
}

/** What the editor's own Save writes, which goes on with the numbers of the blocks in the new file. */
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
    ['heading', HEADING],
    ['item of a list', ITEM],
  ])('Enter in a %s', async (_kind, pPr) => {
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

  test('Enter, a save, undo and redo, each with a save behind it', async () => {
    const { editor, enter, place, saveOn } = await open(inSection(END))
    enter(place('OneTwo', 3))
    const split = await saveOn()
    expect(outline(split)).toBe('¶First ¶One ¶Two§ ¶Next')
    editor.commands.undo()
    expect(outline(await saveOn())).toBe('¶First ¶OneTwo§ ¶Next')
    editor.commands.redo()
    expect(outline(await saveOn())).toBe('¶First ¶One ¶Two§ ¶Next')
    editor.commands.undo()
    editor.commands.redo()
    expect(outline(await saveOn())).toBe('¶First ¶One ¶Two§ ¶Next')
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
