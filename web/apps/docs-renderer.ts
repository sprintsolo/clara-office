import './docs-without-ai'
import './docs-font-aliases'
import './docs-pictures-left-out'
import '../../apps/docs/src/renderer/main'
import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'

// Away from a Mac, F7 runs the proofreading of the built-in AI.
MENU_COMMAND_HANDLERS['ai-proofread'] = MENU_COMMAND_HANDLERS['tools-spelling']
