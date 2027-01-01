import { mkdtemp, readFile, rm } from 'node:fs/promises'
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

test('each editor has a command to read, change, undo, tell the selection, go somewhere and save', () => {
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
    [
      'get_pdf_overview',
      'read_pages',
      'search_text',
      'find_sensitive_info',
      'goto_page',
      'markup_text',
      'read_annotations',
      'add_note',
      'reply_note',
      'edit_note',
      'delete_markup',
      'delete_note',
      'edit_text',
      'edit_block',
      'move_text_block',
      'insert_text',
      'add_form_mark',
      'list_inserted_text',
      'edit_inserted_text',
      'move_inserted_text',
      'delete_inserted_text',
      'list_page_images',
      'insert_image',
      'transform_image',
      'rotate_image',
      'replace_image',
      'flip_image',
      'set_image_opacity',
      'crop_image',
      'remove_image_background',
      'delete_image',
      'list_form_fields',
      'apply_pdf_ops',
      'insert_blank_page',
      'set_page_size',
      'crop_pages',
      'extract_pages',
      'split_pdf',
      'split_pages',
      'merge_pages',
      'replace_pages',
      'get_outline',
      'set_watermark',
      'set_header_footer',
      'undo_pdf',
      'get_pdf_selection',
      'save_pdf',
    ],
  ])
})

test('no command of the PDF editor speaks of what only the desktop or its AI has', () => {
  const told = JSON.stringify(agentTools.pdf)
  for (const other of [
    /\bapply_ops\b/,
    /image_search|generate_image|create_document/,
    /on disk|new tab|default save folder|confirm in a card/,
  ])
    expect(told).not.toMatch(other)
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

test('each answer for a desktop that is told in other words is still in GenOffice', async () => {
  const { TOLD_FOR_A_DESKTOP } = await import('../apps/pdf-agent-answers')
  const code = await readFile(
    new URL('../../apps/pdf/src/renderer/ai/tools.ts', import.meta.url),
    'utf8',
  )
  const answers = code.replace(/\$\{[^{}]*\}/g, '/value')
  for (const [original] of TOLD_FOR_A_DESKTOP) expect(answers).toMatch(original)
})
