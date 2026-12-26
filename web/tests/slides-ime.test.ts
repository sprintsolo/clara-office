// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { placeCaretInsideText } from '../apps/slides-ime'

describe('placeCaretInsideText', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('moves a caret collapsed at the end of the editor into the last text node', () => {
    const editor = document.createElement('div')
    editor.className = 'slide-text-editor'
    editor.contentEditable = 'true'
    editor.innerHTML =
      '<div data-src-para="0"><span data-run-container="true"><span data-layout-fragment="true">사업 계획</span></span></div>'
    document.body.append(editor)

    const selection = window.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)

    placeCaretInsideText(editor)

    expect(selection.isCollapsed).toBe(true)
    expect(selection.anchorNode?.nodeType).toBe(Node.TEXT_NODE)
    expect(selection.anchorNode?.textContent).toBe('사업 계획')
    expect(selection.anchorOffset).toBe('사업 계획'.length)
  })

  it('places the caret on a text node inside an empty paragraph with a br', () => {
    const editor = document.createElement('div')
    editor.className = 'slide-text-editor'
    editor.contentEditable = 'true'
    editor.innerHTML = '<div data-src-para="0"><br></div>'
    document.body.append(editor)

    const selection = window.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)

    placeCaretInsideText(editor)

    expect(selection.isCollapsed).toBe(true)
    expect(selection.anchorNode?.nodeType).toBe(Node.TEXT_NODE)
    expect(selection.anchorNode?.textContent).toBe('')
    expect(selection.anchorNode?.parentElement).toBe(editor.firstElementChild)
    expect(selection.anchorOffset).toBe(0)
  })

  it('keeps an existing selection inside a text node unchanged', () => {
    const editor = document.createElement('div')
    editor.className = 'slide-text-editor'
    editor.contentEditable = 'true'
    editor.innerHTML = '<div data-src-para="0"><span>계획</span></div>'
    document.body.append(editor)

    const text = editor.querySelector('span')!.firstChild as Text
    const selection = window.getSelection()!
    const range = document.createRange()
    range.setStart(text, 1)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)

    placeCaretInsideText(editor)

    expect(selection.anchorNode).toBe(text)
    expect(selection.anchorOffset).toBe(1)
  })

  it('does not move the caret into an uneditable field', () => {
    const editor = document.createElement('div')
    editor.className = 'slide-text-editor'
    editor.contentEditable = 'true'
    editor.innerHTML =
      '<div data-src-para="0"><span data-field="slidenum" contenteditable="false">1</span></div>'
    document.body.append(editor)

    const selection = window.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)

    placeCaretInsideText(editor)

    expect(selection.isCollapsed).toBe(true)
    expect(selection.anchorNode).toBe(editor.firstElementChild)
    expect(selection.anchorOffset).toBe(1)
  })
})
