import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { expectTheRestAsItWas, mixedEdits } from './documents'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const FOLDERS = [
  'apps/docs/tests/fixtures',
  'apps/docs/tests/pagination-corpus',
  'apps/shell/build/shell-new',
  'e2e/assets',
  'fixtures/generated',
  'packages/docx-engine/tests/fixtures/truths',
  'web/tests/samples',
]
const documents = FOLDERS.flatMap((folder) =>
  readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.docx'))
    .map((name) => join(root, folder, name)),
)

describe('the check is silent on edits of every document of the repository', () => {
  test('of which there are more than 200', () => {
    expect(documents.length).toBeGreaterThan(200)
  })

  test.each(documents.map((path) => [relative(root, path), path]))('%s', async (_, path) => {
    const source = new Uint8Array(readFileSync(path))
    const answer = await edit(source, mixedEdits(documentIn(await read(source))))
    await expectTheRestAsItWas(source, answer)
  })
})
