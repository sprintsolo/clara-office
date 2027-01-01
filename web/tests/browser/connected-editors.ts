import { writeFileSync } from 'node:fs'
import { expect, test as base, type Page } from '@playwright/test'
import type { OfficeEditor } from './application'
import { connectedButton, startAgent, type Agent } from './connected-agent'
import { open, sample } from './editor'

export const test = base.extend<{ agent: Agent }>({
  agent: async ({ baseURL }, use) => {
    const agent = await startAgent(baseURL!)
    await use(agent)
    await agent.close()
  },
})

export const BY_AGENT = 'written by the agent'

type Command = [name: string, input: object]
export interface Editor {
  page: 'docs' | 'sheets' | 'slides'
  sample: string
  firstWords: string
  read: Command
  selection: string
  change(agent: Agent, document: string, text: string): Promise<Command>
  undo: string
  save: string
  changedParts: string[]
  isReady(page: Page): Promise<void>
  show(agent: Agent, document: string, page: Page): Promise<void>
}
export const EDITORS: Record<OfficeEditor, Editor> = {
  word: {
    page: 'docs',
    sample: 'report.docx',
    firstWords: '물류 운영 보고서',
    read: ['read_document', {}],
    selection: 'get_document_selection',
    change: async (_agent, document, text) => [
      'insert_content',
      { document, html: `<p>${text}</p>`, afterBlockIndex: 11 },
    ],
    undo: 'undo_document',
    save: 'save_document',
    changedParts: ['docProps/core.xml', 'word/document.xml'],
    isReady: (page) =>
      expect(page.locator('.doc-page p', { hasText: '물류 운영 보고서' }).first()).toBeVisible({
        timeout: 30_000,
      }),
    async show(agent, document, page) {
      const place = page.locator('.doc-page > *').filter({ hasText: '2.3 센터별 비교' }).first()
      await expect(place).not.toBeInViewport()
      await agent.ok('go_to_block', { document, block: 16 })
      await expect(place).toBeInViewport()
    },
  },
  excel: {
    page: 'sheets',
    sample: 'sales.xlsx',
    firstWords: '동부',
    read: ['read_sheet', { addresses: ['A1', 'B2', 'B4', 'H20'] }],
    selection: 'get_sheet_selection',
    change: async (_agent, document, value) => [
      'apply_sheet_ops',
      { document, ops: [{ op: 'set_cell', sheet: '매출', address: 'H20', value }] },
    ],
    undo: 'undo_sheet',
    save: 'save_sheet',
    changedParts: ['xl/worksheets/sheet1.xml'],
    async isReady(page) {
      await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
        timeout: 30_000,
      })
      await expect(page.locator('#__editor___INTERNAL_EDITOR__DOCS_NORMAL')).toBeFocused()
    },
    async show(agent, document) {
      await agent.ok('go_to_range', { document, range: '요약!A2:B4' })
      const selected = await agent.ok('get_sheet_selection', { document })
      expect(JSON.parse(selected)).toMatchObject({ sheet: '요약', range: 'A2:B4' })
    },
  },
  powerpoint: {
    page: 'slides',
    sample: 'plan.pptx',
    firstWords: '사업 계획',
    read: ['read_deck', {}],
    selection: 'get_deck_selection',
    async change(agent, document, text) {
      const { slides } = JSON.parse(await agent.ok('read_deck', { document })) as {
        slides: { elements: { id: string }[] }[]
      }
      const target = { slide: 0, el: slides[0]!.elements[1]!.id }
      const ops = [{ op: 'setText', target, paragraphs: [{ runs: [{ text }] }] }]
      return ['apply_slide_ops', { document, ops }]
    },
    undo: 'undo_deck',
    save: 'save_deck',
    changedParts: ['ppt/slides/slide1.xml'],
    isReady: (page) =>
      expect(page.locator('.thumb').first()).toBeVisible({
        timeout: 30_000,
      }),
    async show(agent, document) {
      await agent.ok('go_to_slide', { document, slide: 2 })
      const selected = await agent.ok('get_deck_selection', { document })
      expect(JSON.parse(selected)).toMatchObject({ slide: 2 })
    },
  },
}

export async function openIn(
  page: Page,
  { page: editor, sample: file, isReady }: Editor,
  name = file,
) {
  await open(page, editor, name, sample(file))
  await isReady(page)
}
export const read = (agent: Agent, document: string, { read: [name, input] }: Editor) =>
  agent.ok(name, { document, ...input })
export const change = async (agent: Agent, document: string, editor: Editor, text: string) =>
  agent.ok(...(await editor.change(agent, document, text)))

export function put(name: string, bytes: Buffer): string {
  const path = test.info().outputPath(name)
  writeFileSync(path, bytes)
  return path
}

export async function expectEnded(page: Page, agent: Agent, document: string) {
  await expect(connectedButton(page)).toHaveCount(0)
  await expect.poll(agent.list).toEqual([])
  const { refused, text } = await agent.call('read_document', { document })
  expect(refused).toBe(true)
  expect(text).toContain('There is no connected document')
}
