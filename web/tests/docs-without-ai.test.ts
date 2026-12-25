import { expect, test } from 'vitest'
import '../apps/docs-without-ai'
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'

test('the message about a new document speaks of no assistant in any language', () => {
  const messages = Object.values(appStrings).map((strings) => strings.appNewDocCreated)
  expect(messages).toContain('Blank document created.')
  expect(messages.filter((text) => !text || /AI|IA|KI|ИИ|الذكاء/.test(text))).toEqual([])
})
