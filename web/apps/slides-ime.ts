const EDITOR_SELECTOR = '.slide-text-editor'
const CANVAS_SELECTOR = '.konvajs-content'
const HANDOFF_WAIT_MS = 300

const isUneditable = (node: Node): boolean =>
  node instanceof Element
    ? node.matches('[contenteditable="false"]')
    : !!node.parentElement?.closest('[contenteditable="false"]')

function boundaryTextNode(root: Node, edge: 'first' | 'last'): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let found: Text | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (isUneditable(node)) continue
    if (edge === 'first') return node as Text
    found = node as Text
  }
  return found
}

function moveCollapsedRangeIntoText(editor: HTMLElement, range: Range): void {
  if (!range.collapsed || range.startContainer !== editor) return
  if (range.startOffset === 0 && editor.childNodes.length > 0) {
    const first = boundaryTextNode(editor, 'first')
    if (first) {
      range.setStart(first, 0)
    } else {
      const container = editor.firstElementChild ?? editor
      const text = document.createTextNode('')
      container.insertBefore(text, container.firstChild)
      range.setStart(text, 0)
    }
  } else {
    const lastParagraph = editor.lastElementChild
    const lastEndsWithUnit =
      lastParagraph?.lastElementChild?.matches('[contenteditable="false"]') ?? false
    if (lastParagraph && !lastEndsWithUnit) {
      const last = boundaryTextNode(lastParagraph, 'last')
      if (last) {
        range.setStart(last, last.data.length)
      } else {
        const text = document.createTextNode('')
        lastParagraph.insertBefore(text, lastParagraph.firstChild)
        range.setStart(text, 0)
      }
    } else if (lastParagraph) {
      range.setStart(lastParagraph, lastParagraph.childNodes.length)
    } else {
      const text = document.createTextNode('')
      editor.append(text)
      range.setStart(text, 0)
    }
  }
  range.collapse(true)
}

/**
 * GenOffice collapses the initial caret onto `.slide-text-editor` itself when no click point hits
 * a text node (titles, new text boxes, table cells). Chromium drops the first composed jamo outside
 * the composition range in that state; moving the caret into a text node prevents it.
 */
export function placeCaretInsideText(editor: HTMLElement): void {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount || !selection.isCollapsed) return
  if (selection.anchorNode !== editor) return
  const range = selection.getRangeAt(0).cloneRange()
  moveCollapsedRangeIntoText(editor, range)
  selection.removeAllRanges()
  selection.addRange(range)
}

function prepareMirrorTextNode(editor: HTMLElement): Text {
  const firstParagraph = editor.querySelector<HTMLElement>('[data-src-para]')
  const firstRun = firstParagraph?.querySelector<HTMLElement>('[data-run-container="true"]')
  const text = document.createTextNode('')
  if (firstParagraph && firstRun) {
    firstRun.replaceChildren(text)
    firstParagraph.replaceChildren(firstRun)
    editor.replaceChildren(firstParagraph)
  } else if (firstParagraph) {
    firstParagraph.replaceChildren(text)
    editor.replaceChildren(firstParagraph)
  } else {
    editor.replaceChildren(text)
  }
  return text
}

/**
 * Keeps IME composition whole in PowerPoint:
 * 1. Moves collapsed carets off `.slide-text-editor` onto an inner text node.
 * 2. Parks canvas focus on a hidden contenteditable proxy (transparent to `document.activeElement`)
 *    so OS IMEs start composing on the first keystroke over a selected shape or table cell, then
 *    hands the composed text and focus to `.slide-text-editor` once composition settles.
 */
export function enableSlidesImeInput(): void {
  const activeElementDescriptor = Object.getOwnPropertyDescriptor(
    Document.prototype,
    'activeElement',
  )
  const realActiveElement = (): Element | null =>
    activeElementDescriptor?.get?.call(document) ?? document.activeElement

  const nativeFocus = HTMLElement.prototype.focus
  const nativeRemoveAllRanges = Selection.prototype.removeAllRanges
  const nativeAddRange = Selection.prototype.addRange

  const catcher = document.createElement('div')
  catcher.contentEditable = 'true'
  catcher.tabIndex = -1
  catcher.setAttribute('aria-hidden', 'true')
  catcher.dataset.claraImeCatcher = 'true'
  catcher.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;white-space:pre;'

  if (activeElementDescriptor?.configurable) {
    Object.defineProperty(Document.prototype, 'activeElement', {
      configurable: true,
      enumerable: activeElementDescriptor.enumerable,
      get() {
        const real = activeElementDescriptor.get?.call(this) ?? null
        return real === catcher ? document.body : real
      },
    })
  }

  let editorComposing = false
  let catcherComposing = false
  let awaitingEditor = false
  let awaitingTimer: ReturnType<typeof setTimeout> | null = null
  let pendingHandoffText: string | null = null
  let handoffEditor: HTMLElement | null = null
  let mirrorText: Text | null = null
  let suppressEditorSelection = false

  const clearAwaiting = () => {
    awaitingEditor = false
    pendingHandoffText = null
    if (awaitingTimer !== null) {
      clearTimeout(awaitingTimer)
      awaitingTimer = null
    }
  }

  const attachCatcher = () => {
    if (!catcher.isConnected && document.body) document.body.append(catcher)
  }

  const syncTextToEditor = (text: string) => {
    if (!handoffEditor || !handoffEditor.isConnected) return
    if (!mirrorText || !handoffEditor.contains(mirrorText)) {
      mirrorText = prepareMirrorTextNode(handoffEditor)
    }
    mirrorText.data = text
    handoffEditor.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }

  const finishHandoff = (overrideText?: string) => {
    const editor = handoffEditor
    const node = mirrorText
    handoffEditor = null
    mirrorText = null
    catcherComposing = false
    clearAwaiting()
    if (!editor || !editor.isConnected) {
      catcher.textContent = ''
      return
    }
    const finalText = overrideText ?? catcher.textContent ?? ''
    if (node && editor.contains(node)) {
      node.data = finalText
    } else {
      const prepared = prepareMirrorTextNode(editor)
      prepared.data = finalText
    }
    catcher.textContent = ''
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
    nativeFocus.call(editor)
    const targetNode = node && editor.contains(node) ? node : boundaryTextNode(editor, 'last')
    const selection = window.getSelection()
    if (targetNode && selection) {
      const range = document.createRange()
      range.setStart(targetNode, targetNode.data.length)
      range.collapse(true)
      nativeRemoveAllRanges.call(selection)
      nativeAddRange.call(selection, range)
    }
  }

  const parkOnCatcher = (clientX?: number, clientY?: number) => {
    if (catcherComposing || awaitingEditor || handoffEditor) return
    if (document.querySelector(EDITOR_SELECTOR) || document.querySelector('dialog:modal')) return
    if (realActiveElement() !== document.body) return
    attachCatcher()
    if (clientX != null && clientY != null) {
      catcher.style.left = `${Math.max(0, Math.min(clientX, window.innerWidth - 2))}px`
      catcher.style.top = `${Math.max(0, Math.min(clientY, window.innerHeight - 2))}px`
    }
    catcher.textContent = ''
    nativeFocus.call(catcher, { preventScroll: true })
  }

  const beginHandoff = (editor: HTMLElement) => {
    handoffEditor = editor
    mirrorText = null
    suppressEditorSelection = true
    queueMicrotask(() => {
      suppressEditorSelection = false
      if (!catcherComposing && handoffEditor === editor) {
        finishHandoff(pendingHandoffText ?? undefined)
      }
    })
    syncTextToEditor(pendingHandoffText ?? catcher.textContent ?? '')
  }

  HTMLElement.prototype.focus = function focusWithImeHandoff(options?: FocusOptions) {
    if ((catcherComposing || awaitingEditor) && this.matches(EDITOR_SELECTOR)) {
      beginHandoff(this)
      return
    }
    return nativeFocus.call(this, options)
  }

  Selection.prototype.removeAllRanges = function removeAllRangesGuarded() {
    if (suppressEditorSelection) return
    return nativeRemoveAllRanges.call(this)
  }

  Selection.prototype.addRange = function addRangeGuarded(range: Range) {
    if (suppressEditorSelection) return
    if (
      !editorComposing &&
      range.collapsed &&
      range.startContainer instanceof HTMLElement &&
      range.startContainer.matches(EDITOR_SELECTOR)
    ) {
      moveCollapsedRangeIntoText(range.startContainer, range)
    }
    return nativeAddRange.call(this, range)
  }

  catcher.addEventListener('beforeinput', (event) => {
    if (!catcherComposing && !event.isComposing) event.preventDefault()
  })

  catcher.addEventListener('compositionstart', () => {
    if (handoffEditor) {
      catcherComposing = true
      return
    }
    clearAwaiting()
    catcher.textContent = ''
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    window.dispatchEvent(enter)
    if (!enter.defaultPrevented) return
    catcherComposing = true
    awaitingEditor = true
    awaitingTimer = setTimeout(() => {
      if (!handoffEditor) {
        clearAwaiting()
        if (!catcherComposing) catcher.textContent = ''
      }
    }, HANDOFF_WAIT_MS)
  })

  catcher.addEventListener('compositionupdate', () => {
    syncTextToEditor(catcher.textContent ?? '')
  })

  catcher.addEventListener('input', () => {
    if (catcherComposing || handoffEditor) syncTextToEditor(catcher.textContent ?? '')
    else catcher.textContent = ''
  })

  catcher.addEventListener('compositionend', () => {
    catcherComposing = false
    const text = catcher.textContent ?? ''
    if (handoffEditor) {
      syncTextToEditor(text)
      queueMicrotask(() => {
        if (!catcherComposing && handoffEditor) finishHandoff()
      })
    } else if (awaitingEditor) {
      pendingHandoffText = text
    } else {
      catcher.textContent = ''
    }
  })

  catcher.addEventListener('keydown', (event) => {
    if (!handoffEditor) return
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      const editor = handoffEditor
      finishHandoff()
      editor.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: event.key,
          code: event.code,
          shiftKey: event.shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      )
    }
  })

  window.addEventListener(
    'pointerup',
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target?.closest(CANVAS_SELECTOR)) return
      const { clientX, clientY } = event
      queueMicrotask(() => parkOnCatcher(clientX, clientY))
    },
    true,
  )

  window.addEventListener(
    'mousedown',
    (event) => {
      if (!handoffEditor && !awaitingEditor) return
      const target = event.target instanceof Element ? event.target : null
      if (handoffEditor && target && handoffEditor.parentElement?.contains(target)) return
      if (handoffEditor) syncTextToEditor(catcher.textContent ?? '')
      catcherComposing = false
      clearAwaiting()
      handoffEditor = null
      mirrorText = null
      catcher.textContent = ''
    },
    true,
  )

  window.addEventListener(
    'keydown',
    (event) => {
      if ((event.metaKey || event.ctrlKey) && event.code === 'KeyS' && handoffEditor) {
        finishHandoff()
      }
    },
    true,
  )

  window.addEventListener(
    'focusin',
    (event) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.matches(EDITOR_SELECTOR)) return
      queueMicrotask(() => {
        if (!editorComposing && realActiveElement() === target) placeCaretInsideText(target)
      })
    },
    true,
  )

  window.addEventListener(
    'focusout',
    (event) => {
      const target = event.target
      if (target instanceof HTMLElement && target.matches(EDITOR_SELECTOR)) {
        editorComposing = false
        setTimeout(() => parkOnCatcher(), 0)
      }
    },
    true,
  )

  window.addEventListener(
    'compositionstart',
    (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(EDITOR_SELECTOR)) {
        editorComposing = true
      }
    },
    true,
  )

  window.addEventListener(
    'compositionend',
    (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(EDITOR_SELECTOR)) {
        editorComposing = false
      }
    },
    true,
  )

  document.addEventListener('selectionchange', () => {
    if (editorComposing || catcherComposing) return
    const active = realActiveElement()
    if (active instanceof HTMLElement && active.matches(EDITOR_SELECTOR)) {
      placeCaretInsideText(active)
    }
  })
}
