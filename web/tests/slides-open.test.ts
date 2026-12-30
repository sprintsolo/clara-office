import { expect, test, vi } from 'vitest'
import type { Session } from '../../apps/slides/src/main/session-state'
import { FINISH_TYPING, TYPING_FINISHED } from '../apps/slides-page-channels'

vi.mock('node:fs', () => import('../runtime/node/fs'))
vi.mock('electron', () => import('../runtime/electron-main'))
vi.mock('../../apps/slides/src/main/slides-main', () => ({ slidesIsDirty: () => false }))
vi.mock('../../apps/slides/src/main/shaped-metrics', () => ({}))
vi.mock('../runtime/agent-in-page', () => ({
  askPageForAgent: async () => ({ isOpen: false, hides: false }),
}))
Object.assign(globalThis, { self: { name: 'other en', postMessage() {}, addEventListener() {} } })

const { ipcMain, invoke, WebContents } = await import('../runtime/electron-main')
const { sessions } = await import('../../apps/slides/src/main/session-state')
const { openDecks } = await import('../apps/slides-open')
const { runAgentCommand } = await import('../apps/slides-agent')

const deckAt = (path: string) =>
  ({
    path,
    opened: { deck: { slides: [], size: { cx: 9_144_000, cy: 6_858_000 } } },
    undoStack: [],
    redoStack: [],
  }) as unknown as Session

test('a deck that GenOffice takes long to open is not lost when an agent reads the present one', async () => {
  let goOn = () => {}
  let hasBegun = () => {}
  const begun = new Promise<void>((resolve) => (hasBegun = resolve))
  const opening = new Promise<void>((resolve) => (goOn = resolve))
  for (const channel of ['open', 'is-dirty', 'new-blank', 'new-from-template', 'add-media-bytes'])
    ipcMain.handle(`slides:${channel}`, async () => null)
  ipcMain.handle('slides:open-path', async (event: unknown, path: string) => {
    sessions.set((event as { sender: { id: number } }).sender.id, deckAt(path))
    hasBegun()
    await opening
    return { path, slides: [] }
  })
  const view = new WebContents()
  view.send = (channel: string) =>
    void (channel === FINISH_TYPING && queueMicrotask(() => ipcMain.emit(TYPING_FINISHED)))
  sessions.set(view.id, deckAt('/work/present.pptx'))
  openDecks(null, async () => true)

  const opened = invoke(view, 'slides:open-path', ['/work/next.pptx', 960])
  await begun
  await runAgentCommand(view.id, 'read_deck', {})
  goOn()
  expect(await opened).toMatchObject({ path: '/work/next.pptx' })
  expect(sessions.get(view.id)!.path).toBe('/work/next.pptx')
})
