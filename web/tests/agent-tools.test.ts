import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { writeAgentTools } from '../scripts/agent-tools.mjs'

interface Definition {
  name: string
  description: string
  inputSchema: { type: string; additionalProperties: boolean; properties: Record<string, object> }
}
let folder: string
let agentTools: Record<'word' | 'excel' | 'powerpoint' | 'pdf', Definition[]>
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'agent-tools-'))
  await writeAgentTools(folder)
  const file = pathToFileURL(join(folder, 'agent-tools.js')).href
  ;({ agentTools } = (await import(/* @vite-ignore */ file)) as { agentTools: typeof agentTools })
})
afterAll(() => rm(folder, { recursive: true }))

test('each editor but PDF has a command to read, change, undo, tell the selection, go somewhere and save', () => {
  const names = Object.values(agentTools).map((tools) => tools.map(({ name }) => name))
  expect(names).toEqual([
    [
      'read_document',
      'read_blocks',
      'insert_content',
      'replace_blocks',
      'apply_ops',
      'insert_picture',
      'insert_picture_at_selection',
      'undo_document',
      'get_document_selection',
      'go_to_block',
      'save_document',
    ],
    [
      'read_sheet',
      'apply_sheet_ops',
      'undo_sheet',
      'get_sheet_selection',
      'go_to_range',
      'save_sheet',
    ],
    ['read_deck', 'apply_slide_ops', 'undo_deck', 'get_deck_selection', 'go_to_slide', 'save_deck'],
    [],
  ])
})

test('the commands of the editors fit in one list of tools', () => {
  const all = Object.values(agentTools).flat()
  expect(new Set(all.map(({ name }) => name)).size).toBe(all.length)
  for (const { name, description, inputSchema } of all) {
    expect(name).toMatch(/^[a-z_]{1,64}$/)
    expect(description.length).toBeGreaterThan(20)
    expect(inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
    expect(inputSchema.properties).not.toHaveProperty('document')
  }
  expect(JSON.parse(JSON.stringify(agentTools))).toEqual(agentTools)
})
