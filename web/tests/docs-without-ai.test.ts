import { expect, test } from 'vitest'
import '../apps/docs-without-ai'
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'

test('no language speaks of an assistant when a document is new or a selection is hidden', () => {
  expect(appStrings.en.appNewDocCreated).toBe('Blank document created.')
  expect(appStrings.en.redactDialogScope).toMatch(/^The CLI, MCP tools .* still see these words\.$/)
  for (const { appNewDocCreated, redactDialogScope } of Object.values(appStrings)) {
    expect(appNewDocCreated).not.toMatch(/AI|IA|KI|ИИ|الذكاء/)
    expect(redactDialogScope).toMatch(/^.{0,15}(CLI|命令).*MCP/)
  }
})
