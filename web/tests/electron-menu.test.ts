import { expect, test, vi } from 'vitest'
import { chooseFromApplicationMenu, Menu, offerApplicationMenu } from '../runtime/electron-menu'

const separator = { type: 'separator' } as const
const labels = () =>
  offerApplicationMenu().map((entry) => (entry.type === 'separator' ? '-' : entry.label))

test('what a page cannot do leaves no empty submenu and no idle separator', () => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'about', label: 'About' },
      separator,
      { label: 'Save' },
      separator,
      { label: 'Services', submenu: [{ role: 'services' }] },
      separator,
      { role: 'copy', label: 'Copy' },
      { label: 'Hidden', visible: false },
      separator,
      { role: 'quit', label: 'Quit' },
    ]),
  )
  expect(labels()).toEqual(['Save', '-', 'Copy'])
})

test('a choice runs the entry that was shown, also when the menu was rebuilt since', () => {
  const [shown, rebuilt] = [vi.fn(), vi.fn()]
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Undo Typing', click: shown }]))
  expect(offerApplicationMenu()).toEqual([
    { type: 'command', label: 'Undo Typing', enabled: true, action: { id: 0 } },
  ])
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Undo Bold', click: rebuilt }]))
  chooseFromApplicationMenu(0)
  expect(shown).toHaveBeenCalledOnce()
  expect(rebuilt).not.toHaveBeenCalled()
})
