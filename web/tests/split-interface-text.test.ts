import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { editorStrings } from '../../apps/docs/src/renderer/i18n/strings-editor'
import { tableStrings } from '../../apps/docs/src/renderer/i18n/strings-table'
import { splitInterfaceText } from '../split-interface-text'

const inRepo = (path: string) => resolve(import.meta.dirname, '../..', path)
type Hooks = {
  load(id: string): Promise<string>
  transform(code: string, id: string): Promise<{ code: string }>
  renderStart(this: { error(message: string): never }): void
}
const pageOf = (...files: string[]) =>
  splitInterfaceText({ page: files.map(inRepo), worker: [] }).page() as unknown as Hooks
const textIn = async (plugin: Hooks, lang: string) =>
  JSON.parse((await plugin.load(`interface-text:${lang}`)).replace('export default ', ''))
const others = LANGS.filter((lang) => lang !== 'zh' && lang !== 'en')

test('the file of a language holds all of its text, wherever GenOffice wrote it', async () => {
  const plugin = pageOf(
    ...['app', 'editor', 'table'].map((name) => `apps/docs/src/renderer/i18n/strings-${name}.ts`),
  )
  for (const lang of others)
    expect(await textIn(plugin, lang)).toEqual([
      appStrings[lang],
      editorStrings[lang],
      tableStrings[lang],
    ])
})

test('no text of the main process is missing in any language', async () => {
  const plugin = pageOf('apps/docs/src/main/docs-main.ts')
  const [korean] = await textIn(plugin, 'ko')
  expect(korean.closeUnsavedMsg).toBe('이 문서에 저장하지 않은 변경 사항이 있습니다.')
  for (const lang of others) {
    const [text] = await textIn(plugin, lang)
    expect(Object.keys(text).sort()).toEqual(Object.keys(korean).sort())
    expect(Object.values(text)).not.toContain('')
  }
})

test('the build stops when a table is gone, or is no longer used', async () => {
  const noTable = pageOf('packages/electron-utils/src/font-catalog.ts')
  await expect(textIn(noTable, 'ko')).rejects.toThrow('0 tables')

  const file = 'packages/ui/src/strings-image-viewer.ts'
  const plugin = pageOf(file)
  const build = {
    error(message: string): never {
      throw new Error(message)
    },
  }
  expect(() => plugin.renderStart.call(build)).toThrow(file)
  await plugin.transform('', inRepo(file))
  expect(() => plugin.renderStart.call(build)).not.toThrow()
})
