const TEXT_FIELD =
  'input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=range], [type=color], [type=file]), textarea'

const isTextField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLElement && target.matches(TEXT_FIELD)

/**
 * Blocks Enter keydown events that confirm an IME composition inside plain form inputs so
 * Find panels and dialogs neither double the composing syllable nor close prematurely.
 */
export function guardImeEnter(target: Window = window): () => void {
  let composingTarget: EventTarget | null = null
  let justEnded = false
  let swallowedEnter = false
  let suppressSubmit = false
  let resetTimer: ReturnType<typeof setTimeout> | null = null

  const clearReset = () => {
    if (resetTimer !== null) {
      clearTimeout(resetTimer)
      resetTimer = null
    }
  }

  const scheduleReset = () => {
    clearReset()
    resetTimer = setTimeout(() => {
      justEnded = false
      suppressSubmit = false
      resetTimer = null
    }, 0)
  }

  const onCompositionStart = (event: Event) => {
    if (!isTextField(event.target)) return
    clearReset()
    composingTarget = event.target
    justEnded = false
    swallowedEnter = false
    suppressSubmit = false
  }

  const onCompositionEnd = (event: Event) => {
    if (composingTarget === null && !isTextField(event.target)) return
    composingTarget = null
    if (swallowedEnter) {
      swallowedEnter = false
      justEnded = false
      suppressSubmit = false
      clearReset()
    } else {
      justEnded = true
      scheduleReset()
    }
  }

  const onFocusOut = (event: Event) => {
    if (composingTarget !== null && event.target === composingTarget) {
      composingTarget = null
      swallowedEnter = false
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) return
    if (!isTextField(event.target)) return
    if (composingTarget !== null && event.target !== composingTarget) {
      composingTarget = null
      swallowedEnter = false
    }
    const composing = composingTarget !== null
    if (!composing && !justEnded && !event.isComposing && event.keyCode !== 229) return
    if (composing || event.isComposing || event.keyCode === 229) swallowedEnter = true
    justEnded = false
    suppressSubmit = true
    scheduleReset()
    event.stopPropagation()
  }

  const onSubmit = (event: Event) => {
    if (composingTarget === null && !justEnded && !suppressSubmit) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  target.addEventListener('compositionstart', onCompositionStart, true)
  target.addEventListener('compositionend', onCompositionEnd, true)
  target.addEventListener('focusout', onFocusOut, true)
  target.addEventListener('keydown', onKeyDown, true)
  target.addEventListener('submit', onSubmit, true)

  return () => {
    clearReset()
    target.removeEventListener('compositionstart', onCompositionStart, true)
    target.removeEventListener('compositionend', onCompositionEnd, true)
    target.removeEventListener('focusout', onFocusOut, true)
    target.removeEventListener('keydown', onKeyDown, true)
    target.removeEventListener('submit', onSubmit, true)
  }
}
