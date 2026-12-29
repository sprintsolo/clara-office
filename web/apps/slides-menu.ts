import { installSlidesMenu, setSlidesNewDeckHook } from '../../apps/slides/src/main/slides-main'
import type { CommandId } from '../../apps/slides/src/shared/commands'
import { MENU_LAYOUT, type MenuSlot } from '../../apps/slides/src/shared/menu-layout'
import { hideEntries, leaveOut } from '../runtime/application-menu'
import { app, shell } from '../runtime/electron-main'
import { isEmbedded } from '../runtime/host'
import { areRecentFilesSupplied } from '../runtime/recent-files'

const BUILT_IN_AI: CommandId[] = ['name-with-ai', 'spelling', 'translate']
const NEEDS_THE_DESKTOP: (CommandId | MenuSlot)[] = [
  'open-new-window',
  'close',
  'file-move',
  'file-rename',
  'settings',
  'dev-tools',
  'window-items',
]
leaveOut(MENU_LAYOUT, [...BUILT_IN_AI, ...NEEDS_THE_DESKTOP])
hideEntries('settings')

const ANOTHER_DOCUMENT: (CommandId | MenuSlot)[] = ['new-presentation', 'new-from-template', 'open']

export function showSlidesMenu(): void {
  if (isEmbedded()) leaveOut(MENU_LAYOUT, ANOTHER_DOCUMENT)
  if (!areRecentFilesSupplied()) leaveOut(MENU_LAYOUT, ['open-recent'])
  setSlidesNewDeckHook(
    () => void shell.openExternal(`?lang=${encodeURIComponent(app.getLocale())}`),
  )
  installSlidesMenu()
}
