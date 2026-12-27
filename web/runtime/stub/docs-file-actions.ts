import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-refusals-to-agents'
import { isDocDirty } from '../../../apps/docs/src/renderer/doc-dirty'
import { ipcRenderer } from '../electron-renderer'
import * as original from '../../../apps/docs/src/renderer/file-actions'

export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * The copy would stay on a disk that ends with the tab. For a document that was never saved,
 * GenOffice saves it as a file instead, so the user would get a download nobody asked for.
 */
export const writeRecoveryCopy = async (): Promise<void> => {}

let saving: Promise<unknown> = Promise.resolve()
let settingPassword: Promise<unknown> = Promise.resolve()
let pendingPasswords = 0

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
const keepDirtyWhilePasswordPending = (ctx: Context): Context => ({
  ...ctx,
  setStatus(status) {
    if (pendingPasswords > 0) ctx.dirtyRef.current = true
    ctx.setStatus(status)
  },
  settleFontSettings: ctx.settleFontSettings
    ? async () => keepDirtyWhilePasswordPending(await ctx.settleFontSettings!())
    : undefined,
})

export const save: typeof original.save = (...args) => {
  const [ctx, , , , agentTarget] = args
  if (agentTarget && ctx.editor && wouldInterruptTheUser(ctx.editor)) {
    agentTarget.onError?.(USER_IS_TYPING)
    return Promise.resolve(false)
  }
  const waitPassword = settingPassword
  const nextArgs = [keepDirtyWhilePasswordPending(ctx), ...args.slice(1)] as Parameters<
    typeof original.save
  >
  const saved = waitPassword.then(() =>
    agentTarget && !isDocDirty(ctx) ? saveUnchangedDocument(nextArgs) : original.save(...nextArgs),
  )
  saving = Promise.allSettled([saving, saved])
  return saved
}

const sendInvoke = ipcRenderer.invoke.bind(ipcRenderer)
ipcRenderer.invoke = (channel: string, ...args: unknown[]) => {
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
  settingPassword = Promise.allSettled([settingPassword, afterCallerMarksDirty])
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
  await Promise.allSettled([saving, settingPassword])
  return original.loadFile(tellingOfReplacement(ctx), result)
}
export const newFile: typeof original.newFile = async (ctx) => {
  await Promise.allSettled([saving, settingPassword])
  return original.newFile(tellingOfReplacement(ctx))
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath, closingPreview) => {
  if (outPath) return original.exportPdf(ctx, outPath, closingPreview)
  original.printDoc(ctx)
  return false
}
