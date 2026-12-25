import { afterEach, expect, test, vi } from 'vitest'
import { chordsLikeliestFirst, isKeptByBrowsers, readAccelerator } from '../runtime/accelerator'

const on = (platform: string) => vi.stubGlobal('navigator', { platform })
afterEach(() => vi.unstubAllGlobals())

const press = (key: string, code: string, held = '') =>
  ({
    key,
    code,
    ctrlKey: held.includes('Ctrl'),
    altKey: held.includes('Alt'),
    shiftKey: held.includes('Shift'),
    metaKey: held.includes('Cmd'),
    getModifierState: (name: string) => held.includes(name),
  }) as KeyboardEvent
const runs = (event: KeyboardEvent, accelerator: string) =>
  chordsLikeliestFirst(event).includes(readAccelerator(accelerator).chord)

test.each([
  ['p', 'KeyP', 'Cmd', 'CmdOrCtrl+P'],
  ['ㅔ', 'KeyP', 'Cmd', 'CmdOrCtrl+P'],
  ['=', 'Equal', 'Cmd', 'CmdOrCtrl+='],
  ['+', 'NumpadAdd', 'Cmd', 'CmdOrCtrl+='],
  ['-', 'Minus', 'Cmd', 'CmdOrCtrl+-'],
  ['0', 'Digit0', 'Cmd', 'CmdOrCtrl+0'],
  ['à', 'Digit0', 'Cmd', 'CmdOrCtrl+0'],
  ['/', 'Digit7', 'Cmd+Shift', 'CmdOrCtrl+/'],
  ['®', 'KeyR', 'Cmd+Alt', 'Alt+Cmd+R'],
  ['!', 'Digit1', 'Cmd+Shift', 'Shift+Cmd+1'],
])('on a Mac, %s at %s with %s is %s', (key, code, held, accelerator) => {
  on('MacIntel')
  expect(runs(press(key, code, held), accelerator)).toBe(true)
})

test.each([
  ['zoom in', '+', 'Equal', 'Cmd+Shift', 'CmdOrCtrl+='],
  ['the key of P where the layout has another letter', 'l', 'KeyP', 'Cmd', 'CmdOrCtrl+P'],
  ['a function key', 'F5', 'F5', 'Shift', 'F5'],
  ['typing', 'p', 'KeyP', '', 'CmdOrCtrl+P'],
])('Shift, another letter or no modifier does not run %s', (_, key, code, held, accelerator) => {
  on('MacIntel')
  expect(runs(press(key, code, held), accelerator)).toBe(false)
})

test('away from a Mac, Ctrl runs the menu, and a character typed with AltGr does not', () => {
  on('Win32')
  expect(runs(press('ㅔ', 'KeyP', 'Ctrl'), 'CmdOrCtrl+P')).toBe(true)
  expect(runs(press('p', 'KeyP', 'Cmd'), 'CmdOrCtrl+P')).toBe(false)
  expect(runs(press('¬', 'KeyL', 'Ctrl+Alt'), 'Alt+CmdOrCtrl+L')).toBe(true)
  expect(runs(press('ł', 'KeyL', 'Ctrl+Alt+AltGraph'), 'Alt+CmdOrCtrl+L')).toBe(false)
})

test.each([
  ['MacIntel', '⌘N', '⇧⌘W', '⌘P'],
  ['MacIntel', '⌃Tab', '⌃PageUp', '⌃P'],
  ['Win32', 'Ctrl+N', 'Ctrl+Shift+W', 'Ctrl+P'],
])('on %s the browser keeps %s and %s, and not %s', (platform, first, second, free) => {
  on(platform)
  expect([first, second, free].map(isKeptByBrowsers)).toEqual([true, true, false])
})
