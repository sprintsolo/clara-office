import { GIVE_TURN_BACK, TAKE_TURN } from '../../apps/docs-page-channels'
import { REFUSALS } from '../../apps/docs-refusals'
import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-refusals-to-agents'
import { isBlankDocument } from '../../../apps/docs/src/renderer/ai/protocol'
import { fileIsBeingWritten, settingsDiffer, settingsOf } from '../../apps/docs-saved-state'
import { isDocDirty } from '../../../apps/docs/src/renderer/doc-dirty'
import { t } from '../../../apps/docs/src/renderer/i18n/locale'
import { isAutoSaveOn } from '../auto-save'
import { ipcRenderer } from '../electron-renderer'
import { isEmbedded } from '../embedded'
import {
  didApplicationTakeFailure,
  wordShowsDocument,
  documentWasRead,
  doesWordShowDocument,
  wasDocumentRead,
} from '../given-document'
import type { McpSaveResult } from '../../../apps/docs/src/shared/ipc'
import * as original from '../../../apps/docs/src/renderer/file-actions'
import { holdParseWorker } from '../parse-worker-hold'
import { awaitSavesWith } from '../saves-in-page'

export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * GenOffice makes no recovery copy of a document that was never saved, and saves it instead. That is what AutoSave
 * needs for its first file. A copy of any other document would stay on a disk that ends with the tab.
 */
export const writeRecoveryCopy: typeof original.writeRecoveryCopy = async (ctx) => {
  const { doc, editor, saveInFlightRef } = ctx
  if (!isAutoSaveOn() || !doc || doc.filePath || !editor || saveInFlightRef.current) return
  if (!isDocDirty(ctx) || isBlankDocument(editor) || editor.view.composing) return
  if (document.activeElement?.closest('td[contenteditable], .doc-textbox')) return
  await save(ctx, false, true)
}

let saving: Promise<void> = Promise.resolve()
awaitSavesWith(async () => {
  let last
  while (last !== saving) await (last = saving)
})
let writing: Promise<void> = Promise.resolve()
let settingPassword: Promise<void> = Promise.resolve()
let pendingPasswords = 0
let documentGeneration = 0
const pendingWrites: (() => void)[] = []

const waitAfter = (previous: Promise<unknown>, next: Promise<unknown>): Promise<void> =>
  Promise.allSettled([previous, next]).then(() => undefined)

const SAVE_BY_AGENT = 'docs:save-to'
const SAVE_WRITE_CHANNELS = new Set(['docs:save', 'docs:save-as', 'docs:save-new', SAVE_BY_AGENT])

type Context = Parameters<typeof original.newFile>[0]
let latestContext: Context['settleFontSettings']
let settingsChangedWhileWriting = 0

/**
 * GenOffice puts the settings of the saved file in the place of the present ones unless the text or the fonts changed
 * meanwhile. An application can take long to store the file, so every setting counts as the fonts do.
 */
async function noticingChanges<T>(write: () => Promise<T>): Promise<T> {
  const settings = async () => {
    const context = await latestContext?.()
    return context && settingsOf(context)
  }
  const before = await settings()
  const result = await write()
  const after = await settings()
  if (before && after && settingsDiffer(before, after)) settingsChangedWhileWriting++
  return result
}

const KEEP_DOCUMENT_AND_UNDO_HISTORY = { passwordIntentPending: true }
let passwordChangedWhileAgentSaved = false

async function writeForAgent(args: unknown[]): Promise<McpSaveResult> {
  const result = (await sendInvoke(SAVE_BY_AGENT, ...args)) as McpSaveResult
  passwordChangedWhileAgentSaved = result.passwordIntentPending === true
  return { ...result, ...KEEP_DOCUMENT_AND_UNDO_HISTORY }
}

const guardRef = <T>(
  ref: { current: T },
  gen: number,
  isMeant: (value: T) => boolean = () => true,
): { current: T } => ({
  get current() {
    return ref.current
  },
  set current(value: T) {
    if (documentGeneration === gen && isMeant(value)) ref.current = value
  },
})

const makeSaveContextGuard = (gen: number, isByAgent: boolean) => {
  const guardedRefs = new WeakMap<object, { current: unknown }>()
  const wrapRef = <T>(ref: { current: T }, isMeant?: (value: T) => boolean): { current: T } => {
    let wrapped = guardedRefs.get(ref)
    if (!wrapped) {
      wrapped = guardRef(ref, gen, isMeant)
      guardedRefs.set(ref, wrapped)
    }
    return wrapped as { current: T }
  }
  const versionRefs = new WeakMap<object, { readonly current: number }>()
  const fallbackVersionRef = {
    get current() {
      return settingsChangedWhileWriting
    },
  }
  const wrapVersionRef = (ref: { current: number } | undefined) => {
    if (!ref) return fallbackVersionRef
    let wrapped = versionRefs.get(ref)
    if (!wrapped) {
      wrapped = {
        get current() {
          return ref.current + settingsChangedWhileWriting
        },
      }
      versionRefs.set(ref, wrapped)
    }
    return wrapped
  }
  const contentOf = (context: Context) => ({
    text: context.editor?.state.doc,
    settings: settingsOf(context),
    settingsVersion: wrapVersionRef(context.fontSettingsVersionRef).current,
  })
  let latest: Context
  const hasEditsThatNoSettingShows = () => passwordChangedWhileAgentSaved || latest.docKeysDirty
  const isNotFromKeepingTheDocument = (edited: boolean) =>
    !(isByAgent && edited) || hasEditsThatNoSettingShows()
  let written: ReturnType<typeof contentOf> | undefined
  let write: ReturnType<typeof fileIsBeingWritten> | undefined
  const noteWhatIsWritten = (context: Context) => {
    written = contentOf(context)
    write = fileIsBeingWritten(context)
  }
  const endWrite = (outcome: 'succeeded' | 'failed') => {
    write?.[outcome]()
    write = undefined
  }
  const isStillAsWritten = (): boolean => {
    if (!written || !latest.editor || wouldInterruptTheUser(latest.editor)) return false
    if (pendingPasswords > 0 || hasEditsThatNoSettingShows()) return false
    const { text, settings, settingsVersion } = contentOf(latest)
    return (
      text === written.text &&
      settingsVersion === written.settingsVersion &&
      !settingsDiffer(written.settings, settings)
    )
  }
  const guard = (ctx: Context): Context => {
    latest = ctx
    return {
      ...ctx,
      dirtyRef: wrapRef(ctx.dirtyRef, isNotFromKeepingTheDocument),
      saveIncompleteRef: wrapRef(ctx.saveIncompleteRef),
      setDoc(next) {
        if (documentGeneration !== gen) return
        endWrite('succeeded')
        if (isByAgent && isStillAsWritten()) {
          ctx.dirtyRef.current = false
          ctx.saveIncompleteRef.current = false
        }
        ctx.setDoc(next)
      },
      setStatus(status) {
        if (documentGeneration !== gen) return
        if (pendingPasswords > 0) ctx.dirtyRef.current = true
        ctx.setStatus(status)
      },
      shownBlocks() {
        noteWhatIsWritten(ctx)
        return ctx.shownBlocks?.() ?? null
      },
      fontSettingsVersionRef: wrapVersionRef(ctx.fontSettingsVersionRef),
      settleFontSettings: ctx.settleFontSettings
        ? async () => guard(await ctx.settleFontSettings!())
        : undefined,
    }
  }
  return { guard, saveEnded: () => endWrite('failed') }
}

/**
 * GenOffice puts an AutoSave behind a save that is running. An application can take long, and AutoSave can be off when
 * its turn comes. GenOffice then asks for the present context, and saves nothing when that has no document.
 */
const unlessSwitchedOff = (context: Context): Context => ({
  ...context,
  async settleFontSettings() {
    const present = await context.settleFontSettings!()
    return isAutoSaveOn() ? present : { ...present, doc: null }
  },
})

export const save: typeof original.save = (...args) => {
  const [ctx, saveAs, auto, newDocName, agentTarget, transform] = args
  if (agentTarget && ctx.editor && wouldInterruptTheUser(ctx.editor)) {
    agentTarget.onError?.(USER_IS_TYPING)
    return Promise.resolve(false)
  }
  latestContext = ctx.settleFontSettings
  const gen = documentGeneration
  const { guard, saveEnded } = makeSaveContextGuard(gen, agentTarget !== undefined)
  const releaseParseWorker = holdParseWorker()
  const waitPassword = settingPassword
  let resolveWrite!: () => void
  const writeFinished = new Promise<void>((resolve) => {
    resolveWrite = resolve
  })
  const finishWrite = () => {
    const idx = pendingWrites.indexOf(finishWrite)
    if (idx >= 0) pendingWrites.splice(idx, 1)
    resolveWrite()
  }
  pendingWrites.push(finishWrite)
  writing = waitAfter(writing, writeFinished)
  const isAutoSave = agentTarget ? isAutoSaveOn() : auto
  const guarded = guard(ctx)
  const endsWithAutoSave = auto && !agentTarget && isAutoSaveOn()
  const context = endsWithAutoSave ? unlessSwitchedOff(guarded) : guarded
  const saved = waitPassword
    .then(() => original.save(context, saveAs, isAutoSave, newDocName, agentTarget, transform))
    .finally(() => {
      saveEnded()
      finishWrite()
      releaseParseWorker()
    })
  saving = waitAfter(saving, saved)
  return saved
}

const sendInvoke = ipcRenderer.invoke.bind(ipcRenderer)
ipcRenderer.invoke = (channel: string, ...args: unknown[]) => {
  if (SAVE_WRITE_CHANNELS.has(channel)) {
    const write = async () =>
      channel === SAVE_BY_AGENT ? writeForAgent(args) : sendInvoke(channel, ...args)
    return noticingChanges(write).finally(() => {
      pendingWrites[0]?.()
    })
  }
  if (channel !== 'docs:set-password') return sendInvoke(channel, ...args)
  pendingPasswords++
  const waitSave = saving
  const applied = waitSave.then(() => sendInvoke(channel, ...args))
  const afterCallerMarksDirty = applied
    .then(
      () => new Promise<void>((resolve) => queueMicrotask(resolve)),
      () => undefined,
    )
    .finally(() => {
      pendingPasswords--
    })
  settingPassword = waitAfter(settingPassword, afterCallerMarksDirty)
  return applied
}

const tellingOfReplacement = (ctx: Context): Context => ({
  ...ctx,
  setDoc(next) {
    if (typeof next !== 'function')
      void ipcRenderer.invoke('docs:document-replaced', next?.filePath ?? null)
    ctx.setDoc(next)
  },
})

/** GenOffice tells its caller only that a file did not open. The reason is in the status line. */
function reportFailure(file: string, status: string): void {
  const [beforeAnError = ''] = t('appOpenFailed', { error: '\0' }).split('\0')
  const isOverTheLimits = !status.startsWith(beforeAnError) || status.includes(REFUSALS.tooLarge)
  const reason = isOverTheLimits ? 'too-large' : 'damaged'
  didApplicationTakeFailure({ reason, file, title: REFUSALS.title, detail: status })
}

let hasAskedForPassword = false

let loadsInTurn = 0
let turn: Promise<unknown> | undefined
/** GenOffice lets a later load overtake the one before, so both share the turn. */
async function betweenCommandsOfAgents<T>(load: () => Promise<T>): Promise<T> {
  if (loadsInTurn++ === 0) turn = ipcRenderer.invoke(TAKE_TURN)
  try {
    await turn
    return await load()
  } finally {
    if (--loadsInTurn === 0) void ipcRenderer.invoke(GIVE_TURN_BACK)
  }
}

/** GenOffice ends a save by giving the open document the name of the saved file. */
export const loadFile: typeof original.loadFile = (ctx, result) =>
  betweenCommandsOfAgents(async () => {
    const releaseParseWorker = holdParseWorker()
    try {
      await Promise.allSettled([writing, settingPassword])
      documentGeneration++
      let status = ''
      const outcome = await original.loadFile(
        {
          ...tellingOfReplacement(ctx),
          setStatus(next) {
            status = next
            ctx.setStatus(next)
          },
        },
        result,
      )
      if (outcome === 'ok') {
        documentWasRead()
        wordShowsDocument()
      } else if (outcome === 'failed') reportFailure(result!.name, status)
      else if (outcome === 'password') hasAskedForPassword = true
      return outcome
    } finally {
      releaseParseWorker()
    }
  })
export const newFile: typeof original.newFile = async (ctx) => {
  if (isEmbedded && doesWordShowDocument()) return
  return betweenCommandsOfAgents(async () => {
    await Promise.allSettled([saving, settingPassword])
    documentGeneration++
    const replacesUnreadFile = !wasDocumentRead() && !hasAskedForPassword
    if (replacesUnreadFile)
      didApplicationTakeFailure({
        reason: 'damaged',
        file: '',
        title: REFUSALS.title,
        detail: REFUSALS.unreadable,
      })
    const made = await original.newFile(tellingOfReplacement(ctx))
    wordShowsDocument()
    return made
  })
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath, closingPreview) => {
  if (outPath) return original.exportPdf(ctx, outPath, closingPreview)
  original.printDoc(ctx)
  return false
}
