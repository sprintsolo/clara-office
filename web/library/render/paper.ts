import type {} from './empty-picture'
import type { Letters } from './sheets'

/** These run in the page that is printed, and each stands alone for that. */

export type CellsOfPage = { rows: number[]; columns: number[] }

export const readCellsOnPages = (): CellsOfPage[] =>
  [...document.querySelectorAll('body > .page')].map((page) => {
    const cells = [...page.querySelectorAll<HTMLElement>('[data-rc]')].map(({ dataset }) =>
      dataset.rc!.split(':').map(Number),
    )
    return {
      rows: [...new Set(cells.map(([row]) => row!))],
      columns: [...new Set(cells.map(([, column]) => column!))],
    }
  })

export type Mark = {
  page: number
  row: number
  column: number
  /** The first of the cells that are merged with it, which can be hidden or on another page. */
  host: { row: number; column: number }
  box: { left: number; top: number; width: number; height: number }
  kind: 'conditional' | 'sparkline'
  svg: string
  hidesText: boolean
  indentPx: number
}

export async function putMarks(marks: readonly Mark[]): Promise<void> {
  const texts = [...document.querySelectorAll('body > .page')].map(
    (page) =>
      new Map(
        [...page.querySelectorAll<HTMLElement>('[data-rc]')].map((text) => [text.dataset.rc, text]),
      ),
  )
  const cells = marks.flatMap(({ page, row, column, ...mark }) => {
    const text = texts[page]!.get(`${row}:${column}`)
    if (!text) return []
    const { offsetWidth: width, offsetHeight: height } = text.closest('td')!
    return [{ ...mark, text, width, height, textHeight: text.offsetHeight }]
  })
  const icons: (SVGImageElement & HTMLImageElement)[] = []
  for (const { text, box, svg, ...cell } of cells) {
    const layer = document.createElement('div')
    layer.style.cssText = `position: absolute; overflow: hidden; width: ${cell.width}px; height: ${cell.height}px`
    const whole = document.createElement('div')
    whole.style.cssText = `position: absolute; left: ${box.left}px; top: ${box.top}px; width: ${box.width}px; height: ${box.height}px`
    whole.innerHTML = svg
    ;(whole.firstElementChild as SVGElement).style.cssText =
      'display: block; width: 100%; height: 100%'
    layer.append(whole)
    icons.push(...whole.querySelectorAll<SVGImageElement & HTMLImageElement>('image'))
    if (cell.kind === 'sparkline') {
      layer.style.marginTop = `-${cell.textHeight}px`
      text.after(layer)
      continue
    }
    text.before(layer)
    text.style.position = 'relative'
    if (cell.hidesText) text.style.visibility = 'hidden'
    if (cell.indentPx) text.style.paddingLeft = `calc(2pt + ${cell.indentPx}px)`
  }
  await Promise.all(icons.map((icon) => icon.decode()))
  await document.fonts.ready
}

export function readLetters(): Letters[] {
  const all = new Map<string, Letters>()
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode as Text
    if (!data.trim() || !parentElement!.checkVisibility({ visibilityProperty: true })) continue
    const { fontFamily: family, fontWeight, fontStyle } = getComputedStyle(parentElement!)
    const style = { family, bold: Number(fontWeight) > 500, italic: fontStyle !== 'normal' }
    const key = JSON.stringify(style)
    const before = all.get(key)?.text ?? ''
    all.set(key, { ...style, text: [...new Set(before + data)].join('') })
  }
  return [...all.values()]
}

export type PicturesOnPaper = {
  visuals: { id: string; pictures: number; lacksPicture: boolean }[]
  seenInHeaders: number[]
}

export async function readPictures({
  visualsWithMetafile,
  hasMetafilesInHeadersByPage,
}: {
  visualsWithMetafile: readonly string[]
  hasMetafilesInHeadersByPage: readonly boolean[]
}): Promise<PicturesOnPaper> {
  const loaded = new Map<string, Promise<HTMLImageElement | undefined>>()
  const load = (address: string) =>
    new Promise<HTMLImageElement | undefined>((resolve) => {
      const picture = new Image()
      picture.onload = () => resolve(picture)
      picture.onerror = () => resolve(undefined)
      picture.src = address
    })
  const areSeenIn = (element: Element, isMetafile: boolean) =>
    Promise.all(
      [...element.querySelectorAll('img[src], image[href]')].map(async (drawn) => {
        const address = drawn.getAttribute('src') ?? drawn.getAttribute('href')!
        if (!loaded.has(address)) loaded.set(address, load(address))
        const picture = await loaded.get(address)!
        return picture !== undefined && !(isMetafile && window.claraIsEmpty(picture))
      }),
    )
  const visuals = [...document.querySelectorAll<HTMLElement>('[data-print-visual]')]
  const pages = [...document.querySelectorAll('body > .page')]
  return {
    visuals: await Promise.all(
      visuals.map(async (visual) => {
        const id = visual.dataset.printVisual!
        const pictures = await areSeenIn(visual, visualsWithMetafile.includes(id))
        const isWithout = visual.querySelector('.xlsx-visual-unavailable, .xlsx-visual-loading')
        return {
          id,
          pictures: pictures.length,
          lacksPicture: !!isWithout || pictures.includes(false),
        }
      }),
    ),
    seenInHeaders: await Promise.all(
      pages.map(async (page, index) => {
        const all = await Promise.all(
          [...page.querySelectorAll('.hf')].map((each) =>
            areSeenIn(each, hasMetafilesInHeadersByPage[index]!),
          ),
        )
        return all.flat().filter(Boolean).length
      }),
    ),
  }
}
