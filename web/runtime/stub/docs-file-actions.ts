import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-refusals-to-agents'
import { isDocDirty } from '../../../apps/docs/src/renderer/doc-dirty'
import { ipcRenderer } from '../electron-renderer'
import * as original from '../../../apps/docs/src/renderer/file-actions'
import { holdParseWorker } from '../parse-worker-hold'

export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * The copy would stay on a disk that ends with the tab. For a document that was never saved,
 * GenOffice saves it as a file instead, so the user would get a download nobody asked for.
 */
export const writeRecoveryCopy = async (): Promise<void> => {}

let saving: Promise<void> = Promise.resolve()
let writing: Promise<void> = Promise.resolve()
let settingPassword: Promise<void> = Promise.resolve()
let pendingPasswords = 0
let documentGeneration = 0
const pendingWrites: (() => void)[] = []

const waitAfter = (previous: Promise<unknown>, next: Promise<unknown>): Promise<void> =>
  Promise.allSettled([previous, next]).then(() => undefined)

const SAVE_WRITE_CHANNELS = new Set(['docs:save', 'docs:save-as', 'docs:save-new', 'docs:save-to'])

async function saveUnchangedDocument(args: Parameters<typeof original.save>): Promise<boolean> {
  const [{ editor, dirtyRef, saveIncompleteRef }] = args
  const before = editor?.state.doc
  const saved = await original.save(...args)
  if (saved && editor?.state.doc === before) {
    if (pendingPasswords === 0) dirtyRef.current = false
    saveIncompleteRef.current = false
  }
  return saved
}

type Context = Parameters<typeof original.newFile>[0]
const guardRef = <T>(ref: { current: T }, gen: number): { current: T } => ({
  get current() {
    return ref.current
  },
  set current(value: T) {
    if (documentGeneration === gen) ref.current = value
  },
})

const guardSaveContext = (ctx: Context, gen: number): Context => ({
  ...ctx,
  dirtyRef: guardRef(ctx.dirtyRef, gen),
  saveIncompleteRef: guardRef(ctx.saveIncompleteRef, gen),
  setDoc(next) {
    if (documentGeneration === gen) ctx.setDoc(next)
  },
  setStatus(status) {
    if (documentGeneration !== gen) return
    if (pendingPasswords > 0) ctx.dirtyRef.current = true
    ctx.setStatus(status)
  },
  settleFontSettings: ctx.settleFontSettings
    ? async () => guardSaveContext(await ctx.settleFontSettings!(), gen)
    : undefined,
})

export const save: typeof original.save = (...args) => {
  const [ctx, , , , agentTarget] = args
  if (agentTarget && ctx.editor && wouldInterruptTheUser(ctx.editor)) {
    agentTarget.onError?.(USER_IS_TYPING)
    return Promise.resolve(false)
  }
  const gen = documentGeneration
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
  const nextArgs = [guardSaveContext(ctx, gen), ...args.slice(1)] as Parameters<
    typeof original.save
  >
  const saved = waitPassword
    .then(() =>
      agentTarget && !isDocDirty(ctx)
        ? saveUnchangedDocument(nextArgs)
        : original.save(...nextArgs),
    )
    .finally(() => {
      finishWrite()
      releaseParseWorker()
    })
  saving = waitAfter(saving, saved)
  return saved
}

const sendInvoke = ipcRenderer.invoke.bind(ipcRenderer)
ipcRenderer.invoke = (channel: string, ...args: unknown[]) => {
  if (SAVE_WRITE_CHANNELS.has(channel)) {
    const result = sendInvoke(channel, ...args)
    return result?.finally(() => {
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

/** GenOffice ends a save by giving the open document the name of the saved file. */
export const loadFile: typeof original.loadFile = async (ctx, result) => {
  const releaseParseWorker = holdParseWorker()
  try {
    await Promise.allSettled([writing, settingPassword])
    documentGeneration++
    return await original.loadFile(tellingOfReplacement(ctx), result)
  } finally {
    releaseParseWorker()
  }
}
export const newFile: typeof original.newFile = async (ctx) => {
  await Promise.allSettled([saving, settingPassword])
  documentGeneration++
  return original.newFile(tellingOfReplacement(ctx))
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath, closingPreview) => {
  if (outPath) return original.exportPdf(ctx, outPath, closingPreview)
  original.printDoc(ctx)
  return false
}
