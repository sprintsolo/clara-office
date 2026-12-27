/** Keeps what the user hides from AI on slides from an agent. GenOffice asks this only of its built-in AI. */
import {
  matchesElementRef,
  slideDurableId,
  type Slide,
  type SlideElement,
  type TextBody,
} from '@genoffice/pptx-engine'
import { placeholderSource } from '../../apps/slides/src/renderer/ai/redact'

export type Op = Record<string, unknown> & { op: string }

const bodiesOf = (element: SlideElement): TextBody[] => {
  if (element.type === 'text' || element.type === 'shape') return element.text ? [element.text] : []
  if (element.type === 'table') return element.rows.flat().flatMap(({ text }) => text ?? [])
  return []
}
export function hidesSomething(element: SlideElement): boolean {
  if (element.type === 'group') return element.children.some(hidesSomething)
  if ('redact' in element && element.redact) return true
  return bodiesOf(element).some(({ paragraphs }) =>
    paragraphs.some(({ runs }) => runs.some(({ redact }) => redact)),
  )
}

const withoutHiddenWords = (body: TextBody): TextBody => ({
  ...body,
  paragraphs: body.paragraphs.map((paragraph) => ({
    ...paragraph,
    runs: paragraph.runs.map((run, index) => {
      if (!run.redact) return run
      const continues = paragraph.runs[index - 1]?.redact === run.redact
      return { ...run, text: continues ? '' : placeholderSource(run.redact) }
    }),
  })),
})
function asAgentSees(element: SlideElement): SlideElement {
  if (element.type === 'group') return { ...element, children: element.children.map(asAgentSees) }
  if (element.type === 'table')
    return {
      ...element,
      rows: element.rows.map((row) =>
        row.map((cell) => (cell.text ? { ...cell, text: withoutHiddenWords(cell.text) } : cell)),
      ),
    }
  if ((element.type === 'text' || element.type === 'shape') && element.text)
    return { ...element, text: withoutHiddenWords(element.text) }
  return element
}
export const slidesAsAgentSees = (slides: readonly Slide[]): Slide[] =>
  slides.map((slide) => ({ ...slide, elements: slide.elements.map(asAgentSees) }))

/** They change how an element looks or where it is, and leave its words and its picture alone. */
const LEAVE_THE_CONTENT = [
  'addAnimation',
  'alignElements',
  'distributeElements',
  'flipElements',
  'formatPicture',
  'groupElements',
  'removeAnimation',
  'reorderAnimation',
  'reorderElement',
  'setAnimations',
  'setEffects',
  'setElementAltText',
  'setElementAspectLock',
  'setElementHidden',
  'setElementLocked',
  'setElementName',
  'setFill',
  'setFont',
  'setLink',
  'setParagraphFormat',
  'setPictureOpacity',
  'setPictureSrcRect',
  'setShapeAdjust',
  'setShapeGeometry',
  'setStroke',
  'setTableCellAnchor',
  'setTableCellMargins',
  'setTableCellTextDirection',
  'setTableColWidth',
  'setTableRowHeight',
  'setTableStyle',
  'setTextAnchor',
  'setTextBodyProps',
  'setTransform',
]
const MOVE_SLIDES = [
  'addBlankSlide',
  'addSlideWithLayout',
  'deleteSlide',
  'duplicateSlide',
  'insertSlidePptx',
  'moveSlide',
  'pasteSlide',
]

const HIDDEN = 'the user hides something on the slides from you, shown as {{...}}'
const REFUSALS = {
  mark: 'only the user decides what is hidden from you: setRedaction does not work here',
  search: `${HIDDEN}, and it is not searched. Limit findReplace with slideIndex or elementId to what holds no {{...}}, or use setText.`,
  slide: `${HIDDEN}, and deleting this slide would lose it. Ask the user to delete it.`,
  element: (op: string) =>
    `${HIDDEN}, and ${op} on this element could lose it or show it. Leave the element as it is, or ask the user.`,
  alone: (op: string) => `${HIDDEN}. While they do, send ${op} in a batch of its own.`,
}

function whyOpIsRefused(op: Op, slides: readonly Slide[], alone: boolean): string | undefined {
  if (op.op === 'findReplace') {
    const { slideIndex, elementId } = op
    const elements = slides
      .filter((_slide, index) => slideIndex == null || slideIndex === index)
      .flatMap((slide) => slide.elements)
    const searched = elementId == null ? elements : elementsNamed([elementId], elements)
    return searched.some(hidesSomething) ? REFUSALS.search : undefined
  }
  if (MOVE_SLIDES.includes(op.op) && !alone) return REFUSALS.alone(op.op)
  const { slide: given, el } = (op.target ?? {}) as { slide?: unknown; el?: unknown }
  const slide = slides.find((each, index) => index === given || slideDurableId(each) === given)
  if (op.op === 'deleteSlide')
    return slide?.elements.some(hidesSomething) ? REFUSALS.slide : undefined
  if (LEAVE_THE_CONTENT.includes(op.op)) return undefined
  const named = [el, op.group, ...(Array.isArray(op.els) ? op.els : [])]
  return elementsNamed(named, slide?.elements ?? []).some(hidesSomething)
    ? REFUSALS.element(op.op)
    : undefined
}
const elementsNamed = (ids: readonly unknown[], among: readonly SlideElement[]): SlideElement[] =>
  among.flatMap((element) => [
    ...(ids.some((id) => typeof id === 'string' && matchesElementRef(element, id))
      ? [element]
      : []),
    ...(element.type === 'group' ? elementsNamed(ids, element.children) : []),
  ])

export function whyOpsAreRefused(
  ops: readonly unknown[],
  slides: readonly Slide[],
): string | undefined {
  const known = ops.filter((op): op is Op => typeof (op as Op | null)?.op === 'string')
  if (known.some(({ op }) => op === 'setRedaction')) return REFUSALS.mark
  if (!slides.some(({ elements }) => elements.some(hidesSomething))) return undefined
  for (const op of known) {
    const reason = whyOpIsRefused(op, slides, known.length === 1)
    if (reason) return reason
  }
  return undefined
}
