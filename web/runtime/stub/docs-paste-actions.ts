import * as original from '../../../apps/docs/src/renderer/editor/paste-actions'
import { forWord } from '../../apps/docs-clipboard'
import { mayReadUnasked, readClipboard, sayIfPicturesAreLeftOut } from '../clipboard'

export * from '../../../apps/docs/src/renderer/editor/paste-actions'

export const pastePayload: typeof original.pastePayload = (editor, payload, mode) => {
  if (mode === 'text') return original.pastePayload(editor, payload, mode)
  sayIfPicturesAreLeftOut(payload)
  return original.pastePayload(editor, forWord(payload), mode)
}
export const pasteFromClipboard: typeof original.pasteFromClipboard = async (editor, mode) =>
  pastePayload(editor, await original.readClipboardPayload(), mode)

export const readClipboardPicture: typeof original.readClipboardPicture = async () => {
  const contents = await readClipboard()
  if (!contents) return null
  sayIfPicturesAreLeftOut(contents)
  return original.readClipboardPicture()
}

/** The menu of a picture asks when it opens, which is no reason for the browser to ask the user. */
export const clipboardHasPicture: typeof original.clipboardHasPicture = async () =>
  (await mayReadUnasked()) ? original.clipboardHasPicture() : true
