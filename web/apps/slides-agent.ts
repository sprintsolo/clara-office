import { createSlidesControl } from '../../apps/shell/src/main/mcp/slides-bridge'
import {
  sessions,
  type HistorySnapshot,
  type Session,
} from '../../apps/slides/src/main/session-state'
import type { SlidesTxnRequest } from '../../apps/shell/src/main/mcp/tools/slides-tools'
import { askPageForAgent } from '../runtime/agent-in-page'
import { invoke, WebContents } from '../runtime/electron-main'
import { basename } from '../runtime/node/path'
import { unavailable } from '../runtime/unavailable'
import { powerPointTools } from './agent-tools/powerpoint'
import { namesThatWorkWhileViewing, runTool } from './agent-tools/tool'
import { slidesAsAgentSees, whyOpsAreRefused } from './slides-hidden-elements'

const USER_IS_EDITING =
  'the user is typing, dragging or editing the slide master, and this command could lose what they do. Retry in a moment.'
const USER_IS_HIDING =
  'the user is hiding text in the text box they have open. Read the presentation again in a moment.'
const NOTHING_OF_YOURS =
  'there is no change of yours to undo: you made none, it was undone already, or the presentation was opened again'
const USER_EDITED_SINCE =
  'the user has edited since your last change, and undoing would take that back too. Nothing was undone. ' +
  'Read the presentation again and correct your change with another one.'

const bridge = createSlidesControl({ openBlankTab: unavailable('openBlankTab') })

function sessionOf(webContentsId: number): Session {
  const session = sessions.get(webContentsId)
  if (!session) throw new Error('the presentation is still being read: retry in a moment')
  return session
}

interface OpenText {
  isOpen: boolean
  hides: boolean
}
const openText = () => askPageForAgent('openText') as Promise<OpenText>
async function sessionToEdit(webContentsId: number): Promise<Session> {
  const { isOpen } = await openText()
  const session = sessionOf(webContentsId)
  if (isOpen || session.transformPreview || session.masterEdit) throw new Error(USER_IS_EDITING)
  return session
}

async function readDeck(webContentsId: number): Promise<unknown> {
  if ((await openText()).hides) throw new Error(USER_IS_HIDING)
  const session = sessionOf(webContentsId)
  const { opened } = session
  const slides = slidesAsAgentSees(opened.deck.slides)
  const copyForAgent = -webContentsId
  sessions.set(copyForAgent, {
    ...session,
    opened: { ...opened, deck: { ...opened.deck, slides } },
  })
  try {
    return await bridge.readDeck(copyForAgent)
  } finally {
    sessions.delete(copyForAgent)
  }
}

const stepsOfAgent = new WeakSet<HistorySnapshot>()

async function applyOps(webContentsId: number, request: SlidesTxnRequest): Promise<unknown> {
  const session = await sessionToEdit(webContentsId)
  const reason = whyOpsAreRefused(request.ops, session.opened.deck.slides)
  if (reason) throw new Error(reason)
  const before = session.undoStack.at(-1)
  const result = await bridge.runTxn(webContentsId, request)
  const step = session.undoStack.at(-1)
  if (step && step !== before) stepsOfAgent.add(step)
  return result
}

async function undo(webContentsId: number): Promise<unknown> {
  const session = await sessionToEdit(webContentsId)
  const latest = session.undoStack.at(-1)
  if (!latest || !stepsOfAgent.has(latest))
    throw new Error(
      session.undoStack.some((step) => stepsOfAgent.has(step))
        ? USER_EDITED_SINCE
        : NOTHING_OF_YOURS,
    )
  const view = WebContents.fromId(webContentsId)!
  const slides = await invoke(view, 'slides:undo', [])
  stepsOfAgent.delete(latest)
  const { cx, cy } = session.opened.deck.size
  view.send('slides:deck-changed', { slides, size: { cx, cy } })
  return { undone: true }
}

async function save(webContentsId: number): Promise<unknown> {
  const { path } = await sessionToEdit(webContentsId)
  if (!path) throw new Error('the presentation has no name yet: ask the user to save it first')
  const outcome = (await invoke(WebContents.fromId(webContentsId)!, 'slides:save', [])) as {
    ok: boolean
    error?: string
  }
  if (!outcome.ok) throw new Error(outcome.error ?? 'the presentation could not be saved')
  return { ok: true, path: basename(path) }
}

const toolsFor = (webContentsId: number) =>
  powerPointTools({
    readDeck: () => readDeck(webContentsId),
    applyOps: (request) => applyOps(webContentsId, request),
    undo: () => undo(webContentsId),
    inPage: askPageForAgent,
    save: () => save(webContentsId),
  })
export const commandsThatRead = namesThatWorkWhileViewing(toolsFor(0))
export const runAgentCommand = (
  webContentsId: number,
  command: string,
  input: unknown,
): Promise<unknown> => runTool(toolsFor(webContentsId), command, input)
