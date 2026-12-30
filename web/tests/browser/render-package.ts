import { execFileSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deserialize, serialize } from 'node:v8'
import { chromium, test as base } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { pack } from '../../library/files/build.mjs'
import { findNode26, install } from '../../library/files/tests/node-26'
import { buildRender } from '../../library/render/build.mjs'
import type { Limits, RenderAnswer, Rendered, RenderRequest } from '../../library/render/contract'

const INSTALLED_CHROME: Partial<Record<NodeJS.Platform, string>> = {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  linux: '/opt/google/chrome/chrome',
}

const playwrights = chromium.executablePath()
export const ofThisMachine =
  process.env.BROWSER_CHANNEL !== 'chrome' && existsSync(playwrights)
    ? playwrights
    : INSTALLED_CHROME[process.platform]!

export const sample = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../samples/${name}`, import.meta.url))))

export const nothing = { processes: [], files: [] }

export function changed(name: string, change: (parts: Record<string, string>) => void): Uint8Array {
  const parts = unzipSync(sample(name))
  const texts = Object.fromEntries(
    Object.entries(parts)
      .filter(([part]) => /\.(?:xml|rels)$/.test(part))
      .map(([part, bytes]) => [part, strFromU8(bytes)]),
  )
  change(texts)
  const written = Object.entries(texts).map(([part, text]) => [part, strToU8(text)] as const)
  return zipSync({ ...parts, ...Object.fromEntries(written) })
}

const PROGRAM = `
import { readFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { render } from 'clara-office-render'
const { request, options } = deserialize(readFileSync(0))
const outcome = await render(request, options).then((answer) => ({ answer }), (error) => ({ error: String(error) }))
process.stdout.write(serialize(outcome))
`

type Options = Limits & { chromium?: string }
type Outcome = { answer?: RenderAnswer; error?: string }

export class Library {
  readonly node = findNode26()
  readonly folder = realpathSync(mkdtempSync(join(tmpdir(), 'clara-office-render-')))
  readonly project = join(this.folder, 'project')
  readonly installed = join(this.project, 'node_modules/clara-office-render')
  readonly temporary = join(this.folder, 'temporary')

  async install(): Promise<void> {
    const built = join(this.folder, 'built')
    await buildRender(built)
    for (const folder of [this.project, this.temporary]) mkdirSync(folder)
    install(this.node, pack(built, this.folder).file, this.project)
  }

  remove(): void {
    rmSync(this.folder, { recursive: true })
  }

  start(request: RenderRequest, options: Options = {}, runtime = this.node) {
    const program = spawn(runtime, ['--input-type=module', '--eval', PROGRAM], {
      cwd: this.project,
      detached: true,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: this.temporary },
    })
    const [out, err]: [Buffer[], Buffer[]] = [[], []]
    program.stdout.on('data', (data: Buffer) => out.push(data))
    program.stderr.on('data', (data: Buffer) => err.push(data))
    program.stdin.on('error', () => {})
    program.stdin.end(serialize({ request, options: { chromium: ofThisMachine, ...options } }))
    const outcome = new Promise<Outcome>((resolve) =>
      program.on('close', () =>
        resolve(
          out.length
            ? deserialize(Buffer.concat(out))
            : { error: Buffer.concat(err).toString() || 'nothing came' },
        ),
      ),
    )
    return { outcome, stop: (signal: NodeJS.Signals) => process.kill(-program.pid!, signal) }
  }

  async answer(request: RenderRequest, options?: Options): Promise<RenderAnswer> {
    const { answer, error } = await this.start(request, options).outcome
    if (!answer) throw new Error(error)
    return answer
  }

  async rendered(request: RenderRequest, options?: Options): Promise<Rendered> {
    const answer = await this.answer(request, options)
    if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
    return answer
  }

  processes(): { pid: string; command: string }[] {
    return execFileSync('ps', ['-A', '-ww', '-o', 'pid=,command='], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    })
      .split('\n')
      .filter((line) => line.includes(this.installed) || line.includes(`${this.temporary}/`))
      .map((line) => {
        const [, pid, command] = /^\s*(\d+)\s(.*)$/.exec(line)!
        return { pid: pid!, command: command! }
      })
  }

  left() {
    return { processes: this.processes(), files: readdirSync(this.temporary) }
  }
}

export const test = base.extend<object, { library: Library }>({
  library: [
    // Playwright reads the names of the fixtures that this one needs from the pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const library = new Library()
      try {
        await library.install()
        await use(library)
      } finally {
        library.remove()
      }
    },
    { scope: 'worker', timeout: 180_000 },
  ],
})
