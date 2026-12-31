import {
  markMetaDirty,
  sessions,
  type HistorySnapshot,
  type Session,
} from '../../apps/slides/src/main/session-state'
import { wrapHandler } from '../runtime/electron-main'
import type { OpenEvent } from '../runtime/open-files'

const stepsOf = (session: Session): HistorySnapshot[] => [
  ...session.undoStack,
  ...session.redoStack,
  ...(session.previewRedo ?? []),
  ...(session.historyBatch ? [session.historyBatch.before] : []),
]

/**
 * GenOffice keeps with each step of the history whether the deck had edits then, and an undo brings that back. A save
 * makes the older steps differ from the file, so they count as edited. The deck does too when an undo during the save
 * put other slides in it.
 */
export function countUndoOfStoredEditsAsUnsaved(): void {
  for (const channel of ['slides:save', 'slides:save-as'])
    wrapHandler(channel, (save) => async (event, ...args) => {
      const session = sessions.get((event as OpenEvent).sender.id)
      if (!session) return save(event, ...args)
      const { slides } = session.opened.deck
      let steps = stepsOf(session)
      const outcome = (await save(event, ...args)) as { ok: boolean }
      if (!outcome.ok) return outcome
      const wereSlidesReplaced = session.opened.deck.slides !== slides
      if (wereSlidesReplaced) {
        markMetaDirty(session)
        steps = stepsOf(session)
      }
      for (const step of steps) step.metaDirty = true
      return outcome
    })
}
