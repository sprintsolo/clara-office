/** GenOffice refuses every edit of a deck that is open read-only, except where it does not ask whether the deck is. */
import { sessions, type Session } from '../../apps/slides/src/main/session-state'
import { invoke, WebContents, wrapHandler, wrapHandlers } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'

const CHANGE_WITHOUT_ASKING = [
  'slides:undo',
  'slides:redo',
  'slides:ai-snapshot-restore',
  'slides:repaste-slide',
  'slides:master-edit-transform',
]
const SET_READ_ONLY = 'slides:set-read-only'

let byApplication = false
/** GenOffice lets a reader move the guides and writes them into the deck when it can be edited again. */
let guidesBefore: Session['view']

export function keepDeckAsItIsWhileViewing(): void {
  wrapHandlers(
    (channel) => channel.startsWith('slides:'),
    (_channel, handler) =>
      (...args) => {
        if (isViewing()) for (const session of sessions.values()) session.readOnly = true
        return handler(...args)
      },
  )
  for (const channel of CHANGE_WITHOUT_ASKING)
    wrapHandler(
      channel,
      (change) =>
        (...args) =>
          isViewing() ? null : change(...args),
    )
  wrapHandler(SET_READ_ONLY, (set) => (...args) => {
    if (!isViewing() || byApplication) return set(...args)
  })
  wrapHandler('slides:get-read-only', (get) => (...args) => ({
    ...(get(...args) as object),
    ...(isViewing() && { asked: true }),
  }))
}

async function dropUnfinishedDrag(view: WebContents, session: Session): Promise<void> {
  if (!session.transformPreview) return
  await invoke(view, 'slides:cancel-transform-preview', [{ slideIndex: 0 }])
  if (session.masterEdit) await invoke(view, 'slides:master-open', [session.masterEdit.partPath])
}

export async function setViewing(id: number, viewing: boolean): Promise<void> {
  const view = WebContents.fromId(id)!
  const session = sessions.get(id)
  if (!session) return
  if (viewing) {
    guidesBefore = session.view
    await dropUnfinishedDrag(view, session)
  } else session.view = undefined
  byApplication = true
  try {
    await invoke(view, SET_READ_ONLY, [viewing])
  } finally {
    byApplication = false
  }
  if (!viewing) session.view = guidesBefore
  view.send('slides:read-only', viewing)
}
