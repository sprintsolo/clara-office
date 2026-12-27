import { unreadFiles } from '../runtime/host'
import { basename, extname } from '../runtime/node/path'
import { reportOpenFailure } from '../runtime/open-files'
import { LARGEST_FILE, REASONS, reasonOf, refusalsIn, type Editor } from './refusals'

export function filesOf(editor: Editor, extensions: readonly string[]) {
  const sentences = refusalsIn(editor)
  const isOwn = (path: string) => extensions.includes(extname(path).slice(1).toLowerCase())
  const refuse = (path: string, reason: 'otherKind' | ReturnType<typeof reasonOf>) =>
    reportOpenFailure({
      reason: REASONS[reason],
      file: basename(path),
      title: sentences.title,
      detail: sentences[reason],
    })
  const refuseUnread = (path: string): boolean => {
    const unread = unreadFiles.get(path)
    if (unread) refuse(path, unread.size > LARGEST_FILE ? 'tooLarge' : 'unreadable')
    return unread !== undefined
  }
  return {
    isOwn,
    get leftOut() {
      return sentences.leftOut
    },
    get notHere() {
      return sentences.notHere
    },
    refuseUnread,
    refuseBecauseOf(path: string, error: unknown) {
      console.error(error)
      if (!refuseUnread(path)) refuse(path, reasonOf(error))
    },
    acceptOrRefuse(path: string): boolean {
      if (isOwn(path)) return !refuseUnread(path)
      refuse(path, 'otherKind')
      return false
    },
    sayNotSaved: (path: string) =>
      reportOpenFailure({ file: basename(path), ...sentences.notSaved }),
  }
}
