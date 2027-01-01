/** What GenOffice writes to disk for the user. The page keeps it, because the disk here ends with the tab. */
import { readAppSettings, writeAppSettings } from '../../apps/shell/src/main/app-settings'
import {
  ask,
  hasHandler,
  invoke,
  ipcMain,
  wrapHandler,
  wrapHandlers,
  type WebContents,
} from './electron-main'
import { makeDirs } from './fs-tree'
import {
  APP_SETTINGS,
  isKeptFile,
  KEYBOARDS,
  SIGNATURES,
  USER_DATA,
  type KeptFile,
  type KeptFolder,
} from './kept-names'
import { onMac } from './language'
import { onReplaced, placeFile, readdirSync, rmSync } from './node/fs'
import { basename } from './node/path'
import { KEPT_ELSEWHERE } from './protocol'
import { APP_SETTINGS_FILE, tellEditorsOfUnit } from './settings'

const KEYBOARD = onMac ? KEYBOARDS.mac : KEYBOARDS.other
const KEYBOARD_FILE = `${USER_DATA}/docs-keyboard.json`
const SET_KEYBOARD = 'docs:set-key-overrides'

/** The rest of the file comes from the embedding application or from this port. */
const CHOSEN_IN_THE_EDITORS = ['measurementUnit', 'legacyImportSkipConfirm', 'knowsTextRecognition']

function objectIn(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}
const inOrder = (_name: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1)))
    : value
/** Two tabs may have made the same choices in another order. */
const textUnlessEmpty = (value: object): string | null =>
  Object.keys(value).length > 0 ? JSON.stringify(value, inOrder) : null

interface HeldText {
  file: string
  read(): string | null
  write(text: string | null): void
  afterChangeElsewhere(sender: WebContents, text: string | null): unknown
}
const HELD: Record<string, HeldText> = {
  [KEYBOARD]: {
    file: KEYBOARD_FILE,
    read: () => textUnlessEmpty(readAppSettings(KEYBOARD_FILE)),
    write: (text) => placeFile(KEYBOARD_FILE, text ?? '{}'),
    afterChangeElsewhere: (sender, text) =>
      hasHandler(SET_KEYBOARD) && invoke(sender, SET_KEYBOARD, [objectIn(text)]),
  },
  [APP_SETTINGS]: {
    file: APP_SETTINGS_FILE,
    read() {
      const all = Object.entries(readAppSettings(APP_SETTINGS_FILE))
      const chosen = all.filter(
        ([name, value]) => CHOSEN_IN_THE_EDITORS.includes(name) && value !== null,
      )
      return textUnlessEmpty(Object.fromEntries(chosen))
    },
    write(text) {
      const kept = objectIn(text)
      const chosen = CHOSEN_IN_THE_EDITORS.map((name) => [name, kept[name]])
      writeAppSettings(APP_SETTINGS_FILE, Object.fromEntries(chosen))
    },
    afterChangeElsewhere: tellEditorsOfUnit,
  },
}

const known = new Map<string, string | null>()
function take(name: string, text: string | null): void {
  known.set(name, text)
  HELD[name]!.write(text)
}

const keep = (name: string, value: string | Uint8Array | null): Promise<{ error?: string }> =>
  ask('keep', { name, value }, true)

/** Ends when the file is kept, so that GenOffice says it is saved only then. */
export async function keepFile(name: string, bytes: Uint8Array): Promise<void> {
  const { error } = await keep(name, bytes)
  if (error !== undefined) throw Object.assign(new Error(error), { name: '' })
}

const USES_FOLDER: Record<string, KeptFolder> = {
  'docs:list-templates': 'Templates',
  'docs:open-template': 'Templates',
  'docs:list-themes': 'Themes',
  'slides:list-templates': 'Templates',
  'slides:new-from-template': 'Templates',
}
async function keptFiles(prefix: string): Promise<KeptFile[]> {
  const { files, error } = await ask<{ files?: KeptFile[]; error?: string }>(
    'kept-files',
    prefix,
    true,
  )
  if (!files) throw new Error(error)
  return files
}
/** Another tab may have added a file, and a person with many large ones needs them only here. */
async function bring(folder: KeptFolder): Promise<void> {
  const files = await keptFiles(`${folder}/`).catch(() => [])
  const onDisk = `${USER_DATA}/${folder}`
  makeDirs(onDisk)
  for (const name of readdirSync(onDisk) as string[])
    if (isKeptFile(`${folder}/${name}`)) rmSync(`${onDisk}/${name}`)
  for (const { name, bytes } of files) placeFile(`${USER_DATA}/${name}`, bytes)
}

const USES_SIGNATURES = /^pdf:(?:list-signatures|add-signature|remove-signature)$/
const SIGNATURES_FILE = `${USER_DATA}/${SIGNATURES}`
async function bringSignatures(): Promise<void> {
  const [file] = await keptFiles(SIGNATURES)
  if (file) placeFile(SIGNATURES_FILE, file.bytes)
  else rmSync(SIGNATURES_FILE, { force: true })
}
let signatures: Promise<unknown> = Promise.resolve()
function inTurn<T>(use: () => Promise<T>): Promise<T> {
  const turn = signatures.then(use)
  signatures = turn.catch(() => {})
  return turn
}

const SAVES_TEMPLATE = /:save-(as-)?template$/
const DELETES_THEME = 'docs:delete-theme'

export function keepWhatThePersonSetsUp(): void {
  onReplaced((path) => {
    const [name, held] = Object.entries(HELD).find(([, { file }]) => file === path) ?? []
    if (!name || !held) return
    const text = held.read()
    if (text === known.get(name)) return
    known.set(name, text)
    void keep(name, text)
  })
  wrapHandlers(
    (channel) => channel in USES_FOLDER,
    (channel, handler) =>
      async (...args) => {
        await bring(USES_FOLDER[channel]!)
        return handler(...args)
      },
  )
  wrapHandlers(
    (channel) => USES_SIGNATURES.test(channel),
    (_channel, use) =>
      (...args) =>
        inTurn(async () => {
          await bringSignatures()
          return use(...args)
        }),
  )
  wrapHandlers(
    (channel) => SAVES_TEMPLATE.test(channel),
    (_channel, save) =>
      async (...args) => {
        const result = (await save(...args)) as { path?: string }
        return result.path ? { ...result, path: basename(result.path) } : result
      },
  )
  if (hasHandler(DELETES_THEME))
    wrapHandler(DELETES_THEME, (remove) => async (event, name) => {
      if (!(await remove(event, name))) return false
      return (await keep(`Themes/${name}`, null)).error === undefined
    })
}

export function takeWhatIsKept(texts: Record<string, string | null>): void {
  for (const [name, text] of Object.entries(texts)) take(name, text)
}

async function changedElsewhere(
  sender: WebContents,
  name: string,
  text: string | null,
): Promise<void> {
  if (textUnlessEmpty(objectIn(text)) === HELD[name]!.read()) return
  take(name, text)
  await HELD[name]!.afterChangeElsewhere(sender, text)
}
ipcMain.handle(KEPT_ELSEWHERE, (event, name, text) =>
  changedElsewhere(
    (event as { sender: WebContents }).sender,
    name as string,
    text as string | null,
  ),
)
