import { materializeSlide, openPptx, savePptx, type OpenedPptx } from '@genoffice/pptx-engine'
import { runTxn, type Op } from '@genoffice/pptx-ops'
import { stripStaleEmbeddedFonts } from '../../../../packages/pptx-engine/src/embedded-fonts'
import { CannotAppend } from '../append/refusal'
import { openSecond } from '../append/second'
import type { Edit, ReadAnswer, SlidePlace } from '../contract'
import {
  EditFailure,
  editFile,
  EditRefused,
  refusalOf,
  type EditableFormat,
  type Editing,
} from '../editing'
import { problemWith, withPlaces } from '../fields'
import { appendDeck, inUsualForm } from './append'
import { Kept, notCarriedOver, problemOf } from './check'
import { APPEND, ruleOf, whyNotSupported } from './edits'
import { Places } from './places'
import { readDeck } from './read'

export { deckEdits } from './edits'

const isGiven = (value: unknown): value is string | number =>
  typeof value === 'string' || typeof value === 'number'

function placesOf(edit: Edit): SlidePlace[] {
  const { shape } = ruleOf(edit)!
  const { slide: own, el } = (edit.target ?? {}) as Record<string, unknown>
  const slide = own ?? edit.slideIndex
  const found: SlidePlace[] = []
  withPlaces(shape, edit, ({ shape, key, value, beside }) => {
    if (!isGiven(value)) return
    if (shape.place === 'slide') found.push({ slide: value })
    if (shape.place === 'slideNumber') found.push({ slide: Number(value) - 1 })
    if (shape.place !== 'element' || !isGiven(slide)) return
    const group = shape.group ? beside[shape.group] : edit.group
    found.push({
      slide,
      el: value as string,
      ...(isGiven(group) && { group: group as string }),
      ...(key === 'el' && value === el && isGiven(edit.row) && { row: edit.row as number }),
      ...(key === 'el' && value === el && isGiven(edit.col) && { col: edit.col as number }),
    })
  })
  const onSlide = found.some((place) => place.el !== undefined)
  return found.filter((place) => place.el !== undefined || !onSlide || place.slide !== slide)
}

function assertShape(edit: Edit, index: number): void {
  const { shape, problem: more } = ruleOf(edit)!
  const { target } = edit as { target?: { slide?: unknown; el?: unknown } }
  const pointsAt = shape.properties?.target
  if (pointsAt && shape.required!.includes('target')) {
    const missing = pointsAt.required!.find((key) => target?.[key as 'slide' | 'el'] == null)
    if (missing) throw new EditFailure('address', index, `"target.${missing}" is missing.`)
  }
  const problem = problemWith(shape, edit, '') ?? more?.(edit)
  if (problem) throw new EditFailure('apply', index, `${edit.op}: ${problem}`)
}

/** GenOffice takes out a font that lacks a letter of an edited text, and the appended one is not of these texts. */
function settleSlides(opened: OpenedPptx): void {
  for (const index of opened.deck.slides.keys())
    delete materializeSlide(opened, index)!.structureDirty
}

async function append(
  opened: OpenedPptx,
  op: Op,
  edit: Edit,
  index: number,
  places: Places,
  kept: Kept,
): Promise<void> {
  const second = await openSecond(edit.bytes, index, 'pptx', async (source) =>
    inUsualForm(await openPptx(source)),
  )
  if (!second.deck.slides.length)
    throw new EditFailure('apply', index, `${APPEND}: the second file has no slides.`)
  const from = opened.deck.slides.length
  settleSlides(opened)
  try {
    const appended = appendDeck(opened, second)
    places.follow(op, { op }, ruleOf(edit)!, edit, index, second)
    const missing = notCarriedOver(second, opened, from, appended)
    if (missing) throw new EditFailure('check', index, missing)
    kept.add(opened, second, places.now.slice(from), appended.parts)
  } catch (error) {
    if (!(error instanceof CannotAppend)) throw error
    throw new EditRefused({ status: 'unsupported', edit: index, reason: error.message })
  }
}

async function open(source: Uint8Array, nameOf: (edit: number) => string): Promise<Editing> {
  const opened = await openPptx(source)
  const places = new Places(opened, nameOf)
  const kept = new Kept(opened, places.first)
  return {
    async apply(edit, index) {
      const rule = ruleOf(edit)!
      if (edit.op === APPEND) {
        const [op] = places.resolve(edit, rule, index)
        await append(opened, op!, edit, index, places, kept)
        if (edit.as !== undefined) places.name(edit.as, rule)
        return
      }
      for (const op of places.resolve(structuredClone(edit), rule, index)) {
        const { failures, records } = runTxn(opened, { ops: [op], isolation: 'per_op' })
        if (failures?.length) throw new EditFailure('apply', index, failures[0]!.error)
        stripStaleEmbeddedFonts(opened.deck, opened.archive)
        if (rule.readAgain) materializeSlide(opened, op.target!.slide as number)
        for (const slide of places.slidesWithMovedLinks()) materializeSlide(opened, slide)
        const problem = places.follow(op, records![0]!, rule, edit, index)
        if (problem) throw new EditFailure('apply', index, problem)
      }
      if (edit.as !== undefined) places.name(edit.as, rule)
    },
    save: () => savePptx(opened),
    problemIn: async (saved) => problemOf(opened, await openPptx(saved), places, kept),
    changes: places.changes,
  }
}

const DECK: EditableFormat = { format: 'pptx', whyNotSupported, assertShape, placesOf, open }
export const editDeck = (source: Uint8Array, edits: readonly Edit[]) =>
  editFile(DECK, source, edits)

export async function readDeckFile(source: Uint8Array): Promise<ReadAnswer> {
  try {
    return { status: 'done', format: 'pptx', content: readDeck(await openPptx(source)) }
  } catch (error) {
    return refusalOf(error, 'open')
  }
}
