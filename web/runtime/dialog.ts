/** The desktop's native dialogs, drawn in the page. */
import './dialog.css'
import { inChosenLanguage } from './language'

export interface MessageOptions {
  message?: string
  detail?: string
  buttons?: string[]
  defaultId?: number
  cancelId?: number
  checkboxLabel?: string
  checkboxChecked?: boolean
}
export interface Filter {
  name: string
  extensions: string[]
}

/** GenOffice closes its own dialog on Escape before the browser can close the one in front of it. The first listener wins. */
export function leaveEscapeToMessages(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && document.querySelector('.co-dialog[open]'))
        event.stopImmediatePropagation()
    },
    { capture: true },
  )
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

/** Shows `content` with one button per label; resolves the button's index, or `cancelId` on Escape. */
function ask(
  content: Node[],
  buttons: string[],
  defaultId: number,
  cancelId: number,
): Promise<number> {
  return new Promise((resolve) => {
    const footer = element('footer')
    const form = element('form', { method: 'dialog' }, ...content, footer)
    const dialog = element('dialog', { className: 'co-dialog' }, form)
    buttons.forEach((label, index) => {
      const className = index === defaultId ? 'primary' : ''
      footer.append(element('button', { textContent: label, value: String(index), className }))
    })
    // Enter in a text field presses the form's first submit button: make that the default one.
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
      event.preventDefault()
      dialog.close(String(defaultId))
    })
    for (const type of ['dragover', 'drop'] as const)
      dialog.addEventListener(type, (event) => {
        event.preventDefault()
        event.dataTransfer!.dropEffect = 'none'
      })
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue === '' ? cancelId : Number(dialog.returnValue))
    })
    document.body.append(dialog)
    dialog.showModal()
    ;(
      form.querySelector<HTMLElement>('input[type=text]') ??
      (footer.children[defaultId] as HTMLElement | undefined)
    )?.focus()
  })
}

export function coverPageForGood(title: string, detail: string): void {
  const dialog = element(
    'dialog',
    { className: 'co-dialog' },
    element('h2', { textContent: title }),
    element('p', { textContent: detail }),
  )
  dialog.setAttribute('closedby', 'none')
  dialog.addEventListener('cancel', (event) => event.preventDefault())
  document.body.append(dialog)
  dialog.showModal()
}

export async function showMessage(options: MessageOptions) {
  const buttons = options.buttons?.length ? options.buttons : ['OK']
  const content: Node[] = [element('h2', { textContent: options.message ?? '' })]
  if (options.detail) content.push(element('p', { textContent: options.detail }))
  const checkbox = element('input', { type: 'checkbox', checked: options.checkboxChecked ?? false })
  if (options.checkboxLabel)
    content.push(element('label', {}, checkbox, document.createTextNode(options.checkboxLabel)))
  const cancelId = options.cancelId ?? (buttons.length > 1 ? buttons.length - 1 : 0)
  const response = await ask(content, buttons, options.defaultId ?? 0, cancelId)
  return { response, checkboxChecked: checkbox.checked }
}

/**
 * Asks for a file name; the page cannot choose a folder. Resolves null when cancelled. `other`, a
 * second way to save, has a button of its own.
 */
export async function askFileName(
  suggested: string,
  filters: Filter[],
  labels: { title: string; save: string; cancel: string },
  other?: string,
): Promise<{ name: string; inOtherWay: boolean } | null> {
  const dot = suggested.lastIndexOf('.')
  const stem = dot > 0 ? suggested.slice(0, dot) : suggested
  const extension = dot > 0 ? suggested.slice(dot + 1).toLowerCase() : ''
  const input = element('input', { type: 'text', value: stem })
  const extensions = filters.flatMap((f) => f.extensions).filter((e) => e !== '*')
  if (extension && !extensions.includes(extension)) extensions.unshift(extension)
  const type = element(
    'select',
    {},
    ...extensions.map((e) =>
      element('option', { value: e, textContent: `.${e}`, selected: e === extension }),
    ),
  )
  const row = element('label', {}, input, ...(extensions.length ? [type] : []))
  const title = element('h2', { textContent: labels.title })
  const buttons = [labels.cancel, ...(other ? [other] : []), labels.save]
  const pressed = await ask([title, row], buttons, buttons.length - 1, 0)
  // A slash would name a folder on the in-memory disk.
  const name = input.value.trim().replace(/[/\\]/g, '-')
  if (pressed === 0 || !name) return null
  return {
    name: extensions.length ? `${name}.${type.value}` : name,
    inOtherWay: pressed < buttons.length - 1,
  }
}

const picking = inChosenLanguage({
  en: { ready: 'You can choose the file now.', choose: 'Choose File…', cancel: 'Cancel' },
  ko: { ready: '이제 파일을 고를 수 있습니다.', choose: '파일 선택…', cancel: '취소' },
})
async function isStillWanted(): Promise<boolean> {
  const { ready, cancel, choose } = picking
  const { response } = await showMessage({
    message: ready,
    buttons: [cancel, choose],
    defaultId: 1,
    cancelId: 0,
  })
  return response === 1
}

/** The system's file picker. Resolves [] when nothing was chosen. */
export async function pickFiles(filters: Filter[], multiple: boolean): Promise<File[]> {
  // A browser opens the picker only for a while after the person pressed something, and says nothing when it does not.
  if (navigator.userActivation?.isActive === false && !(await isStillWanted())) return []
  return new Promise((resolve) => {
    const extensions = filters.flatMap((f) => f.extensions).filter((e) => e !== '*')
    const accept = extensions.map((e) => `.${e}`).join(',')
    const input = element('input', { type: 'file', accept, multiple })
    input.addEventListener('change', () => resolve([...(input.files ?? [])]))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
