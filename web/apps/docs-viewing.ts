/** GenOffice's Read Mode, which here only the application around the editor ends. */
import { EditorState, type Transaction } from '@tiptap/pm/state'
import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'
import { ANCHOR_REBASE_META } from '../../apps/docs/src/renderer/editor/anchor-rebase'
import type { ActionCommandId } from '../../apps/docs/src/shared/commands'
import { ipcRenderer } from '../runtime/electron-renderer'
import { ENTER_VIEWING as ENTER, LEAVE_VIEWING as LEAVE } from '../runtime/stub/docs-modal-open'
import { isOneOfKeys, isViewing } from '../runtime/viewing'
import { noticeTyping } from './docs-edited'
import './docs-viewing.css'
import { COMMANDS_WHILE_VIEWING } from './docs-viewing-commands'

type Handler = (typeof MENU_COMMAND_HANDLERS)[ActionCommandId]
for (const [id, run] of Object.entries(MENU_COMMAND_HANDLERS) as [ActionCommandId, Handler][])
  MENU_COMMAND_HANDLERS[id] = (host, payload) => {
    if (!isViewing() || (COMMANDS_WHILE_VIEWING as string[]).includes(id)) run(host, payload)
  }
const readModeOfThePerson = MENU_COMMAND_HANDLERS['read-mode']
MENU_COMMAND_HANDLERS['read-mode'] = (host, payload) => {
  if (payload === ENTER || payload === LEAVE) host.view.setReadMode(payload === ENTER)
  else readModeOfThePerson(host, payload)
}

/** GenOffice's own changes, such as page numbers in fields, leave no step to undo. Those that load a document say so. */
const isOfTheEditor = (transaction: Transaction) =>
  transaction.getMeta('addToHistory') === false ||
  transaction.getMeta(ANCHOR_REBASE_META) !== undefined
const states = EditorState.prototype as unknown as {
  filterTransaction(transaction: Transaction, ignore?: number): boolean
}
const { filterTransaction } = states
/** GenOffice sends a correction right after some changes, and marks it as its own. */
let hasJustRefused = false
states.filterTransaction = function (transaction, ignore) {
  if (transaction.docChanged && !isOfTheEditor(transaction)) {
    if (isViewing()) {
      hasJustRefused = true
      queueMicrotask(() => (hasJustRefused = false))
      return false
    }
    noticeTyping(document.activeElement)
  }
  if (transaction.docChanged && hasJustRefused) return false
  return filterTransaction.call(this, transaction, ignore)
}

/** Some shortcuts of GenOffice are no commands and change what is saved beside the text, such as Track Changes. */
const KEYS_THAT_READ = ['a', 'c', 'f', 'p', 's', '=', '+', '-', '_', '0', '/', '?']
const onlyReads = (event: KeyboardEvent) =>
  !event.altKey &&
  (isOneOfKeys(KEYS_THAT_READ, event) || /^(Arrow|Home$|End$|Page)/.test(event.key))
const EDITS_A_FIELD = ['x', 'v', 'z']
const isField = (target: EventTarget | null) =>
  target instanceof Element && target.matches('input, textarea')
window.addEventListener(
  'keydown',
  (event) => {
    if (!isViewing() || !(event.ctrlKey || event.metaKey) || event.getModifierState('AltGraph'))
      return
    if (onlyReads(event) || (isField(event.target) && isOneOfKeys(EDITS_A_FIELD, event))) return
    event.preventDefault()
    event.stopImmediatePropagation()
  },
  { capture: true },
)

const isInReadMode = () => document.querySelector('.app.read-mode') !== null
const POLL_MS = 20

export async function showWordViewing(): Promise<void> {
  while (isInReadMode() !== isViewing()) {
    ipcRenderer.emit('menu:command', {}, 'read-mode', isViewing() ? ENTER : LEAVE)
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

new MutationObserver(() => {
  if (isViewing() && document.querySelector('.app:not(.read-mode)')) void showWordViewing()
}).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true })
