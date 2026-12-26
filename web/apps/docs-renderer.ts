import './docs-without-ai'
import './docs-font-aliases'
import '../../apps/docs/src/renderer/main'
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'

// Away from a Mac, F7 runs the proofreading of the built-in AI.
MENU_COMMAND_HANDLERS['ai-proofread'] = MENU_COMMAND_HANDLERS['tools-spelling']

for (const [language, strings] of Object.entries(appStrings))
  strings.appExportMarkdownImagesDropped =
    language === 'ko'
      ? '(그림 {count}개는 빼고 내보냈습니다)'
      : '({count} picture(s) were left out)'
