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
import { APP_SETTINGS, KEYBOARD, USER_DATA, type KeptFile, type KeptFolder } from './kept-names'
import { onReplaced, placeFile, rmSync } from './node/fs'
import { basename } from './node/path'
import { KEPT_ELSEWHERE } from './protocol'
import { APP_SETTINGS_FILE, tellEditorsOfUnit } from './settings'

const KEYBOARD_FILE = `${USER_DATA}/docs-keyboard.json`
const SET_KEYBOARD = 'docs:set-key-overrides'

/** The rest of the file comes from the embedding application or from this port. */
const CHOSEN_IN_THE_EDITORS = ['measurementUnit', 'legacyImportSkipConfirm']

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
const textUnlessEmpty = (value: object): string | null =>
  Object.keys(value).length > 0 ? JSON.stringify(value) : null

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
/** Another tab may have added a file, and a person with many large ones needs them only here. */
async function bring(folder: KeptFolder): Promise<void> {
  const files = await ask<KeptFile[]>('kept-files', folder, true)
  rmSync(`${USER_DATA}/${folder}`, { recursive: true, force: true })
  makeDirs(`${USER_DATA}/${folder}`)
  for (const { name, bytes } of files) placeFile(`${USER_DATA}/${name}`, bytes)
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

ipcMain.handle(KEPT_ELSEWHERE, async (event, name, text) => {
  const held = HELD[name as string]!
  if (text === held.read()) return
  take(name as string, text as string | null)
  await held.afterChangeElsewhere((event as { sender: WebContents }).sender, text as string | null)
})
