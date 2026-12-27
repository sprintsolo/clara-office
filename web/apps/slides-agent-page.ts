import { goTo, selection } from '../runtime/genoffice-control'
import type { AnswersToAgent } from '../runtime/protocol'
import { isTextUnfinished, openTextOnSlide } from './slides-typing'

const USER_IS_TYPING =
  'the user is typing on a slide, and going somewhere else could lose what they type. Retry in a moment.'

const isTextOpen = () => openTextOnSlide() !== null || isTextUnfinished()

export const answersToAgent: AnswersToAgent = {
  selection,
  async openText() {
    const hides = Boolean(openTextOnSlide()?.querySelector('[data-redact]'))
    return { isOpen: isTextOpen(), hides }
  },
  async goTo(input) {
    if (isTextOpen()) throw new Error(USER_IS_TYPING)
    return goTo(input)
  },
}
