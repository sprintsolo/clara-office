import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { assertAllowed } from '../../packages/cli/src/fs'
import * as deck from '../../packages/cli/src/mcp/deck'
import * as run from '../../packages/cli/src/mcp/run'
import * as tools from '../../packages/cli/src/mcp/tools'
import type { CommandRegistry } from '../../packages/cli/src/registry'
import { CliError, EXIT } from '../../packages/cli/src/result'

export * from '../../packages/cli/src/mcp/deck'
export * from '../../packages/cli/src/mcp/run'
export * from '../../packages/cli/src/mcp/tools'

const COMMAND_TOOLS = [
  'info',
  'convert',
  'create_docx',
  'create_xlsx',
  'create_pptx',
  'docs_read',
  'docs_apply',
  'docs_check',
  'sheet_read',
  'sheet_apply',
  'sheet_check',
  'slides_read',
  'slides_apply',
  'slides_audit',
  'slides_check',
  'slides_replace',
  'merge',
  'pdf_read',
  'guide',
]
const STAGED_DECK_TOOLS = ['deck_start', 'deck_page', 'deck_build', 'deck_replace']

function pick<Tool extends { name: string }>(from: readonly Tool[], names: readonly string[]) {
  return names.map((name) => {
    const tool = from.find((candidate) => candidate.name === name)
    if (!tool) throw new Error(`GenOffice no longer has the tool ${name}`)
    return tool
  })
}

const withoutRender = (tool: tools.ToolSpec): tools.ToolSpec => ({
  ...tool,
  options: tool.options?.filter((option) => typeof option === 'string' || option.key !== 'render'),
})

export const resolveTools = (registry: CommandRegistry): tools.ResolvedTool[] =>
  pick(tools.TOOLS, COMMAND_TOOLS).map((tool) => tools.resolveTool(withoutRender(tool), registry))

const DECK_FILES = ['style.json', 'style.md', 'outline.json', '.deck-state.json']
const deckFiles = (dir: string) => [
  ...DECK_FILES.map((name) => join(dir, name)),
  ...(existsSync(join(dir, 'pages')) ? readdirSync(join(dir, 'pages')) : [])
    .filter((name) => name.endsWith('.json'))
    .map((name) => join(dir, 'pages', name)),
]

const isPresent = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined

function firstMissing(path: string): string | undefined {
  if (isPresent(path)) return undefined
  return firstMissing(dirname(path)) ?? path
}

const linksIn = (dir: string, holds: (name: string) => boolean) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isSymbolicLink() && holds(entry.name))
        .map((entry) => join(dir, entry.name))
    : []

function refuseLinkedDeckFiles(dir: string): void {
  const written = [...DECK_FILES, 'outline.json.pending', 'pages']
  const [link] = [
    ...linksIn(dir, (name) => written.includes(name)),
    ...linksIn(join(dir, 'pages'), () => true),
  ]
  if (link)
    throw new CliError(EXIT.file, `${link} is a link; a deck keeps its files in its own folder`)
}

function rememberDeck(dir: string): () => void {
  const created = firstMissing(join(dir, 'pages'))
  const before = new Map(
    deckFiles(dir)
      .filter((path) => existsSync(path))
      .map((path) => [path, readFileSync(path)]),
  )
  return () => {
    for (const path of deckFiles(dir)) {
      const content = before.get(path)
      if (!content) rmSync(path, { force: true })
      else if (!readFileSync(path).equals(content)) writeFileSync(path, content)
    }
    if (created) rmSync(created, { recursive: true, force: true })
  }
}

/** GenOffice's deck tools write the files of a deck before the last of their checks. */
const undoneWhenRefused = (tool: deck.DeckTool): deck.DeckTool => ({
  ...tool,
  async run(args, context) {
    const dir = assertAllowed(resolve(context.cwd, String(args.dir)), context.env, 'write')
    refuseLinkedDeckFiles(dir)
    const restore = rememberDeck(dir)
    let done = false
    try {
      const outcome = await tool.run(args, context)
      done = !outcome.error
      return outcome
    } finally {
      if (!done) restore()
    }
  },
})

export const DECK_TOOLS = pick(deck.DECK_TOOLS, STAGED_DECK_TOOLS).map(undoneWhenRefused)

let lastTurn: Promise<unknown> = Promise.resolve()
let stopping = false

function oneAtATime<Args extends unknown[], Result>(call: (...args: Args) => Promise<Result>) {
  return (...args: Args): Promise<Result> => {
    const turn = lastTurn.then(() => {
      if (stopping) throw new Error('nothing was done: the server is stopping')
      return call(...args)
    })
    lastTurn = turn.catch(() => undefined)
    return turn
  }
}

export const runWithInline = oneAtATime(run.runWithInline)
export const runDeckTool = oneAtATime(deck.runDeckTool)
export const runJson = oneAtATime(run.runJson)

export function startNoMoreCalls(): void {
  stopping = true
}

export async function callsFinished(): Promise<void> {
  let seen: unknown
  do {
    seen = lastTurn
    await lastTurn
    await setImmediate()
  } while (seen !== lastTurn)
}
