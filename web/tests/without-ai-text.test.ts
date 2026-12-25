import { expect, test } from 'vitest'
import '../apps/docs-without-ai'
import '../apps/sheets-without-ai'
import '../apps/slides-without-ai'
import { appStrings as docs } from '../../apps/docs/src/renderer/i18n/strings-app'
import { appStrings as sheets } from '../../apps/sheets/src/renderer/i18n/strings-app'
import { appStrings as slides } from '../../apps/slides/src/renderer/i18n/strings-app'

const AI = /AI|IA|KI|ИИ|الذكاء/

test('no language speaks of an assistant when a document is new', () => {
  expect(docs.en.appNewDocCreated).toBe('Blank document created.')
  for (const { appNewDocCreated } of Object.values(docs)) expect(appNewDocCreated).not.toMatch(AI)
})

test.each(Object.entries({ docs, sheets, slides }))(
  'no language of %s speaks of an assistant when a selection is hidden',
  (_, strings) => {
    expect(strings.en.redactDialogScope).toMatch(/^The CLI, MCP tools .* still see these words\.$/)
    for (const { redactDialogScope } of Object.values(strings))
      expect(redactDialogScope).toMatch(/^.{0,15}(CLI|命令).*MCP/)
  },
)

test('no language of a workbook that is ready speaks of an assistant', () => {
  for (const { appReadyInitial } of Object.values(sheets)) expect(appReadyInitial).not.toMatch(AI)
})
