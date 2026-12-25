import { ipcRenderer } from './electron-renderer'
import './menu.css'
import type { MenuAction, MenuEntry, PageRole } from './protocol'

const HOVER_MS = 200
const EDGE = 8

const MODIFIERS = [
  { name: /^(ctrl|control)$/i, aria: 'Control', mac: '⌃', other: 'Ctrl+' },
  { name: /^(alt|option)$/i, aria: 'Alt', mac: '⌥', other: 'Alt+' },
  { name: /^shift$/i, aria: 'Shift', mac: '⇧', other: 'Shift+' },
  { name: /^(cmd|command)$/i, aria: 'Meta', mac: '⌘', other: '' },
]
function readAccelerator(accelerator: string) {
  const onMac = /mac/i.test(navigator.platform)
  const parts = accelerator.replace('CmdOrCtrl', onMac ? 'Cmd' : 'Ctrl').split('+')
  const key = parts.pop()!
  const held = MODIFIERS.filter(({ name }) => parts.some((part) => name.test(part)))
  return {
    text: held.map((modifier) => modifier[onMac ? 'mac' : 'other']).join('') + key,
    aria: [...held.map(({ aria }) => aria), key].join('+'),
  }
}

const menuButton = () => document.querySelector<HTMLElement>('[data-application-menu]')

interface OpenMenu {
  element: HTMLElement
  opener: HTMLElement | null
}

function pickAndRestoreFocus(
  entries: MenuEntry[],
  dismissWith: AbortSignal,
): Promise<MenuAction | null> {
  const before = document.activeElement as HTMLElement | null
  const menus: OpenMenu[] = []
  const done = new AbortController()
  let hover: ReturnType<typeof setTimeout> | undefined
  let closing = false

  return new Promise((resolve) => {
    const finish = (action: MenuAction | null) => {
      if (closing) return
      closing = true
      clearTimeout(hover)
      closeFrom(0)
      before?.focus({ preventScroll: true })
      done.abort()
      resolve(action)
    }
    const closeFrom = (depth: number) => {
      for (const { element, opener } of menus.splice(depth)) {
        element.remove()
        opener?.setAttribute('aria-expanded', 'false')
      }
    }

    const draw = (shown: MenuEntry[], label: string, opener: HTMLElement | null) => {
      const depth = menus.length
      const element = document.createElement('div')
      element.className = 'co-menu'
      element.role = 'menu'
      element.ariaLabel = label
      element.append(...shown.map((entry) => drawEntry(entry, depth)))
      element.addEventListener('contextmenu', (event) => event.preventDefault())
      element.addEventListener('keydown', (event) => onKey(event, depth))
      document.body.append(element)
      menus.push({ element, opener })
      opener?.setAttribute('aria-expanded', 'true')
      place(element, opener)
      return element
    }

    const drawEntry = (entry: MenuEntry, depth: number): HTMLElement => {
      if (entry.type === 'separator') {
        const line = document.createElement('div')
        line.role = 'separator'
        return line
      }
      const item = document.createElement('button')
      item.type = 'button'
      item.tabIndex = -1
      item.role = 'menuitem'
      item.append(textOf(entry.label))
      let press: (byKeyboard: boolean) => void
      if (entry.type === 'submenu') {
        item.ariaHasPopup = 'menu'
        item.ariaExpanded = 'false'
        item.append(textOf(isRtl() ? '‹' : '›', true))
        press = (byKeyboard) => {
          if (menus[depth + 1]?.opener !== item) {
            closeFrom(depth + 1)
            draw(entry.entries, entry.label, item)
          }
          if (byKeyboard) itemsOf(menus[depth + 1]!.element)[0]?.focus()
        }
      } else {
        if (entry.checked !== undefined) {
          item.role = 'menuitemcheckbox'
          item.ariaChecked = String(entry.checked)
        }
        if (!entry.enabled) item.ariaDisabled = 'true'
        if (entry.accelerator) {
          const { text, aria } = readAccelerator(entry.accelerator)
          item.setAttribute('aria-keyshortcuts', aria)
          item.append(textOf(text, true))
        }
        press = () => entry.enabled && finish(entry.action)
      }
      item.addEventListener('click', (event) => {
        clearTimeout(hover)
        press(event.detail === 0)
      })
      item.addEventListener('pointermove', () => {
        if (document.activeElement === item) return
        item.focus({ preventScroll: true })
        clearTimeout(hover)
        hover = setTimeout(() => {
          if (entry.type === 'submenu') press(false)
          else closeFrom(depth + 1)
        }, HOVER_MS)
      })
      return item
    }

    const onKey = (event: KeyboardEvent, depth: number) => {
      event.stopPropagation()
      clearTimeout(hover)
      const { element, opener } = menus[depth]!
      const items = itemsOf(element)
      const at = items.indexOf(document.activeElement as HTMLElement)
      const [inward, outward] = isRtl() ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
      const moveTo = (index: number) => {
        closeFrom(depth + 1)
        items.at(index % items.length)?.focus()
      }
      switch (event.key) {
        case 'ArrowDown':
          moveTo(at + 1)
          break
        case 'ArrowUp':
          moveTo(at - 1)
          break
        case 'Home':
          moveTo(0)
          break
        case 'End':
          moveTo(-1)
          break
        case inward:
          if (items[at]?.ariaHasPopup) items[at].click()
          break
        case outward:
          if (!opener) break
          opener.focus()
          closeFrom(depth)
          break
        case 'Escape':
        case 'Tab':
        case 'F10':
          finish(null)
          break
        case 'Enter':
        case ' ':
          return
      }
      event.preventDefault()
    }

    hideFromTheEditor(
      (target) => menus.some(({ element }) => element.contains(target as Node)),
      () => finish(null),
      done.signal,
    )
    dismissWith.addEventListener('abort', () => finish(null))
    window.addEventListener('blur', () => finish(null), { signal: done.signal })
    window.addEventListener('resize', () => finish(null), { signal: done.signal })
    document.addEventListener(
      'pointerdown',
      ({ target }) => {
        const inside = [menuButton(), ...menus.map(({ element }) => element)]
        if (!inside.some((element) => element?.contains(target as Node))) finish(null)
      },
      { capture: true, signal: done.signal },
    )
    itemsOf(draw(entries, menuButton()!.ariaLabel!, null))[0]?.focus()
  })
}

/**
 * A native menu takes neither the focus nor a press of the mouse. GenOffice ends the editing of a header or a text box
 * at either of them.
 */
function hideFromTheEditor(
  isInMenu: (target: EventTarget | null) => boolean,
  onFocusTakenAway: () => void,
  signal: AbortSignal,
): void {
  const options = { capture: true, signal }
  window.addEventListener('focusout', (event) => event.stopImmediatePropagation(), options)
  window.addEventListener(
    'focusin',
    (event) => {
      event.stopImmediatePropagation()
      if (!isInMenu(event.target)) onFocusTakenAway()
    },
    options,
  )
  window.addEventListener(
    'mousedown',
    (event) => {
      if (!isInMenu(event.target)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    options,
  )
}

const isRtl = () => document.documentElement.dir === 'rtl'
const itemsOf = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>('button')]
function textOf(text: string, hidden = false): HTMLElement {
  const span = document.createElement('span')
  span.textContent = text
  if (hidden) span.ariaHidden = 'true'
  return span
}

function place(menu: HTMLElement, opener: HTMLElement | null): void {
  const at = (opener ?? menuButton()!).getBoundingClientRect()
  const { width, height } = menu.getBoundingClientRect()
  const fits = (left: number) => left >= EDGE && left + width <= innerWidth - EDGE
  const sides = opener ? [at.right, at.left - width] : [at.left, at.right - width]
  if (isRtl()) sides.reverse()
  const left = sides.find(fits) ?? sides[0]!
  const top = opener ? at.top - 6 : at.bottom
  const within = (value: number, size: number, room: number) =>
    `${Math.max(EDGE, Math.min(value, room - size - EDGE))}px`
  menu.style.left = within(left, width, innerWidth)
  menu.style.top = within(top, height, innerHeight)
}

function carryOut(role: PageRole): void {
  if (role !== 'togglefullscreen') document.execCommand(role)
  else if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
}

function isCoveredByDialog(element: HTMLElement): boolean {
  const { left, top, width, height } = element.getBoundingClientRect()
  if (width === 0) return false
  return !element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
}

let open: AbortController | null = null

export function openApplicationMenuOnF10(event: KeyboardEvent): void {
  if (event.key !== 'F10' || event.defaultPrevented) return
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
  if (isCoveredByDialog(menuButton()!)) return
  event.preventDefault()
  void toggleApplicationMenu()
}

export async function toggleApplicationMenu(): Promise<void> {
  if (open) return open.abort()
  open = new AbortController()
  const button = menuButton()!
  try {
    const entries = (await ipcRenderer.invoke('application-menu')) as MenuEntry[]
    if (open.signal.aborted) return
    button.ariaExpanded = 'true'
    const action = await pickAndRestoreFocus(entries, open.signal)
    if (!action) return
    if ('role' in action) carryOut(action.role)
    else ipcRenderer.send('application-menu:choose', action.id)
  } finally {
    button.ariaExpanded = 'false'
    open = null
  }
}
