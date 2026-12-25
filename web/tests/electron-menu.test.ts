import { expect, test, vi } from 'vitest'
import {
  acceleratorsOfApplicationMenu,
  chooseFromApplicationMenu,
  Menu,
  offerApplicationMenu,
  pressInApplicationMenu,
} from '../runtime/electron-menu'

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
  expect(shown).toHaveBeenCalledExactlyOnceWith(expect.anything(), undefined, {
    triggeredByAccelerator: false,
  })
  expect(rebuilt).not.toHaveBeenCalled()
})

test('a key runs the first live entry that has it, and leaves copying to the browser', () => {
  const [greyed, live, second, hidden] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()]
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Hidden', accelerator: 'F6', visible: false, click: hidden },
      { role: 'copy', label: 'Copy', accelerator: 'CmdOrCtrl+C' },
      {
        label: 'File',
        submenu: [
          { label: 'Greyed', accelerator: 'CmdOrCtrl+P', enabled: false, click: greyed },
          { label: 'Print', accelerator: 'CmdOrCtrl+P', click: live },
          { label: 'Print again', accelerator: 'CmdOrCtrl+P', click: second },
        ],
      },
    ]),
  )
  expect(new Set(acceleratorsOfApplicationMenu())).toEqual(new Set(['CmdOrCtrl+P']))
  pressInApplicationMenu('CmdOrCtrl+P')
  pressInApplicationMenu('F6')
  expect([greyed, live, second, hidden].map((click) => click.mock.calls.length)).toEqual([
    0, 1, 0, 0,
  ])
  expect(live).toHaveBeenCalledWith(expect.anything(), undefined, { triggeredByAccelerator: true })
})

test('a disabled submenu stays disabled when offered to the page', () => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Arrange',
        submenu: [
          { label: 'Rotate or Flip', enabled: false, submenu: [{ label: 'Rotate Right' }] },
          { label: 'Order', submenu: [{ label: 'Bring to Front' }] },
        ],
      },
    ]),
  )
  expect(offerApplicationMenu()).toEqual([
    {
      type: 'submenu',
      label: 'Arrange',
      entries: [
        {
          type: 'submenu',
          label: 'Rotate or Flip',
          enabled: false,
          entries: [{ type: 'command', label: 'Rotate Right', enabled: true, action: { id: 0 } }],
        },
        {
          type: 'submenu',
          label: 'Order',
          entries: [{ type: 'command', label: 'Bring to Front', enabled: true, action: { id: 1 } }],
        },
      ],
    },
  ])
})
