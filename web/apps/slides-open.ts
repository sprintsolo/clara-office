import { sharedPathGrants } from '@genoffice/electron-utils'
import { markMetaDirty, sessions } from '../../apps/slides/src/main/session-state'
import { FIT_WIDTH } from '../../apps/slides/src/renderer/app-constants'
import { OPENABLE_DECK_EXTENSIONS } from '../../apps/slides/src/shared/deck-open-formats'
import type { AddMediaBytesOp, OpenResult } from '../../apps/slides/src/shared/ipc'
import { dialog, wrapHandler, type Handler, type WebContents } from '../runtime/electron-main'
import { basename } from '../runtime/node/path'
import {
  discard,
  keepConvertedCopy,
  oneAtATime,
  openDroppedFiles,
  reportOpenFailure,
  untilSavesEnd,
  type OpenEvent,
} from '../runtime/open-files'
import { filesOf } from './office-open'

type Opened = Promise<OpenResult | null>
type OpenPath = (event: OpenEvent, path: string, fitWidthPx: number) => Opened
type OpenDeck = (event: OpenEvent, fitWidthPx: number) => Opened

const decks = filesOf('PowerPoint', OPENABLE_DECK_EXTENSIONS)

let opening: string | null = null
const { showMessageBox } = dialog
/** GenOffice tells the user why it refuses a deck, and then answers the page as if the user had cancelled. */
dialog.showMessageBox = async (...args) => {
  const refusal = args.at(-1) as { message: string; detail?: string; buttons?: string[] }
  if (opening === null || (refusal.buttons?.length ?? 0) > 1) return showMessageBox(...args)
  reportOpenFailure({
    file: basename(opening),
    title: refusal.message,
    detail: refusal.detail ?? '',
  })
  return { response: 0, checkboxChecked: false }
}

async function openOrSayWhyNot({ sender }: OpenEvent, path: string, open: () => Opened): Opened {
  opening = path
  try {
    const { opened } = await keepConvertedCopy(path, '.pptx', open)
    const isConverted = opened !== null && opened.path !== path
    if (isConverted) {
      markMetaDirty(sessions.get(sender.id)!)
      sender.send('slides:renamed', opened.path)
    }
    if (!opened || isConverted) discard(path)
    return opened
  } catch (error) {
    decks.refuseBecauseOf(path, error)
    return null
  } finally {
    opening = null
  }
}

export function openDecks(
  initial: string | null,
  mayReplace: (view: WebContents) => Promise<boolean>,
): void {
  let openPath: OpenPath
  const openDeck: OpenPath = oneAtATime(async (event, path, fitWidthPx) => {
    if (!decks.wasRead(path)) return null
    await untilSavesEnd()
    if (!(await mayReplace(event.sender))) {
      discard(path)
      return null
    }
    await untilSavesEnd()
    sharedPathGrants().grant(event.sender.id, [path])
    return openOrSayWhyNot(event, path, () => openPath(event, path, fitWidthPx))
  })

  wrapHandler('slides:open-path', (open) => {
    openPath = open as OpenPath
    return openDeck as Handler
  })
  wrapHandler('slides:open', () => {
    const pickAndOpen: OpenDeck = async (event, fitWidthPx) => {
      const { filePaths } = await dialog.showOpenDialog({
        filters: [{ name: 'PowerPoint', extensions: OPENABLE_DECK_EXTENSIONS }],
      })
      return filePaths[0] ? openDeck(event, filePaths[0], fitWidthPx) : null
    }
    return pickAndOpen as Handler
  })
  if (initial !== null)
    wrapHandler('slides:consume-pending-open', (open) => {
      const openInitial: OpenDeck = (event, fitWidthPx) =>
        openOrSayWhyNot(event, initial, () => (open as OpenDeck)(event, fitWidthPx))
      return openInitial as Handler
    })
  openDroppedFiles(
    decks.isOwn,
    async (event, path) => {
      const opened = await openDeck(event, path, FIT_WIDTH)
      if (opened) event.sender.send('slides:opened', opened)
    },
    decks.onlyOneOpened,
  )

  wrapHandler('slides:add-media-bytes', (add) => async (event, op) => {
    const { path } = op as Extract<AddMediaBytesOp, { path: string }>
    if (!path) return add(event, op)
    try {
      const added = await add(event, op)
      if (!added) throw new Error(`${basename(path)} was not inserted`)
      discard(path)
      return added
    } catch (error) {
      decks.refuseBecauseOf(path, error)
      return null
    }
  })
}
