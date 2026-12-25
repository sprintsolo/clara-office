/** Takes the built-in AI out of GenOffice's tables, which the editor copies from while it loads. */
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { SHORTCUTS, type ShortcutDef } from '../../apps/docs/src/renderer/shortcuts'
import { COMMANDS, type CommandDef } from '../../apps/docs/src/shared/commands'
import { AI_COMMANDS } from './docs-ai-commands'
import './docs-without-ai.css'

for (const id of AI_COMMANDS) (COMMANDS[id] as CommandDef).planned = true

const shortcuts = SHORTCUTS as ShortcutDef[]
shortcuts.splice(
  0,
  shortcuts.length,
  ...shortcuts
    .filter(({ cmd }) => !cmd || !AI_COMMANDS.includes(cmd))
    .map((row) => (row.id === 'tools-spelling' ? { ...row, win: `${row.win} / F7` } : row)),
)

/** The first statement of a message and the rest. Chinese may part them with a comma, Thai does with a space. */
const statements = (message: string) => {
  const [, first, rest] = /^(.+?)(?:(?<=[.。।])\s*|,| (?=อธิบาย|CLI))(.+)$/.exec(message)!
  return { first: first!, rest: rest! }
}

for (const strings of Object.values(appStrings)) {
  strings.appNewDocCreated = statements(strings.appNewDocCreated).first
  strings.redactDialogScope = statements(strings.redactDialogScope).rest
}
