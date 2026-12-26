// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardImeEnter } from '../runtime/ime-enter'

describe('guardImeEnter', () => {
  let stop: (() => void) | null = null

  afterEach(() => {
    stop?.()
    stop = null
    document.body.innerHTML = ''
  })

  it('blocks Enter during composition on an input without preventing default', () => {
    stop = guardImeEnter(window)
    const input = document.createElement('input')
    document.body.append(input)
    const received: string[] = []
    input.addEventListener('keydown', (event) => received.push(event.key))

    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.dispatchEvent(enter)

    expect(received).toEqual([])
    expect(enter.defaultPrevented).toBe(false)
  })

  it('blocks Enter with keyCode 229 or isComposing even without compositionstart', () => {
    stop = guardImeEnter(window)
    const input = document.createElement('input')
    document.body.append(input)
    const received: string[] = []
    input.addEventListener('keydown', (event) => received.push(event.key))

    const byKeyCode = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    Object.defineProperty(byKeyCode, 'keyCode', { value: 229 })
    input.dispatchEvent(byKeyCode)

    const byFlag = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
    })
    input.dispatchEvent(byFlag)

    expect(received).toEqual([])
  })

  it('blocks a same-tick Enter right after compositionend and lets the next Enter through', () => {
    vi.useFakeTimers()
    try {
      stop = guardImeEnter(window)
      const input = document.createElement('input')
      document.body.append(input)
      const received: string[] = []
      input.addEventListener('keydown', (event) => received.push(event.key))

      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(received).toEqual([])

      vi.runAllTimers()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(received).toEqual(['Enter'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('prevents form submit while composing', () => {
    stop = guardImeEnter(window)
    const form = document.createElement('form')
    const input = document.createElement('input')
    form.append(input)
    document.body.append(form)
    let submitted = 0
    form.addEventListener('submit', () => submitted++)

    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    const submit = new Event('submit', { bubbles: true, cancelable: true })
    form.dispatchEvent(submit)

    expect(submit.defaultPrevented).toBe(true)
    expect(submitted).toBe(0)
  })

  it('lets a second Enter through immediately after a Chromium-order Enter + compositionend', () => {
    stop = guardImeEnter(window)
    const input = document.createElement('input')
    document.body.append(input)
    const received: string[] = []
    input.addEventListener('keydown', (event) => received.push(event.key))

    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    const confirm = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
    input.dispatchEvent(confirm)
    input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    expect(received).toEqual([])

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(received).toEqual(['Enter'])
  })

  it('resets composing state if an input blurs or disappears before compositionend', () => {
    stop = guardImeEnter(window)
    const first = document.createElement('input')
    const second = document.createElement('input')
    document.body.append(first, second)
    const received: string[] = []
    second.addEventListener('keydown', (event) => received.push(event.key))

    first.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    first.remove()
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    expect(received).toEqual(['Enter'])
  })

  it('leaves contenteditable editors untouched', () => {
    stop = guardImeEnter(window)
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    document.body.append(editor)
    const received: string[] = []
    editor.addEventListener('keydown', (event) => received.push(event.key))

    editor.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
    )

    expect(received).toEqual(['Enter'])
  })
})
