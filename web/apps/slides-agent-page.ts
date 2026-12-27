import { goTo, selection } from '../runtime/genoffice-control'
import { isTextUnfinished, openTextOnSlide } from './slides-typing'

const USER_IS_TYPING =
  'the user is typing on a slide, and going somewhere else could lose what they type. Retry in a moment.'

export async function answerAgent(command: string, input: unknown): Promise<unknown> {
  const text = openTextOnSlide()
  const isOpen = text !== null || isTextUnfinished()
  if (command === 'openText')
    return { isOpen, hides: Boolean(text?.querySelector('[data-redact]')) }
  if (command === 'selection') return selection()
  if (isOpen) throw new Error(USER_IS_TYPING)
  return goTo(input)
}
