import * as original from '../../../apps/docs/src/renderer/review-actions'
import { isViewing } from '../viewing'

export * from '../../../apps/docs/src/renderer/review-actions'

const unlessViewing =
  <Args extends unknown[]>(act: (...args: Args) => void) =>
  (...args: Args): void => {
    if (!isViewing()) act(...args)
  }

export const submitNote = unlessViewing(original.submitNote)
export const deleteNote = unlessViewing(original.deleteNote)
export const convertNotes = unlessViewing(original.convertNotes)
export const submitNewComment = unlessViewing(original.submitNewComment)
export const addCommentAt = unlessViewing(original.addCommentAt)
export const replyToComment = unlessViewing(original.replyToComment)
export const editComment = unlessViewing(original.editComment)
export const resolveComment = unlessViewing(original.resolveComment)
export const deleteComment = unlessViewing(original.deleteComment)
export const deleteCommentAtCaret = unlessViewing(original.deleteCommentAtCaret)
export const deleteAllComments = unlessViewing(original.deleteAllComments)
export const handleRevision = unlessViewing(original.handleRevision)
export const handleRevisionRange = unlessViewing(original.handleRevisionRange)
export const handleRevisionRanges = unlessViewing(original.handleRevisionRanges)
export const addInk = unlessViewing(original.addInk)
export const removeInks = unlessViewing(original.removeInks)
export const clearInks = unlessViewing(original.clearInks)
