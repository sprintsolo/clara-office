import { unreadFiles } from '../runtime/host'
import { basename, extname } from '../runtime/node/path'
import { discard, reportOpenFailure } from '../runtime/open-files'
import { reasonOf, refusalsIn, type Editor } from './refusals'

const LARGEST_FILE = 512 * 1024 * 1024
const whyUnread = ({ size }: File) => (size > LARGEST_FILE ? 'tooLarge' : 'unreadable')

export function filesOf(editor: Editor, extensions: readonly string[]) {
  const sentences = refusalsIn(editor)
  const isOwn = (path: string) => extensions.includes(extname(path).slice(1).toLowerCase())
  const refuse = (path: string, reason: 'otherKind' | 'tooLarge' | 'unreadable') => {
    reportOpenFailure({ file: basename(path), title: sentences.title, detail: sentences[reason] })
    discard(path)
  }
  return {
    isOwn,
    onlyOneOpened: sentences.onlyOneOpened,
    refuseBecauseOf(path: string, error: unknown) {
      console.error(error)
      const unread = unreadFiles.get(path)
      refuse(path, unread ? whyUnread(unread) : reasonOf(error))
    },
    wasRead(path: string): boolean {
      const unread = unreadFiles.get(path)
      if (!isOwn(path)) refuse(path, 'otherKind')
      else if (unread) refuse(path, whyUnread(unread))
      else return true
      return false
    },
  }
}
