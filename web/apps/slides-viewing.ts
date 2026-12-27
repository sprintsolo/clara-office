/** GenOffice refuses every edit of a deck that is open read-only, except those that go back to an earlier state. */
import { sessions, type Session } from '../../apps/slides/src/main/session-state'
import { invoke, WebContents, wrapHandler, wrapHandlers } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'

const GO_BACK = ['slides:undo', 'slides:redo', 'slides:ai-snapshot-restore', 'slides:repaste-slide']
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
  for (const channel of GO_BACK)
    wrapHandler(
      channel,
      (goBack) =>
        (...args) =>
          isViewing() ? null : goBack(...args),
    )
  wrapHandler(SET_READ_ONLY, (set) => (...args) => {
    if (!isViewing() || byApplication) return set(...args)
  })
  wrapHandler('slides:get-read-only', (get) => (...args) => ({
    ...(get(...args) as object),
    ...(isViewing() && { asked: true }),
  }))
}

export async function setViewing(id: number, viewing: boolean): Promise<void> {
  const view = WebContents.fromId(id)!
  const session = sessions.get(id)
  if (!session) return
  if (viewing) guidesBefore = session.view
  else session.view = guidesBefore
  byApplication = true
  try {
    await invoke(view, SET_READ_ONLY, [viewing])
  } finally {
    byApplication = false
  }
  view.send('slides:read-only', viewing)
}
