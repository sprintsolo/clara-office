import { inChosenLanguage } from './language'
import { getWordSuggestions, isWordMisspelled, subscribeSpellDictionary } from './spell'

export interface SpellToken {
  start: number
  end: number
  word: string
}

const WORD = /\p{L}[\p{L}\p{M}'’]*/gu
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u

export function findSpellWords(text: string): SpellToken[] {
  const tokens: SpellToken[] = []
  for (const match of text.matchAll(WORD)) {
    const word = match[0].replace(/['’]+$/, '')
    if (!word) continue
    if (UNSPACED.test(word) && !/^\D?\p{sc=Hang}/u.test(text.charAt(match.index - 1) + word)) {
      continue
    }
    tokens.push({ start: match.index, end: match.index + word.length, word })
  }
  return tokens
}

export function wordAtOffset(text: string, offset: number): SpellToken | null {
  for (const token of findSpellWords(text)) {
    if (offset >= token.start && offset <= token.end) return token
  }
  return null
}

const HIGHLIGHT_NAME = 'clara-spelling'
const STYLE_ID = 'clara-dom-spell-style'
const BLOCK_TAGS = new Set(['DIV', 'P', 'LI'])

const labels = inChosenLanguage({
  en: { cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select All' },
  ko: { cut: '잘라내기', copy: '복사', paste: '붙여넣기', selectAll: '모두 선택' },
})

interface SegmentPiece {
  node: Text
  start: number
  end: number
}

interface Segment {
  text: string
  pieces: SegmentPiece[]
}

function isSkippedElement(el: Element, root: HTMLElement): boolean {
  let proofingDecided = false
  for (
    let current: Element | null = el;
    current && current !== root;
    current = current.parentElement
  ) {
    if (current.getAttribute('contenteditable') === 'false') return true
    if (current.hasAttribute('data-equation')) return true
    if (!proofingDecided) {
      if (current instanceof HTMLElement && current.dataset.noProof !== undefined) {
        if (current.dataset.noProof === '1') return true
        proofingDecided = true
      } else {
        const attr = current.getAttribute('spellcheck')
        if (attr === 'false') return true
        if (attr === 'true') proofingDecided = true
      }
    }
  }
  return false
}

function collectSegments(root: HTMLElement): Segment[] {
  const blocks: HTMLElement[] = []
  for (const child of Array.from(root.children)) {
    if (child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName)) blocks.push(child)
  }
  const containers = blocks.length > 0 ? blocks : [root]
  const segments: Segment[] = []
  for (const block of containers) {
    let text = ''
    let pieces: SegmentPiece[] = []
    const flush = () => {
      if (text) segments.push({ text, pieces })
      text = ''
      pieces = []
    }
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (!parent || isSkippedElement(parent, root)) {
        flush()
        continue
      }
      const value = (node as Text).data
      if (!value) continue
      const start = text.length
      text += value
      pieces.push({ node: node as Text, start, end: text.length })
    }
    flush()
  }
  return segments
}

function pointInSegment(segment: Segment, offset: number): { node: Text; offset: number } | null {
  for (const piece of segment.pieces) {
    if (offset >= piece.start && offset <= piece.end) {
      return { node: piece.node, offset: offset - piece.start }
    }
  }
  return null
}

function rangeForToken(segment: Segment, token: SpellToken): Range | null {
  const from = pointInSegment(segment, token.start)
  const to = pointInSegment(segment, token.end)
  if (!from || !to) return null
  const range = document.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  return range
}

function caretOffsetInSegment(segment: Segment, selection: Selection | null): number | null {
  if (!selection || !selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  for (const piece of segment.pieces) {
    if (piece.node === range.startContainer) return piece.start + range.startOffset
  }
  return null
}

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
@media screen {
  ::highlight(${HIGHLIGHT_NAME}) {
    text-decoration: underline wavy #d93025;
  }
}
.clara-spell-mirror {
  position: fixed;
  pointer-events: none;
  overflow: hidden;
  background: transparent;
  color: transparent;
  border-color: transparent;
  border-style: solid;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  z-index: 0;
  user-select: none;
}
.clara-spell-mirror-inner {
  will-change: transform;
}
.clara-spell-mark {
  color: transparent;
  text-decoration: underline wavy #d93025;
  text-decoration-skip-ink: none;
}
.clara-spell-menu {
  position: fixed;
  z-index: 10000;
  min-width: 160px;
  padding: 4px 0;
  border-radius: 6px;
  border: 1px solid rgba(0, 0, 0, 0.14);
  background: #fff;
  color: #1f1f1f;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.clara-spell-menu-item {
  display: block;
  width: 100%;
  padding: 5px 14px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.clara-spell-menu-item.is-suggestion {
  font-weight: 600;
}
.clara-spell-menu-item:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.06);
}
.clara-spell-menu-item:disabled {
  opacity: 0.45;
  cursor: default;
}
.clara-spell-menu-sep {
  height: 1px;
  margin: 4px 0;
  background: rgba(0, 0, 0, 0.1);
}
`
  document.head.append(style)
}

interface MirrorEntry {
  outer: HTMLDivElement
  inner: HTMLDivElement
  lastKey: string
  onScroll: () => void
  observer: ResizeObserver
}

function isStackingContext(el: HTMLElement, style: CSSStyleDeclaration): boolean {
  if (style.position === 'fixed' || style.position === 'sticky') return true
  if (style.zIndex !== 'auto') {
    if (style.position !== 'static') return true
    const parentDisplay = el.parentElement ? getComputedStyle(el.parentElement).display : ''
    if (
      parentDisplay === 'flex' ||
      parentDisplay === 'inline-flex' ||
      parentDisplay === 'grid' ||
      parentDisplay === 'inline-grid'
    ) {
      return true
    }
  }
  if (Number(style.opacity) < 1) return true
  if (style.transform !== 'none') return true
  if (style.filter !== 'none') return true
  if (style.backdropFilter && style.backdropFilter !== 'none') return true
  if (style.clipPath && style.clipPath !== 'none') return true
  if (style.perspective && style.perspective !== 'none') return true
  if (/\b(?:transform|opacity|filter)\b/.test(style.willChange)) return true
  if (style.containerType === 'size' || style.containerType === 'inline-size') return true
  if (style.isolation === 'isolate') return true
  if (style.mixBlendMode !== 'normal') return true
  if (
    style.contain === 'layout' ||
    style.contain === 'paint' ||
    style.contain === 'strict' ||
    style.contain === 'content'
  ) {
    return true
  }
  return false
}

function mirrorZIndex(el: HTMLElement): number {
  const chain: HTMLElement[] = []
  for (
    let cur: HTMLElement | null = el;
    cur && cur !== document.body && cur !== document.documentElement;
    cur = cur.parentElement
  ) {
    chain.push(cur)
  }
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = chain[i]!
    const style = getComputedStyle(node)
    if (!isStackingContext(node, style)) continue
    const z = Number.parseInt(style.zIndex, 10)
    return Number.isFinite(z) ? z : 0
  }
  return 0
}

function syncMirrorGeometry(ta: HTMLTextAreaElement, entry: MirrorEntry): boolean {
  const rect = ta.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  const style = getComputedStyle(ta)
  Object.assign(entry.outer.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    zIndex: String(mirrorZIndex(ta)),
    boxSizing: style.boxSizing,
    paddingTop: style.paddingTop,
    paddingRight: style.paddingRight,
    paddingBottom: style.paddingBottom,
    paddingLeft: style.paddingLeft,
    borderTopWidth: style.borderTopWidth,
    borderRightWidth: style.borderRightWidth,
    borderBottomWidth: style.borderBottomWidth,
    borderLeftWidth: style.borderLeftWidth,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    textAlign: style.textAlign,
    direction: style.direction,
    tabSize: style.tabSize,
    wordBreak: style.wordBreak,
  })
  entry.inner.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`
  return true
}

function mirrorKey(text: string, tokens: readonly SpellToken[]): string {
  return `${text}\0${tokens.map((t) => `${t.start}:${t.end}`).join(',')}`
}

function renderMirrorText(entry: MirrorEntry, text: string, tokens: readonly SpellToken[]): void {
  const key = mirrorKey(text, tokens)
  if (entry.lastKey === key) return
  entry.lastKey = key
  const fragment = document.createDocumentFragment()
  let cursor = 0
  for (const token of tokens) {
    if (token.start > cursor) {
      fragment.append(document.createTextNode(text.slice(cursor, token.start)))
    }
    const span = document.createElement('span')
    span.className = 'clara-spell-mark'
    span.textContent = text.slice(token.start, token.end)
    fragment.append(span)
    cursor = token.end
  }
  if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)))
  entry.inner.replaceChildren(fragment)
}

function replaceTextareaRange(
  ta: HTMLTextAreaElement,
  start: number,
  end: number,
  replacement: string,
): void {
  const next = ta.value.slice(0, start) + replacement + ta.value.slice(end)
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
  descriptor?.set?.call(ta, next)
  ta.focus()
  const caret = start + replacement.length
  ta.setSelectionRange(caret, caret)
  ta.dispatchEvent(new Event('input', { bubbles: true }))
}

function replaceEditableRange(root: HTMLElement, range: Range, replacement: string): void {
  root.focus()
  const selection = window.getSelection()
  if (selection) {
    selection.removeAllRanges()
    selection.addRange(range)
  }
  if (!document.execCommand('insertText', false, replacement)) {
    range.deleteContents()
    const node = document.createTextNode(replacement)
    range.insertNode(node)
    if (selection) {
      const after = document.createRange()
      after.setStartAfter(node)
      after.collapse(true)
      selection.removeAllRanges()
      selection.addRange(after)
    }
    root.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

export interface DomSpellingOptions {
  shouldCheck?: (element: HTMLElement) => boolean
  isEnabled?: () => boolean
}

export interface DomSpellingController {
  refresh(): void
}

export function installDomSpelling(options: DomSpellingOptions = {}): DomSpellingController {
  injectStyle()

  const managed = new Set<HTMLElement>()
  const ignored = new WeakSet<HTMLElement>()
  const mirrors = new Map<HTMLTextAreaElement, MirrorEntry>()
  const verdicts = new Map<string, boolean>()

  let composing = false
  let typingElement: HTMLElement | null = null
  let lastInputAt = 0
  let paintFrame = 0
  let typingTimer: ReturnType<typeof setTimeout> | null = null
  let openMenu: HTMLElement | null = null
  let menuCleanup: (() => void) | null = null

  const misspelled = (word: string): boolean => {
    let hit = verdicts.get(word)
    if (hit === undefined) {
      hit = isWordMisspelled(word)
      verdicts.set(word, hit)
    }
    return hit
  }

  const closeMenu = () => {
    menuCleanup?.()
    menuCleanup = null
    openMenu?.remove()
    openMenu = null
  }

  const removeMirror = (ta: HTMLTextAreaElement) => {
    const entry = mirrors.get(ta)
    if (!entry) return
    ta.removeEventListener('scroll', entry.onScroll)
    entry.observer.disconnect()
    entry.outer.remove()
    mirrors.delete(ta)
  }

  const ensureMirror = (ta: HTMLTextAreaElement): MirrorEntry => {
    let entry = mirrors.get(ta)
    if (entry) return entry
    const outer = document.createElement('div')
    outer.className = 'clara-spell-mirror'
    outer.setAttribute('aria-hidden', 'true')
    const inner = document.createElement('div')
    inner.className = 'clara-spell-mirror-inner'
    outer.append(inner)
    document.body.append(outer)
    const onScroll = () => {
      inner.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`
    }
    const observer = new ResizeObserver(() => schedulePaint())
    ta.addEventListener('scroll', onScroll, { passive: true })
    observer.observe(ta)
    entry = { outer, inner, lastKey: '', onScroll, observer }
    mirrors.set(ta, entry)
    return entry
  }

  const editableRoot = (target: EventTarget | null): HTMLElement | null => {
    const el =
      target instanceof HTMLElement ? target : target instanceof Node ? target.parentElement : null
    if (!el) return null
    if (el instanceof HTMLTextAreaElement) return el
    if (!el.isContentEditable) return null
    let root: HTMLElement = el
    while (root.parentElement?.isContentEditable) root = root.parentElement
    return root
  }

  const registerElement = (el: HTMLElement): boolean => {
    if (ignored.has(el) || !el.isConnected) return false
    if (el instanceof HTMLTextAreaElement && (el.readOnly || el.disabled)) return false
    if (!managed.has(el)) {
      if (el.getAttribute('spellcheck') === 'false') {
        ignored.add(el)
        return false
      }
      if (options.shouldCheck && !options.shouldCheck(el)) {
        ignored.add(el)
        return false
      }
      managed.add(el)
      el.spellcheck = false
    }
    return true
  }

  const scanVisibleSurfaces = () => {
    for (const el of document.querySelectorAll<HTMLElement>(
      'textarea, [contenteditable="true"], [contenteditable=""]',
    )) {
      if (el instanceof HTMLTextAreaElement || !el.parentElement?.isContentEditable) {
        registerElement(el)
      }
    }
  }

  const paint = () => {
    paintFrame = 0
    if (composing) return
    const enabled = options.isEnabled ? options.isEnabled() : true
    const ranges: Range[] = []
    const selection = window.getSelection()

    for (const el of [...managed]) {
      if (!el.isConnected) {
        managed.delete(el)
        if (el instanceof HTMLTextAreaElement) removeMirror(el)
        if (typingElement === el) typingElement = null
        continue
      }
      if (!enabled) {
        if (el instanceof HTMLTextAreaElement) removeMirror(el)
        continue
      }
      if (el instanceof HTMLTextAreaElement) {
        if (el.readOnly || el.disabled || !el.value) {
          removeMirror(el)
          continue
        }
        const skipCaret =
          el === typingElement && el.selectionStart === el.selectionEnd ? el.selectionStart : null
        const wrong = findSpellWords(el.value).filter((token) => {
          if (skipCaret !== null && skipCaret >= token.start && skipCaret <= token.end) return false
          return misspelled(token.word)
        })
        if (wrong.length === 0) {
          removeMirror(el)
          continue
        }
        const entry = ensureMirror(el)
        if (!syncMirrorGeometry(el, entry)) {
          removeMirror(el)
          continue
        }
        renderMirrorText(entry, el.value, wrong)
        continue
      }
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      for (const segment of collectSegments(el)) {
        const skipCaret = el === typingElement ? caretOffsetInSegment(segment, selection) : null
        for (const token of findSpellWords(segment.text)) {
          if (skipCaret !== null && skipCaret >= token.start && skipCaret <= token.end) continue
          if (!misspelled(token.word)) continue
          const range = rangeForToken(segment, token)
          if (range) ranges.push(range)
        }
      }
    }

    const highlights = (CSS as unknown as { highlights?: Map<string, Highlight> }).highlights
    if (highlights) {
      if (ranges.length > 0 && typeof Highlight !== 'undefined') {
        highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges))
      } else {
        highlights.delete(HIGHLIGHT_NAME)
      }
    }
  }

  const schedulePaint = () => {
    if (typingTimer !== null) {
      clearTimeout(typingTimer)
      typingTimer = null
    }
    if (!paintFrame) paintFrame = requestAnimationFrame(paint)
  }

  const scheduleAfterTyping = () => {
    if (typingTimer !== null) clearTimeout(typingTimer)
    typingTimer = setTimeout(() => {
      typingTimer = null
      schedulePaint()
    }, 120)
  }

  const refresh = () => {
    verdicts.clear()
    scanVisibleSurfaces()
    schedulePaint()
  }

  const textareaOffsetAtPoint = (ta: HTMLTextAreaElement, x: number, y: number): number => {
    const hadMirror = mirrors.has(ta)
    const entry = ensureMirror(ta)
    if (!syncMirrorGeometry(ta, entry)) {
      if (!hadMirror) removeMirror(ta)
      return ta.selectionStart
    }
    if (!entry.inner.textContent || entry.inner.textContent !== ta.value) {
      renderMirrorText(entry, ta.value, [])
    }
    let offset = ta.selectionStart
    entry.outer.style.pointerEvents = 'auto'
    try {
      const hit = document.caretRangeFromPoint(x, y)
      if (hit && entry.inner.contains(hit.startContainer)) {
        const walker = document.createTreeWalker(entry.inner, NodeFilter.SHOW_TEXT)
        let seen = 0
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node === hit.startContainer) {
            offset = seen + hit.startOffset
            break
          }
          seen += (node as Text).data.length
        }
      }
    } finally {
      entry.outer.style.pointerEvents = 'none'
      if (!hadMirror) removeMirror(ta)
    }
    return offset
  }

  const editableTokenAtPoint = (
    root: HTMLElement,
    x: number,
    y: number,
  ): { token: SpellToken; range: Range } | null => {
    const hit = document.caretRangeFromPoint(x, y)
    if (!hit || !root.contains(hit.startContainer)) return null
    for (const segment of collectSegments(root)) {
      for (const piece of segment.pieces) {
        if (piece.node !== hit.startContainer) continue
        const token = wordAtOffset(segment.text, piece.start + hit.startOffset)
        if (!token) return null
        const range = rangeForToken(segment, token)
        return range ? { token, range } : null
      }
    }
    return null
  }

  const showSuggestionMenu = (
    x: number,
    y: number,
    suggestions: readonly string[],
    onReplace: (suggestion: string) => void,
    target: HTMLElement,
  ) => {
    closeMenu()
    const menu = document.createElement('div')
    menu.className = 'clara-spell-menu'
    menu.setAttribute('role', 'menu')
    menu.addEventListener('mousedown', (event) => event.preventDefault())

    const addButton = (
      label: string,
      onClick: () => void,
      opts: { suggestion?: boolean; disabled?: boolean } = {},
    ) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `clara-spell-menu-item${opts.suggestion ? ' is-suggestion' : ''}`
      button.setAttribute('role', 'menuitem')
      button.textContent = label
      if (opts.suggestion) button.dataset.spellSuggestion = label
      if (opts.disabled) button.disabled = true
      button.addEventListener('click', () => {
        closeMenu()
        onClick()
      })
      menu.append(button)
    }

    const addSep = () => {
      const sep = document.createElement('div')
      sep.className = 'clara-spell-menu-sep'
      menu.append(sep)
    }

    for (const suggestion of suggestions) {
      addButton(suggestion, () => onReplace(suggestion), { suggestion: true })
    }
    addSep()
    const hasSelection =
      target instanceof HTMLTextAreaElement
        ? target.selectionStart !== target.selectionEnd
        : !(window.getSelection()?.isCollapsed ?? true)
    addButton(
      labels.cut,
      () => {
        target.focus()
        document.execCommand('cut')
      },
      { disabled: !hasSelection },
    )
    addButton(
      labels.copy,
      () => {
        target.focus()
        document.execCommand('copy')
      },
      { disabled: !hasSelection },
    )
    addButton(labels.paste, () => {
      target.focus()
      void navigator.clipboard
        ?.readText()
        .then((text) => {
          if (text) document.execCommand('insertText', false, text)
        })
        .catch(() => {})
    })
    addSep()
    addButton(labels.selectAll, () => {
      target.focus()
      if (target instanceof HTMLTextAreaElement) target.select()
      else document.execCommand('selectAll')
    })

    menu.style.left = `${x}px`
    menu.style.top = `${y}px`
    document.body.append(menu)
    const rect = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - rect.width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - rect.height - 4))}px`
    openMenu = menu

    const onDown = (event: MouseEvent) => {
      if (!menu.contains(event.target as Node)) closeMenu()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', closeMenu)
    menuCleanup = () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', closeMenu)
    }
  }

  document.addEventListener(
    'focusin',
    (event) => {
      const root = editableRoot(event.target)
      if (!root || !registerElement(root)) return
      typingElement = null
      schedulePaint()
    },
    true,
  )

  document.addEventListener(
    'focusout',
    (event) => {
      const root = editableRoot(event.target)
      if (!root || !managed.has(root)) return
      if (typingElement === root) typingElement = null
      schedulePaint()
    },
    true,
  )

  document.addEventListener(
    'compositionstart',
    (event) => {
      const root = editableRoot(event.target)
      if (root && managed.has(root)) composing = true
    },
    true,
  )

  document.addEventListener(
    'compositionend',
    (event) => {
      if (!composing) return
      composing = false
      const root = editableRoot(event.target)
      if (root && managed.has(root)) {
        typingElement = root
        lastInputAt = performance.now()
        schedulePaint()
      }
    },
    true,
  )

  document.addEventListener(
    'input',
    (event) => {
      if (composing) return
      const root = editableRoot(event.target)
      if (!root || !registerElement(root)) return
      typingElement = root
      lastInputAt = performance.now()
      scheduleAfterTyping()
    },
    true,
  )

  document.addEventListener('selectionchange', () => {
    if (composing) return
    const active = editableRoot(document.activeElement)
    if (!active || !managed.has(active)) return
    if (typingElement === active) {
      if (performance.now() - lastInputAt < 50) return
      typingElement = null
      schedulePaint()
    } else if (!(active instanceof HTMLTextAreaElement)) {
      schedulePaint()
    }
  })

  document.addEventListener('click', () => {
    if (composing) return
    if (managed.size > 0 || document.querySelector('textarea')) {
      scanVisibleSurfaces()
      schedulePaint()
    }
  })

  document.addEventListener('contextmenu', (event) => {
    if (event.defaultPrevented) return
    if (options.isEnabled && !options.isEnabled()) return
    const root = editableRoot(event.target)
    if (!root || !registerElement(root)) return
    if (root instanceof HTMLTextAreaElement) {
      const offset = textareaOffsetAtPoint(root, event.clientX, event.clientY)
      const token = wordAtOffset(root.value, offset)
      if (!token || !misspelled(token.word)) return
      const suggestions = getWordSuggestions(token.word)
      if (suggestions.length === 0) return
      event.preventDefault()
      showSuggestionMenu(
        event.clientX,
        event.clientY,
        suggestions,
        (suggestion) => {
          replaceTextareaRange(root, token.start, token.end, suggestion)
          typingElement = null
          schedulePaint()
        },
        root,
      )
      return
    }
    const found = editableTokenAtPoint(root, event.clientX, event.clientY)
    if (!found || !misspelled(found.token.word)) return
    const suggestions = getWordSuggestions(found.token.word)
    if (suggestions.length === 0) return
    event.preventDefault()
    showSuggestionMenu(
      event.clientX,
      event.clientY,
      suggestions,
      (suggestion) => {
        replaceEditableRange(root, found.range, suggestion)
        typingElement = null
        schedulePaint()
      },
      root,
    )
  })

  window.addEventListener('resize', () => {
    if (mirrors.size > 0) schedulePaint()
  })
  window.addEventListener(
    'scroll',
    () => {
      if (mirrors.size > 0) schedulePaint()
    },
    true,
  )

  subscribeSpellDictionary(refresh)

  return { refresh }
}
