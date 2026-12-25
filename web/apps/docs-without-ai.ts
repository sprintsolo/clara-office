/** Takes the built-in AI out of GenOffice's tables, which the editor copies from while it loads. */
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { SHORTCUTS, type ShortcutDef } from '../../apps/docs/src/renderer/shortcuts'
import { COMMANDS, type CommandDef, type CommandId } from '../../apps/docs/src/shared/commands'
import './docs-without-ai.css'

const AI_COMMANDS: CommandId[] = [
  'toggle-ai',
  'ai-preset',
  'ai-proofread',
  'name-with-ai',
  'tools-thesaurus',
  'tools-translate-selection',
  'tools-translate-document',
  'tools-translation-language',
  'tools-hide-grammar',
]

for (const id of AI_COMMANDS) (COMMANDS[id] as CommandDef).planned = true

const shortcuts = SHORTCUTS as ShortcutDef[]
shortcuts.splice(
  0,
  shortcuts.length,
  ...shortcuts
    .filter(({ cmd }) => !cmd || !AI_COMMANDS.includes(cmd))
    .map((row) => (row.id === 'tools-spelling' ? { ...row, win: `${row.win} / F7` } : row)),
)

for (const [language, strings] of Object.entries(appStrings)) {
  const sentence = language === 'th' ? ' ' : /(?<=[.。।])|,/
  strings.appNewDocCreated = strings.appNewDocCreated.split(sentence)[0]!
}
