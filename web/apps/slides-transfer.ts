import { buildTableGridXml } from '@genoffice/pptx-engine'
import { randomUUID } from 'crypto'
import { ELEMENT_CLIPBOARD_FORMAT } from '../../apps/slides/src/main/element-clipboard'
import { sessions } from '../../apps/slides/src/main/session-state'
import type { CopyElementsOp, CopySlidesOp } from '../../apps/slides/src/shared/ipc'
import { ipcMain, nativeImage, wrapHandler, type Handler } from '../runtime/electron-main'
import { clipboard } from '../runtime/image'
import type { Grid } from './clipboard-table'
import { pack, reading, unpack, type Copied } from './slides-copies'

export interface CopyMark {
  id: string
  packed: string | null
}
export interface Arrival {
  text: string
  png: Uint8Array | null
  copy: CopyMark | null
  table: Grid | null
}
export interface CopyAnswer {
  answer: unknown
  copy: CopyMark | null
}

const SLIDE_CLIPBOARD_FORMAT = 'io.genoffice.slides.slide'
const EMU_PER_PX = 9525
const WIDEST_PART_OF_SLIDE = 0.9
const RULE = { color: '#BFBFBF', widthEmu: EMU_PER_PX }

const held: Record<Copied['kind'], string | null> = { elements: null, slides: null }
let onClipboard: string | null = null

const kindOf = (id: string) => id.slice(0, id.indexOf(':')) as Copied['kind']
const tokenOf = (id: string) => id.slice(id.indexOf(':') + 1)
const hold = (kind: Copied['kind'], token: string): string =>
  (onClipboard = held[kind] = `${kind}:${token}`)

function putOnClipboard(id: string, png: Uint8Array | null): void {
  onClipboard = id
  const token = tokenOf(id)
  if (kindOf(id) === 'slides') clipboard.writeBuffer(SLIDE_CLIPBOARD_FORMAT, Buffer.from('1'))
  else if (!png) clipboard.writeBuffer(ELEMENT_CLIPBOARD_FORMAT, Buffer.from(token))
  else
    clipboard.write({
      image: nativeImage.createFromBuffer(png),
      html: `<img data-genoffice-slides-elements="${encodeURIComponent(token)}">`,
    })
}

const isHeld = (id: string) => held[kindOf(id)] === id

function tableItem(webContentsId: number, table: Grid): Copied | null {
  const deck = sessions.get(webContentsId)?.opened.deck
  if (!deck?.slides[0]) return null
  const sum = (sizes: number[]) => sizes.reduce((all, each) => all + each, 0)
  const scale = Math.min(
    EMU_PER_PX,
    (deck.size.cx * WIDEST_PART_OF_SLIDE) / Math.max(1, sum(table.widthsPx)),
  )
  const colWidthsEmu = table.widthsPx.map((width) => width * scale)
  const rowHeightsEmu = table.heightsPx.map((height) => height * EMU_PER_PX)
  const [cx, cy] = [sum(colWidthsEmu), sum(rowHeightsEmu)]
  const xml = buildTableGridXml(deck.slides[0], {
    offset: { x: (deck.size.cx - cx) / 2, y: Math.max(0, (deck.size.cy - cy) / 2), cx, cy },
    colWidthsEmu,
    rowHeightsEmu,
    cells: table.rows,
    border: RULE,
  })
  return { kind: 'elements', items: [{ xml, rels: [] }] }
}

export function shareCopiesWithOtherTabs(): void {
  let copyElements!: Handler
  let copySlides!: Handler

  const taking = (
    run: () => unknown,
    copiedFrom: (taken: NonNullable<typeof reading.taken>) => { id: string; copied: Copied },
  ): CopyAnswer => {
    const taken = (reading.taken = { items: [], bundles: [] })
    let answer: unknown
    try {
      answer = run()
    } finally {
      reading.taken = null
    }
    if (!answer) return { answer, copy: null }
    const { id, copied } = copiedFrom(taken)
    return { answer, copy: { id, packed: pack(copied) } }
  }
  wrapHandler('slides:copy-elements', (original) => {
    copyElements = original
    return (event, ...args) => {
      const op = args[0] as CopyElementsOp
      const clipboardToken = op.clipboardToken ?? randomUUID()
      return taking(
        () => original(event, { ...op, clipboardToken }),
        ({ items }) => ({
          id: hold('elements', clipboardToken),
          copied: { kind: 'elements', items },
        }),
      )
    }
  })
  wrapHandler('slides:copy-slides', (original) => {
    copySlides = original
    return (event, ...args) =>
      taking(
        () => original(event, ...args),
        ({ bundles }) => ({
          id: hold('slides', randomUUID()),
          copied: { kind: 'slides', bundles, pngs: (args[0] as CopySlidesOp).pngs },
        }),
      )
  })

  const copyArriving = (event: unknown, id: string, copied: Copied): boolean => {
    reading.arriving = copied
    try {
      const token = tokenOf(id)
      const taken =
        copied.kind === 'slides'
          ? copySlides(event, {
              slideIndexes: copied.bundles.map((_, index) => index),
              pngs: copied.pngs,
            } satisfies CopySlidesOp)
          : copyElements(event, {
              slideIndex: 0,
              sourceIds: copied.items.map((_, index) => String(index)),
              groupId: 'arriving',
              clipboardToken: token,
              cut: true,
            } satisfies CopyElementsOp)
      if (taken) hold(copied.kind, token)
      return Boolean(taken)
    } finally {
      reading.arriving = null
    }
  }

  /** Any page can write such HTML. */
  const copyArrivingIfValid = (event: unknown, id: string, packed: string): boolean => {
    let copied: Copied
    try {
      copied = unpack(packed)
    } catch (error) {
      console.error(error)
      return false
    }
    return copyArriving(event, id, copied)
  }

  ipcMain.handle('clipboard:arrived', (event, arrival) => {
    const { text, png, copy, table } = arrival as Arrival
    onClipboard = null
    clipboard.write({ text, ...(png ? { image: nativeImage.createFromBuffer(png) } : {}) })
    if (copy) {
      if (
        isHeld(copy.id) ||
        (copy.packed !== null && copyArrivingIfValid(event, copy.id, copy.packed))
      )
        putOnClipboard(copy.id, png)
      return
    }
    const copied = table && tableItem((event as { sender: { id: number } }).sender.id, table)
    const id = `elements:${randomUUID()}`
    if (copied && copyArriving(event, id, copied)) putOnClipboard(id, null)
  })
  ipcMain.handle('clipboard:holds', (_event, id) => isHeld(id as string))

  for (const [channel, kind] of [
    ['slides:paste-elements', 'elements'],
    ['slides:paste-slide', 'slides'],
  ] as const)
    wrapHandler(
      channel,
      (paste) =>
        (...args) =>
          onClipboard !== null && onClipboard === held[kind] ? paste(...args) : null,
    )
}
