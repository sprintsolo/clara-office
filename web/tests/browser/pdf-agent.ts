import { expect, type FrameLocator, type Page } from '@playwright/test'
import type { EditorSettings } from '../../embed/embed'
import { embed, visit } from './application'

export const ask = (page: Page, name: string, input?: object) =>
  page.evaluate(([name, input]) => window.editor.runAgentCommand(name, input), [
    name,
    input,
  ] as const) as Promise<Record<string, unknown>>
export const told = async (page: Page, name: string, input?: object) =>
  String((await ask(page, name, input)).output)
export const refusal = (page: Page, name: string, input?: object) =>
  ask(page, name, input).then(
    () => 'not refused',
    (error: Error) => error.message,
  )

export async function openForAgent(
  page: Page,
  baseURL: string,
  document: { name: string; bytes: Buffer },
  settings: Partial<EditorSettings> = {},
): Promise<FrameLocator> {
  await visit(page)
  const frame = await embed(page, baseURL, 'pdf', document, {
    agents: true,
    language: 'en',
    ...settings,
  })
  return frame
}

export const everythingRead = async (page: Page, pages: number) =>
  Promise.all([
    told(page, 'read_pages', { start: 1, end: pages }),
    told(page, 'read_annotations'),
    told(page, 'list_form_fields'),
    told(page, 'list_page_images'),
    told(page, 'list_inserted_text'),
    told(page, 'get_outline'),
  ])

export const question = (frame: FrameLocator) => frame.locator('.co-dialog')
export async function whileAsked<T>(
  frame: FrameLocator,
  answer: 'Confirm' | 'Cancel',
  run: Promise<T>,
): Promise<T> {
  await expect(question(frame)).toContainText('An agent asks for this.')
  await question(frame).getByRole('button', { name: answer }).click()
  return run
}
