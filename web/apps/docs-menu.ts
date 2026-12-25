import type { WebContents } from 'electron'
import { buildDocsMenu, setActiveDocsResolver } from '../../apps/docs/src/main/docs-main'
import type { CommandId } from '../../apps/docs/src/shared/commands'
import { DOCS_MENU, type MenuSlot } from '../../apps/docs/src/shared/menu-layout'
import { leaveOut } from '../runtime/application-menu'
import { AI_COMMANDS } from './docs-ai-commands'

const NEEDS_THE_DESKTOP: (CommandId | MenuSlot)[] = [
  'close',
  'file-move',
  'file-rename',
  'export-images',
  'paste',
  'paste-match-style',
  'edit-links',
  'window-head',
  'new-window',
  'view-arrange-all',
  'view-merge-windows',
  'window-tail',
]
leaveOut(DOCS_MENU, [...AI_COMMANDS, ...NEEDS_THE_DESKTOP])

export function showDocsMenu(view: WebContents): void {
  setActiveDocsResolver(() => view)
  buildDocsMenu()
}
