const onMac = () => /mac/i.test(navigator.platform)

const MODIFIERS = [
  { name: /^(ctrl|control)$/i, aria: 'Control', mac: '⌃', other: 'Ctrl+' },
  { name: /^(alt|option)$/i, aria: 'Alt', mac: '⌥', other: 'Alt+' },
  { name: /^shift$/i, aria: 'Shift', mac: '⇧', other: 'Shift+' },
  { name: /^(cmd|command)$/i, aria: 'Meta', mac: '⌘', other: '' },
]

export function readAccelerator(accelerator: string): { text: string; chord: string } {
  const parts = accelerator.replace('CmdOrCtrl', onMac() ? 'Cmd' : 'Ctrl').split('+')
  const key = parts.pop()!
  const held = MODIFIERS.filter(({ name }) => parts.some((part) => name.test(part)))
  return {
    text: held.map((modifier) => modifier[onMac() ? 'mac' : 'other']).join('') + key,
    chord: [...held.map(({ aria }) => aria), key].join('+'),
  }
}

/** A browser opens, closes and changes its windows and tabs with these before a page hears of the key. */
const KEPT_BY_BROWSERS = [
  'CmdOrCtrl+N',
  'CmdOrCtrl+T',
  'CmdOrCtrl+W',
  'Ctrl+Tab',
  'Ctrl+PageUp',
  'Ctrl+PageDown',
].flatMap((accelerator) => [accelerator, `Shift+${accelerator}`])
export const isKeptByBrowsers = (text: string): boolean =>
  KEPT_BY_BROWSERS.some((accelerator) => readAccelerator(accelerator).text === text)

const PUNCTUATION: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
}

export function chordsLikeliestFirst(event: KeyboardEvent): string[] {
  if (event.getModifierState('AltGraph')) return []
  const { key, code, ctrlKey, altKey, shiftKey, metaKey } = event
  const spell = (shift: boolean, name: string) =>
    [ctrlKey && 'Control', altKey && 'Alt', shift && 'Shift', metaKey && 'Meta', name]
      .filter(Boolean)
      .join('+')
  const typed = key === '+' && !shiftKey ? '=' : key.length === 1 ? key.toUpperCase() : key
  if (/^[A-Z]$/.test(typed)) return [spell(shiftKey, typed)]
  const position = /^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? PUNCTUATION[code]
  const asTyped = spell(shiftKey, typed)
  const atLatinPosition = position ? [spell(shiftKey, position)] : []
  const withoutShiftOfLayout = shiftKey && typed.length === 1 ? [spell(false, typed)] : []
  return [asTyped, ...atLatinPosition, ...withoutShiftOfLayout]
}
