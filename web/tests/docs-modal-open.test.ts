// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { isDialogOpen } from '../runtime/clipboard'
import { ENTER_VIEWING, isModalOpen, menuCommandRunner } from '../runtime/stub/docs-modal-open'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('docs-modal-open', () => {
  test('detects visible modal backdrops and ignores suspended ones', () => {
    expect(isModalOpen()).toBe(false)

    const backdrop = document.createElement('div')
    backdrop.className = 'modal-backdrop'
    document.body.append(backdrop)
    expect(isModalOpen()).toBe(true)

    backdrop.setAttribute('data-suspended', '')
    expect(isModalOpen()).toBe(false)

    backdrop.removeAttribute('data-suspended')
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-suspended', '')
    wrapper.append(backdrop)
    document.body.append(wrapper)
    expect(isModalOpen()).toBe(false)
  })

  test('detects aria-modal dialogs outside ProseMirror and skips suspended subtrees', () => {
    const editor = document.createElement('div')
    editor.className = 'ProseMirror'
    for (let i = 0; i < 50; i++) editor.append(document.createElement('p'))
    document.body.append(editor)
    expect(isModalOpen()).toBe(false)

    const veil = document.createElement('div')
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    veil.append(dialog)
    document.body.append(veil)
    expect(isModalOpen()).toBe(true)

    veil.setAttribute('data-suspended', '')
    expect(isModalOpen()).toBe(false)
  })

  test('menuCommandRunner allows save and viewing switches under a modal and refuses others', () => {
    const backdrop = document.createElement('div')
    backdrop.className = 'modal-backdrop'
    document.body.append(backdrop)

    const run = vi.fn()
    const refused = vi.fn()
    const invoke = menuCommandRunner(run, refused)

    invoke('bold')
    invoke('save')
    invoke('read-mode', ENTER_VIEWING)

    expect(refused).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenNthCalledWith(1, 'save', undefined)
    expect(run).toHaveBeenNthCalledWith(2, 'read-mode', ENTER_VIEWING)
  })
})

describe('isDialogOpen', () => {
  test('checks live dialog elements for modal state', () => {
    expect(isDialogOpen()).toBe(false)

    const dialog = document.createElement('dialog')
    const matches = vi.spyOn(dialog, 'matches').mockReturnValue(false)
    document.body.append(dialog)
    expect(isDialogOpen()).toBe(false)
    expect(matches).toHaveBeenCalledWith(':modal')

    matches.mockReturnValue(true)
    expect(isDialogOpen()).toBe(true)
  })
})
