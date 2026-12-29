import type { WebContents } from 'electron'
import { buildDocsMenu, setActiveDocsResolver } from '../../apps/docs/src/main/docs-main'
import type { CommandId } from '../../apps/docs/src/shared/commands'
import { DOCS_MENU, type MenuSlot } from '../../apps/docs/src/shared/menu-layout'
import {
  greyWhileViewing,
  idleWhileTypingInTextFields,
  leaveOut,
} from '../runtime/application-menu'
import { isEmbedded } from '../runtime/host'
import { areRecentFilesSupplied } from '../runtime/recent-files'
import { AI_COMMANDS } from './docs-ai-commands'
import { COMMANDS_WHILE_VIEWING } from './docs-viewing-commands'

const NEEDS_THE_DESKTOP: (CommandId | MenuSlot)[] = [
  'close',
  'file-move',
  'file-rename',
  'export-images',
  'edit-links',
  'window-head',
  'view-arrange-all',
  'view-merge-windows',
  'window-tail',
]
leaveOut(DOCS_MENU, [...AI_COMMANDS, ...NEEDS_THE_DESKTOP])

const FORMATS_LETTERS: CommandId[] = [
  'bold',
  'italic',
  'underline',
  'font-dialog',
  'clear-formatting',
  'format-text-effects',
  'format-change-case',
  'format-phonetic-guide',
  'format-enclose-characters',
  'format-horizontal-in-vertical',
  'format-combine-characters',
  'format-two-lines-in-one',
  'format-fit-text',
]
idleWhileTypingInTextFields(FORMATS_LETTERS.map((id) => `docs-cmd:${id}`))

const idsWhileViewing = COMMANDS_WHILE_VIEWING.map((id) => `docs-cmd:${id}`)
greyWhileViewing(({ id }) => id !== undefined && !idsWhileViewing.includes(id))

const ANOTHER_DOCUMENT: (CommandId | MenuSlot)[] = [
  'new',
  'file-new-from-template',
  'open',
  'new-window',
]

export function showDocsMenu(view: WebContents): void {
  if (isEmbedded()) leaveOut(DOCS_MENU, ANOTHER_DOCUMENT)
  if (!areRecentFilesSupplied()) leaveOut(DOCS_MENU, ['open-recent'])
  setActiveDocsResolver(() => view)
  buildDocsMenu()
}
