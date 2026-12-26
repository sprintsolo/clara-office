import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import {
  DROP_OPEN_CHANNEL,
  USER_FILE_PATHS_SEEN_CHANNEL,
} from '@genoffice/electron-utils/drop-open'
import { MEASUREMENT_UNIT_CHANNELS } from '@genoffice/ui/measurement'

vi.hoisted(() =>
  Object.assign(globalThis, {
    self: { name: 'linux en', postMessage() {}, addEventListener() {} },
  }),
)
vi.mock('electron', () => import('../runtime/electron-main'))

const { ipcMain, wrapHandler } = await import('../runtime/electron-main')
await import('../apps/docs.worker')

const PRELOAD = '../../apps/docs/src/preload/index.ts'
const DROP_BRIDGE = '../../packages/electron-utils/src/drop-open.ts'
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

const NAMED_CHANNELS: Record<string, string> = {
  'MEASUREMENT_UNIT_CHANNELS.get': MEASUREMENT_UNIT_CHANNELS.get,
  'MEASUREMENT_UNIT_CHANNELS.set': MEASUREMENT_UNIT_CHANNELS.set,
  DROP_OPEN_CHANNEL,
  USER_FILE_PATHS_SEEN_CHANNEL,
}
const ASKS = /\bipcRenderer\s*\.\s*(invoke|send|sendSync)\(\s*([^\s,)]+)/g
const LISTENS = /\bipcRenderer\.(on|removeListener)\(|^import .*'electron'$/gm
const questionsIn = (source: string) =>
  [...source.matchAll(ASKS)].map(([, how, name]) => ({
    how,
    channel: /^'(.*)'$/.exec(name!)?.[1] ?? NAMED_CHANNELS[name!] ?? `unknown name ${name}`,
  }))

function hasHandler(channel: string): boolean {
  try {
    wrapHandler(channel, (handler) => handler)
    return true
  } catch {
    return false
  }
}
const hasAnswer = ({ how, channel }: { how?: string; channel: string }) =>
  how === 'invoke' ? hasHandler(channel) : how === 'send' && ipcMain.listenerCount(channel) > 0

const NO_ANSWER: Record<string, string[]> = {
  'only the built-in AI asks, and it is taken out': [
    'ai:chat',
    'ai:gsk-login',
    'ai:gsk-status',
    'ai:image-search',
    'ai:open-model-settings',
    'ai:open-skills-settings',
    'ai:run-cli',
    'ai:set-settings',
    'ai:skill-text',
    'ai:skills-list',
    'ai:stream',
    'ai:stream-cancel',
    'ai:suggest-file-name',
    'ai:web-search',
    'app:get-ai-panel-prefs',
    'app:set-ai-panel-prefs',
    'docs:ai-generate-image',
    'docs:analyze-media',
    'home:open-path',
    'kb:list',
    'kb:read',
    'kb:search',
  ],
  'it asks for the bytes of a picture on another site, which the page does not request': [
    'ai:fetch-image',
  ],
  'it lets the shell read files that the user dropped, and the page gives their bytes itself': [
    'app:user-file-paths-seen',
  ],
  'the editor follows the theme of the system without an answer, and no setting of ours changes it':
    ['app:get-document-theme', 'app:get-theme'],
  'comments and tracked changes get a general name without an answer, and no setting of ours changes it':
    ['app:get-author-name'],
  'a page cannot wait for the worker, and the editor does not use the answer': [
    'docs:context-menu-claim',
  ],
  'no agent is connected to the editor yet': ['docs:mcp-ready', 'docs:mcp-result'],
}

test('Word: every question of the editor has an answer, or a reason why not', () => {
  const questions = [PRELOAD, DROP_BRIDGE].flatMap((file) => questionsIn(read(file)))
  const unanswered = questions
    .filter((question) => !hasAnswer(question))
    .map(({ channel }) => channel)
  expect([...new Set(unanswered)].sort()).toEqual(Object.values(NO_ANSWER).flat().sort())
})

test.each([PRELOAD, DROP_BRIDGE])('Word: every use of the channel in %s is understood', (file) => {
  expect(read(file).replace(ASKS, '').replace(LISTENS, '')).not.toContain('ipcRenderer')
})

test('Word: the questions are asked in no other file', () => {
  const importsOf = (file: string) =>
    [...read(file).matchAll(/^(?:import (?!type\b)|\} from )[^']*'(.*)'/gm)].map(([, from]) => from)
  expect(importsOf(PRELOAD).sort()).toEqual([
    '../shared/commands',
    '../shared/ipc',
    '../shared/ipc',
    '@genoffice/electron-utils/drop-open',
    '@genoffice/ui/measurement',
    'electron',
  ])
  expect(importsOf(DROP_BRIDGE)).toEqual(['electron', './openable-files'])
})
