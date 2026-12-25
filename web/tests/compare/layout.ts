import type { Page } from '@playwright/test'

/** GenOffice's own tests allow this much. */
export const TOLERANCE = 0.5
const UNCHANGED_FOR = 2000
/** GenOffice lays a document out this seldom while the rest of it still arrives. */
const LONGEST_BETWEEN_PASSES = 15_000
const DEADLINE = 90_000

/** In CSS pixels at 100%, from the corner of the page the line is on. */
export interface Line {
  text: string
  page: number
  /** The paragraph it belongs to, counted from the start, headers and text boxes included. */
  paragraph: number
  part: 'body' | 'header or footer' | 'text box'
  left: number
  top: number
  right: number
  bottom: number
}

export interface Sheet {
  left: number
  top: number
  width: number
  height: number
}

export interface Layout {
  /** Where the flow of the text is cut, in pixels from its start, gaps between pages left out. */
  pages: { start: number; end: number }[]
  /**
   * What there is to picture: each paper with what sticks out beside it. Pages are one sheet where
   * a table row or a floating table runs over the turn, because the canvas has no gap there.
   */
  sheets: Sheet[]
  lines: Line[]
}

interface PageCut {
  start: number
  end: number
  gapOffsetPx: number
  gap?: {
    kind: string
    floatGap?: boolean
    heightPx: number
    marginTopPx: number
    marginBottomPx: number
    flowTopPx?: number
    pageBox?: { left: number; width: number }
  }
}

/** What GenOffice publishes on its window for its own tests. */
export interface EditorWindow {
  __pageDebug?: {
    pageCuts: PageCut[]
    pageCutSig: string
    /** `uniform` when one set of columns runs through the document. `pagesSettled` is then never true. */
    colMode: string
    blocks: { top: number; height: number }[]
  }
  __genofficeControl?(request: { cmd: 'view'; view: { zoom: number } }): void
  __aidocs?: { pagesSettled(): boolean; edited(): boolean; editor: Editor }
}
interface Editor {
  state: {
    doc: {
      descendants(visit: (node: EditorNode, at: number) => boolean | void): void
    }
  }
  chain(): { focus(at: number): { run(): boolean } }
}
interface EditorNode {
  isTextblock: boolean
  content: { size: number }
  textContent: string
}

export type Outcome = { opened: true } | { opened: false; shows: string }

/** Waits until the pages have not moved for two seconds, or until a dialog asks something first. */
export async function settle(page: Page): Promise<Outcome> {
  const deadline = Date.now() + DEADLINE
  let last = ''
  let since = Date.now()
  while (Date.now() < deadline) {
    const now = await page.evaluate(() => {
      const { __pageDebug: debug, __aidocs: app } = window as EditorWindow
      const dialog = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')
      if (dialog) return `asks ${dialog.innerText}`
      const opened = document.querySelector('.editor-scroll:not(.start-screen-host)')
      const inColumns = debug?.colMode === 'uniform'
      const settled = inColumns || app?.pagesSettled()
      if (!opened || !debug || !settled || document.fonts.status !== 'loaded') return ''
      const blocks = debug.blocks.map(({ top, height }) => `${top.toFixed(2)} ${height.toFixed(2)}`)
      return `${inColumns ? 'in columns' : 'laid out'} ${debug.pageCutSig} ${blocks}`
    })
    if (now !== last) {
      last = now
      since = Date.now()
    } else if (
      now &&
      Date.now() - since > (now.startsWith('in columns') ? LONGEST_BETWEEN_PASSES : UNCHANGED_FOR)
    )
      return now.startsWith('asks ')
        ? { opened: false, shows: now.slice('asks '.length).replace(/\s+/g, ' ') }
        : { opened: true }
    await page.waitForTimeout(100)
  }
  throw new Error(last ? 'the pages kept moving' : 'the document did not open')
}

/** GenOffice fits some documents to the window when it opens them. */
export async function showAt100Percent(page: Page): Promise<void> {
  const shown = () =>
    page.evaluate(() => getComputedStyle(document.querySelector('.doc-zoom')!).zoom)
  if ((await shown()) === '1') return
  await page.evaluate(() =>
    (window as EditorWindow).__genofficeControl!({ cmd: 'view', view: { zoom: 100 } }),
  )
  await settle(page)
  if ((await shown()) !== '1')
    throw new Error(`the page is shown at ${await shown()} times its size`)
}

export const readLayout = (page: Page): Promise<Layout> =>
  page.evaluate(() => {
    const cuts = (window as EditorWindow).__pageDebug!.pageCuts
    const editor = document.querySelector<HTMLElement>('.ProseMirror.doc-page')!
    const wrap = editor.closest<HTMLElement>('.page-wrap')!
    const paper = editor.getBoundingClientRect()
    const canvas = wrap.getBoundingClientRect()
    const marginTop = parseFloat(getComputedStyle(editor).paddingTop)

    const sheets: Sheet[] = []
    let open = { left: 0, width: paper.width, top: 0 }
    let joined = false
    cuts.forEach(({ gap, start, gapOffsetPx }, index) => {
      if (!gap || index === 0) return
      joined = gap.kind === 'cut' || !!gap.floatGap
      if (joined) return
      const gapTop =
        marginTop +
        (gap.flowTopPx === undefined
          ? start + gapOffsetPx - gap.heightPx
          : gap.flowTopPx + cuts[index - 1]!.gapOffsetPx)
      sheets.push({ ...open, height: gapTop + gap.marginBottomPx - open.top })
      const { left, width } = gap.pageBox ?? open
      open = { left, width, top: gapTop + gap.heightPx - gap.marginTopPx }
    })
    const height = parseFloat(getComputedStyle(wrap).getPropertyValue('--page-h'))
    const rest = canvas.bottom - paper.top - open.top
    sheets.push({ ...open, height: joined ? rest : Math.min(height || rest, rest) })

    const paragraphs = new Map<Element, number>()
    const lines: Line[] = []
    const add = (text: string, rect: DOMRect, block: Element) => {
      const left = rect.left - paper.left
      const top = rect.top - paper.top
      const right = left + rect.width
      const bottom = top + rect.height
      const previous = lines.at(-1)
      const paragraph = paragraphs.get(block) ?? paragraphs.set(block, paragraphs.size).size - 1
      const shared = previous && Math.min(bottom, previous.bottom) - Math.max(top, previous.top)
      if (
        previous?.paragraph === paragraph &&
        shared! > Math.min(bottom - top, previous.bottom - previous.top) / 2
      ) {
        previous.text += afterSpace ? ` ${text}` : text
        afterSpace = false
        previous.left = Math.min(previous.left, left)
        previous.top = Math.min(previous.top, top)
        previous.right = Math.max(previous.right, right)
        previous.bottom = Math.max(previous.bottom, bottom)
        return
      }
      const part = block.closest('.page-gap-hf, .page-hf-header, .page-hf-footer')
        ? 'header or footer'
        : block.closest('.doc-textbox')
          ? 'text box'
          : 'body'
      afterSpace = false
      lines.push({ text, page: 0, paragraph, part, left, top, right, bottom })
    }
    const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let afterSpace = false
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue!
      if (!text.trim()) {
        afterSpace = true
        continue
      }
      const block = node.parentElement!.closest('p, h1, h2, h3, h4, h5, h6, li, td, div')!
      const onOneLine = (from: number, to: number) => {
        range.setStart(node, from)
        range.setEnd(node, to)
        const rects = [...range.getClientRects()].filter(({ width }) => width > 0)
        return rects.length === 1 ? rects[0] : undefined
      }
      for (let from = 0; from < text.length;) {
        let fits = from + 1
        let rect = onOneLine(from, text.length)
        if (rect) fits = text.length
        else rect = onOneLine(from, fits)
        for (let tooFar = text.length; rect && tooFar - fits > 1;) {
          const to = (fits + tooFar) >> 1
          const wider = onOneLine(from, to)
          if (wider) [fits, rect] = [to, wider]
          else tooFar = to
        }
        if (rect) add(text.slice(from, fits), rect, block)
        from = fits
      }
    }
    for (const line of lines) {
      const middle = (line.top + line.bottom) / 2
      line.page = Math.max(
        0,
        sheets.findLastIndex(({ top }) => middle >= top),
      )
      const { left, top } = sheets[line.page]!
      line.left -= left
      line.right -= left
      line.top -= top
      line.bottom -= top
    }
    sheets.forEach((sheet, page) => {
      const beside = lines.filter((line) => line.page === page)
      const left = Math.min(0, ...beside.map((line) => line.left))
      sheet.width = Math.max(sheet.width, ...beside.map((line) => line.right)) - left
      sheet.left += left
    })
    return {
      pages: cuts.map(({ start, end }) => ({ start, end })),
      sheets: sheets.map((sheet) => ({ ...sheet })),
      lines,
    }
  })

/** Puts the caret at the end of the first paragraph with text, or of the first one there is. */
export const goToFirstParagraph = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const { editor } = (window as EditorWindow).__aidocs!
    let empty: number | undefined
    let written: number | undefined
    editor.state.doc.descendants((node, at) => {
      if (written !== undefined) return false
      if (!node.isTextblock) return true
      const end = at + 1 + node.content.size
      if (node.textContent.trim()) written = end
      else empty ??= end
      return false
    })
    const at = written ?? empty
    return at !== undefined && editor.chain().focus(at).run()
  })
