import { sharedPathGrants } from '@genoffice/electron-utils'
import {
  markMetaDirty,
  scheduleHistoryNotify,
  sessions,
} from '../../apps/slides/src/main/session-state'
import { tm } from '../../apps/slides/src/main/i18n-main'
import { slidesIsDirty } from '../../apps/slides/src/main/slides-main'
import { FIT_WIDTH } from '../../apps/slides/src/renderer/app-constants'
import { OPENABLE_DECK_EXTENSIONS } from '../../apps/slides/src/shared/deck-open-formats'
import type { AddMediaBytesOp, OpenResult } from '../../apps/slides/src/shared/ipc'
import {
  dialog,
  ipcMain,
  post,
  untilCallsInProgressEnd,
  wrapHandler,
  type Handler,
  type WebContents,
} from '../runtime/electron-main'
import {
  betweenCommandsOfAgents,
  isDocumentAt,
  isEmbedded,
  isViewing,
  replaceDocument,
  untilSavesEnd,
  wasDocumentHandedOver,
} from '../runtime/host'
import { basename } from '../runtime/node/path'
import { oneAtATime } from '../runtime/one-at-a-time'
import {
  askAboutEdits,
  discard,
  keepConvertedCopy,
  openDroppedFiles,
  reportOpenFailure,
  sleep,
  withFilePicked,
  type OpenEvent,
} from '../runtime/open-files'
import { filesOf } from './office-open'
import { DECK_REPLACED, FINISH_TYPING, IS_EDITED, TYPING_FINISHED } from './slides-page-channels'

type Opened = Promise<OpenResult | null>
type OpenPath = (event: OpenEvent, path: string, fitWidthPx: number) => Opened
type OpenDeck = (event: OpenEvent, fitWidthPx: number) => Opened

const decks = filesOf('PowerPoint', OPENABLE_DECK_EXTENSIONS)

const FAR_FROM_IDS_OF_VIEWS = -1_000_000
let opening: string | null = null
const { showMessageBox } = dialog
/** GenOffice tells the user why it refuses a deck, and then answers the page as if the user had cancelled. */
dialog.showMessageBox = async (...args) => {
  const refusal = args.at(-1) as { message: string; detail?: string; buttons?: string[] }
  const asksToConvert = refusal.buttons?.[0] === tm('odpImportConvertBtn')
  if (asksToConvert && isViewing()) return { response: 0, checkboxChecked: false }
  if (opening === null || (refusal.buttons?.length ?? 0) > 1) return showMessageBox(...args)
  reportOpenFailure({
    reason: refusal.message === tm('encryptedPptxTitle') ? 'password-protected' : 'damaged',
    file: basename(opening),
    title: refusal.message,
    detail: refusal.detail ?? '',
  })
  return { response: 0, checkboxChecked: false }
}

async function readOrSayWhyNot(path: string, open: () => Opened): Opened {
  opening = path
  try {
    const { opened } = await keepConvertedCopy(path, '.pptx', open)
    if (opened?.path !== path) discard(path)
    return opened
  } catch (error) {
    decks.refuseBecauseOf(path, error)
    discard(path)
    return null
  } finally {
    opening = null
  }
}

/**
 * The application still has the file that it gave, so a converted copy is no unsaved edit there. The Save button, which
 * asks the same question of GenOffice as AutoSave, is ready all the same.
 */
let isCopyNotStored = () => false
function countCopyAsUnsaved({ sender }: OpenEvent, path: string, { path: copy }: OpenResult): void {
  if (copy === path) return
  if (isEmbedded()) isCopyNotStored = () => !wasDocumentHandedOver()
  else markMetaDirty(sessions.get(sender.id)!)
  sender.send('slides:renamed', copy)
}
function tellEditsFromCopyNotStored(): void {
  ipcMain.handle(IS_EDITED, (event) => slidesIsDirty((event as OpenEvent).sender.id))
  wrapHandler(
    'slides:is-dirty',
    (isDirty) =>
      (...args) =>
        isCopyNotStored() || isDirty(...args),
  )
}

const FIRST_DECK = /^slides:(?:consume-pending-open|new-blank)$/
async function untilFirstDeckIsShown({ sender }: OpenEvent): Promise<void> {
  while (!sessions.has(sender.id)) await sleep(50)
  await untilCallsInProgressEnd((channel) => FIRST_DECK.test(channel))
}

function finishTyping({ sender }: OpenEvent): Promise<unknown> {
  const finished = new Promise((resolve) => ipcMain.once(TYPING_FINISHED, resolve))
  sender.send(FINISH_TYPING)
  return finished
}

async function pickTemplate(): Promise<string | undefined> {
  const { filePaths } = await dialog.showOpenDialog({
    filters: [{ name: 'PowerPoint', extensions: ['potx'] }],
  })
  return filePaths[0]
}

export function openDecks(
  initial: string | null,
  mayReplace: (view: WebContents) => Promise<boolean>,
): void {
  let openPath: OpenPath
  let lastBeside = FAR_FROM_IDS_OF_VIEWS
  tellEditsFromCopyNotStored()
  async function readBesideThePresentDeck(event: OpenEvent, path: string, fitWidthPx: number) {
    const id = --lastBeside
    const sender = Object.create(event.sender, { id: { value: id } }) as WebContents
    sharedPathGrants().grant(id, [path])
    const opened = await readOrSayWhyNot(path, () => openPath({ sender }, path, fitWidthPx))
    const session = sessions.get(id)
    sessions.delete(id)
    return opened && session ? { opened, session } : null
  }
  async function maybeReplaceWith(path: string, event: OpenEvent, replace: () => Opened): Opened {
    for (;;) {
      await untilSavesEnd()
      await finishTyping(event)
      const { mayGoOn, answer } = await askAboutEdits(() => mayReplace(event.sender))
      if (!mayGoOn) {
        if (answer === 'save') decks.sayNotSaved(path)
        return null
      }
      const replaced = await betweenCommandsOfAgents(async () => {
        if (answer !== 'discard' && slidesIsDirty(event.sender.id)) return 'edited since'
        return replace()
      })
      if (replaced !== 'edited since') return replaced
    }
  }
  async function openAnotherDeck(event: OpenEvent, path: string, fitWidthPx: number): Opened {
    const next = await readBesideThePresentDeck(event, path, fitWidthPx)
    if (!next) return null
    return maybeReplaceWith(path, event, async () => {
      sessions.set(event.sender.id, next.session)
      scheduleHistoryNotify(next.session)
      countCopyAsUnsaved(event, path, next.opened)
      replaceDocument(next.opened.path)
      return next.opened
    })
  }
  const openDeck: OpenPath = oneAtATime(async (event, path, fitWidthPx) => {
    if (!decks.acceptOrRefuse(path)) {
      discard(path)
      return null
    }
    await untilFirstDeckIsShown(event)
    const opened = await openAnotherDeck(event, path, fitWidthPx)
    if (opened) event.sender.send(DECK_REPLACED)
    return opened
  })

  wrapHandler('slides:open-path', (open) => {
    openPath = open as OpenPath
    return openDeck as Handler
  })
  wrapHandler('slides:open', () => {
    const pickAndOpen: OpenDeck = async (event, fitWidthPx) => {
      if (isEmbedded()) return null
      const { filePaths } = await dialog.showOpenDialog({
        filters: [{ name: 'PowerPoint', extensions: OPENABLE_DECK_EXTENSIONS }],
      })
      return filePaths[0] ? openDeck(event, filePaths[0], fitWidthPx) : null
    }
    return pickAndOpen as Handler
  })
  wrapHandler('slides:new-blank', (make) => async (event, ...args) => {
    const isTheGivenOne = isDocumentAt(null) && !sessions.has((event as OpenEvent).sender.id)
    const made = await make(event, ...args)
    if (!isTheGivenOne) replaceDocument(null)
    return made
  })
  wrapHandler('slides:new-from-template', (open) => {
    const make = open as (event: OpenEvent, fitWidthPx: number, fromGallery?: string) => Opened
    const maybeReplaceWithNew = (template: string, event: OpenEvent, makeNew: () => Opened) =>
      maybeReplaceWith(template, event, async () => {
        const made = await makeNew()
        if (made) replaceDocument(null)
        return made
      })
    const pickAndMake: typeof make = async (event, fitWidthPx, fromGallery) => {
      if (fromGallery !== undefined)
        return maybeReplaceWithNew(fromGallery, event, () => make(event, fitWidthPx, fromGallery))
      const picked = await pickTemplate()
      if (picked === undefined) return null
      try {
        return await maybeReplaceWithNew(picked, event, () =>
          withFilePicked(picked, () => make(event, fitWidthPx)),
        )
      } finally {
        discard(picked)
      }
    }
    return pickAndMake as Handler
  })
  if (initial !== null)
    wrapHandler('slides:consume-pending-open', (open) => {
      const openInitial: OpenDeck = async (event, fitWidthPx) => {
        const opened = await readOrSayWhyNot(initial, () => (open as OpenDeck)(event, fitWidthPx))
        if (opened?.slides.length === 0 && isEmbedded()) decks.refuseBecauseOf(initial, 'no slides')
        else if (opened) {
          countCopyAsUnsaved(event, initial, opened)
          post({ type: 'given-document-read' })
        }
        return opened
      }
      return openInitial as Handler
    })
  openDroppedFiles(
    decks.isOwn,
    async (event, path) => {
      const opened = await openDeck(event, path, FIT_WIDTH)
      if (opened) event.sender.send('slides:opened', opened)
    },
    decks,
  )

  wrapHandler('slides:add-media-bytes', (add) => async (event, op) => {
    const { path } = op as Extract<AddMediaBytesOp, { path: string }>
    if (!path) return add(event, op)
    try {
      return decks.refuseUnread(path) ? null : await add(event, op)
    } catch (error) {
      decks.refuseBecauseOf(path, error)
      return null
    } finally {
      discard(path)
    }
  })
}
