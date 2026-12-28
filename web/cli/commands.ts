import { flagString, type ParsedArgs } from '../../packages/cli/src/args'
import { convertCommand } from '../../packages/cli/src/commands/convert'
import { createCommand } from '../../packages/cli/src/commands/create'
import { docsCommand } from '../../packages/cli/src/commands/docs'
import { guideCommand } from '../../packages/cli/src/commands/guide'
import { infoCommand } from '../../packages/cli/src/commands/info'
import { mergeCommand } from '../../packages/cli/src/commands/merge'
import { pdfCommand } from '../../packages/cli/src/commands/pdf'
import { sheetCommand } from '../../packages/cli/src/commands/sheet'
import { slidesCommand } from '../../packages/cli/src/commands/slides'
import { extension } from '../../packages/cli/src/fs'
import { CommandRegistry, type CommandDef } from '../../packages/cli/src/registry'
import { CliError, EXIT } from '../../packages/cli/src/result'

const ROUTES: Readonly<Record<string, readonly string[]>> = {
  docx: ['md'],
  doc: ['docx'],
  dot: ['docx'],
  odt: ['docx'],
  ott: ['docx'],
  md: ['docx', 'html'],
  markdown: ['docx', 'html'],
  xlsx: ['csv'],
  xlsm: ['csv'],
  xls: ['xlsx'],
  xlsb: ['xlsx'],
  ods: ['xlsx'],
  ots: ['xlsx'],
  csv: ['xlsx'],
  ppt: ['pptx'],
  odp: ['pptx'],
  otp: ['pptx'],
  pdf: ['docx', 'pptx', 'xlsx', 'md'],
}
const TYPES = ['docx', 'xlsx', 'pptx']
const SLIDES_VERBS = ['read', 'apply', 'audit', 'check', 'replace']
const GUIDES = ['docs', 'sheets', 'slides']

const describeRoutes = () =>
  Object.entries(ROUTES)
    .map(([from, to]) => `${from}→${to.join('/')}`)
    .join(', ')

function refuse(what: string, supported: unknown, given: boolean): never {
  throw new CliError(
    EXIT.usage,
    what,
    { supported },
    { reason: given ? 'unsupported' : 'missing_argument', suggestion: 'see detail.supported' },
  )
}

interface Offer {
  summary?: string
  usage?: string
  without?: readonly string[]
  options?: Readonly<Record<string, string>>
  check?: (args: ParsedArgs) => void
}

function offer(def: CommandDef, change: Offer): CommandDef {
  const names = (def.options ?? []).map(({ name }) => name)
  for (const name of [...(change.without ?? []), ...Object.keys(change.options ?? {})])
    if (!names.includes(name)) throw new Error(`${def.name} has no option --${name}`)
  return {
    ...def,
    summary: change.summary ?? def.summary,
    usage: change.usage ?? def.usage,
    options: (def.options ?? [])
      .filter(({ name }) => !change.without?.includes(name))
      .map((option) => ({
        ...option,
        description: change.options?.[option.name] ?? option.description,
      })),
    run: (args, ctx) => {
      change.check?.(args)
      return def.run(args, ctx)
    },
  }
}

const info = offer(infoCommand, {
  check(args) {
    const type = extension(args.positionals[0] ?? '')
    if (type === 'whiteboard' || type === 'board')
      throw new CliError(EXIT.usage, `unsupported file type: .${type}`, undefined, {
        reason: 'unsupported',
      })
  },
})

const convert = offer(convertCommand, {
  summary: 'Convert a document to another format.',
  options: { to: `target format: ${describeRoutes()}` },
  check(args) {
    const [file] = args.positionals
    const to = flagString(args, 'to')?.toLowerCase()
    if (!file || !to) return
    const from = extension(file)
    if (!ROUTES[from]?.includes(to))
      refuse(`cannot convert .${from} to .${to}`, describeRoutes(), true)
  },
})

const create = offer(createCommand, {
  usage:
    'create --type <docx|xlsx|pptx> (--from <file> | --ops <file|-> | --spec <file|dir|-> [--outline <file>]) --out <path> [--force]',
  without: ['title', 'render'],
  options: {
    type: `document type: ${TYPES.join(', ')}`,
    ops: 'pptx: JSON array of ops (or {"ops":[...]}) applied one by one to a blank one-slide deck (later ops can target slides added earlier); "-" reads stdin. See `clara-office guide slides`.',
    from: 'docx: a .md file, or a .html file holding a restricted-HTML fragment (see `clara-office guide docs`). xlsx: a .csv, or a .json holding a 2-D array of cell values or { "sheets": [{ "name", "rows" }] }; strings starting with "=" are formulas',
  },
  check(args) {
    const type = flagString(args, 'type')?.toLowerCase()
    if (type && !TYPES.includes(type)) refuse(`cannot create .${type}`, TYPES, true)
  },
})

const slides = offer(slidesCommand, {
  summary:
    'Read, edit or audit a .pptx; check an outline or a page spec; rebuild one slide from its spec.',
  usage:
    'slides <read|apply|audit|replace> <file.pptx> [options] | slides check <outline.json|page.json>',
  without: ['max', 'pick', 'query', 'stage', 'scale'],
  options: {
    slide: 'read/audit: only this 0-based slide; replace: the slide to rebuild',
    out: 'apply/replace: write here instead of in place',
    page: "check <page.json>: the 0-based outline entry the page is checked against (default: the file's position among its folder's page files)",
  },
  check(args) {
    const verb = args.positionals[0]
    if (verb === undefined || !SLIDES_VERBS.includes(verb))
      refuse(`expected slides ${SLIDES_VERBS.join('|')} <file>`, SLIDES_VERBS, verb !== undefined)
  },
})

const guide = offer(guideCommand, {
  usage: 'guide <docs|sheets|slides> [group|op|design|spec] [--index] [--fingerprint]',
  options: { fingerprint: 'only the catalog fingerprint (changes with any op or field)' },
  check(args) {
    const domain = args.positionals[0]
    if (domain === undefined || !GUIDES.includes(domain))
      refuse(`guides available for: ${GUIDES.join(', ')}`, GUIDES, domain !== undefined)
  },
})

const mcp: CommandDef = {
  name: 'mcp',
  summary:
    'Serve these commands as Model Context Protocol tools on standard input and output, for a program such as Claude Code to start.',
  usage: 'mcp',
  quiet: true,
  async run(args, ctx) {
    if (args.positionals.length > 0)
      throw new CliError(EXIT.usage, 'mcp takes no arguments', undefined, {
        reason: 'invalid_argument',
        suggestion: 'have the client start `clara-office mcp`; it serves until its input ends',
      })
    const { serve } = await import('./mcp')
    await serve(ctx)
    return { summary: 'the client left' }
  },
}

const ON_THIS_COMPUTER = /^(?:(?:.+\.)?localhost|127\.0\.0\.1|\[::1\])$/
function originOf(address: string | undefined): string {
  const url = address && URL.canParse(address) ? new URL(address) : null
  const isHttp = url?.protocol === 'http:'
  if (url?.protocol === 'https:' || (isHttp && ON_THIS_COMPUTER.test(url.hostname)))
    return url.origin
  throw new CliError(
    EXIT.usage,
    isHttp
      ? `the site needs https, unless it is on localhost: ${address}`
      : address
        ? `not the address of a site: ${address}`
        : 'connect needs the address of the site that shows the editors',
    undefined,
    {
      reason: address ? 'invalid_argument' : 'missing_argument',
      suggestion: 'give an address such as https://office.example.com',
    },
  )
}

const connect: CommandDef = {
  name: 'connect',
  summary:
    'Let an agent such as Claude Code work on documents that are open in the browser: serve the Model Context Protocol on standard input and output, for the agent to start.',
  usage: 'connect <site>',
  quiet: true,
  async run(args, ctx) {
    const [address, ...rest] = args.positionals
    const site = originOf(address)
    if (rest.length > 0)
      throw new CliError(EXIT.usage, 'connect takes one address', undefined, {
        reason: 'invalid_argument',
        suggestion: 'start `clara-office connect` once for each site',
      })
    const { serve } = await import('./connect')
    await serve(site, ctx.log)
    return { summary: 'the client left' }
  },
}

export const registry = new CommandRegistry()
  .register(info)
  .register(create)
  .register(convert)
  .register(offer(docsCommand, { summary: 'Read, edit, check or compare .docx files.' }))
  .register(offer(sheetCommand, { summary: 'Read, edit, check or recalculate an .xlsx workbook.' }))
  .register(slides)
  .register(mergeCommand)
  .register(offer(pdfCommand, { summary: 'Read the text of a PDF page by page.' }))
  .register(guide)
  .register(mcp)
  .register(connect)
