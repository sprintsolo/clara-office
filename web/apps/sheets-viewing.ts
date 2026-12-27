/**
 * GenOffice has no state for a person who may only read a workbook. This is the lock it puts on a workbook that is still
 * loading, held for as long as the application says.
 */
import { CommandType, ICommandService, type ICommandInfo, type Injector } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { ThreadStore } from '../../apps/sheets/src/renderer/threaded-comments'
import { journalSuppression } from '../../apps/sheets/src/renderer/univer-state'
import { vetoUniverCommand } from '../../apps/sheets/src/renderer/very-hidden-sheets'
import { onMac } from '../runtime/language'
import { isViewing } from '../runtime/viewing'
import './sheets-viewing.css'

const REFUSAL = 'the workbook is open for viewing only'

/** GenOffice and Univer add commands with every version. One that is not named here is refused. */
const COMMANDS_THAT_READ = [
  /** Shows the selected cell in the formula bar. */
  'doc.command-replace-snapshot',
  /** GenOffice registers the tables of the file and makes room for its outline. */
  'sheet.command.add-table',
  'sheet.command.add-table-theme',
  'sheet.command.set-col-header-height',
  'sheet.command.set-row-header-width',
  'sheet.command.change-zoom-ratio',
  'sheet.command.expand-selection',
  'sheet.command.move-selection',
  'sheet.command.move-selection-enter-tab',
  'sheet.command.scroll-to-cell',
  'sheet.command.scroll-view',
  'sheet.command.scroll-view-reset',
  'sheet.command.select-all',
  'sheet.command.select-range',
  'sheet.command.set-scroll-relative',
  'sheet.command.set-worksheet-activate',
  'sheet.command.set-zoom-ratio',
  'univer.command.copy',
]
const MUTATIONS_OF_THE_EDITOR =
  /^formula\.mutation\.|\.(add-table|add-range-theme|set-worksheet-row-auto-height|set-worksheet-(row|column)-count|data-validation-formula-mark-dirty)$/
const OPERATIONS_THAT_EDIT = [
  'sheet.operation.open-filter-panel',
  'sheet.operation.open.conditional.formatting.panel',
  'sheet.operation.rename-sheet',
  'ui.operation.open-replace-dialog',
]

function changesTheWorkbook(
  { id, type, params }: ICommandInfo<object>,
  isResultOfFormula: boolean,
): boolean {
  if (isResultOfFormula) return false
  if (id === 'sheet.operation.set-cell-edit-visible')
    return (params as { visible?: boolean }).visible === true
  if (type === CommandType.COMMAND) return !COMMANDS_THAT_READ.includes(id)
  if (type === CommandType.MUTATION) return !MUTATIONS_OF_THE_EDITOR.test(id)
  return OPERATIONS_THAT_EDIT.includes(id)
}

let finishEditing: () => Promise<unknown> | undefined = async () => {}
class LockedWhileViewing extends FUniver {
  override _initialize(injector: Injector) {
    finishEditing = () => this.getActiveWorkbook()?.endEditingAsync(true)
    const commands = injector.get(ICommandService)
    commands.beforeCommandExecuted((command, options) => {
      if (
        isViewing() &&
        !journalSuppression.active &&
        changesTheWorkbook(command, options?.fromFormula === true)
      )
        vetoUniverCommand(commands, command, REFUSAL)
    })
  }
}
FUniver.extend(LockedWhileViewing)

export async function finishCell(): Promise<void> {
  await finishEditing()
}

/** Comments are kept beside the journal and are written with it. */
const CHANGES_OF_COMMENTS = [
  'add',
  'reply',
  'setDone',
  'editText',
  'deleteReply',
  'remove',
  'convertToNote',
] as const
for (const name of CHANGES_OF_COMMENTS) {
  const change = ThreadStore.prototype[name] as (...args: unknown[]) => unknown
  Object.assign(ThreadStore.prototype, {
    [name](this: ThreadStore, ...args: unknown[]) {
      if (isViewing()) throw new Error(REFUSAL)
      return change.apply(this, args)
    },
  })
}

const MOVES = /^(Arrow|Page|Home$|End$|Tab$|Enter$|Escape$|F10$|Shift$|Control$|Alt$|Meta$)/
const READS_WITH_MODIFIER = ['a', 'c', 'f', 'p', 's']
const isField = (target: EventTarget | null) =>
  target instanceof Element && target.matches('input, textarea, select')
const holdsModifier = (event: KeyboardEvent) => (onMac ? event.metaKey : event.ctrlKey)
function onlyReads(event: KeyboardEvent): boolean {
  if (holdsModifier(event) && !event.altKey)
    return READS_WITH_MODIFIER.includes(event.key.toLowerCase()) || MOVES.test(event.key)
  return MOVES.test(event.key) && !event.altKey
}

/** Shortcuts, the context menus and a double click also reach what GenOffice does outside of Univer. */
const refuse = (event: Event) => {
  if (!isViewing() || isField(event.target)) return
  if (event instanceof KeyboardEvent && onlyReads(event)) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
for (const type of ['keydown', 'cut', 'paste', 'drop', 'dblclick', 'contextmenu'])
  window.addEventListener(type, refuse, { capture: true })
