import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

type Running = { pid: number; parent: number; kilobytes: number; command: string }

const run = promisify(execFile)
const HAS_ENDED = ['ENOENT', 'ESRCH']
/** A computer can keep the processes of its users from one another. */
const IS_OF_ANOTHER_USER = ['EACCES', 'EPERM']
const IS_SHORT_OF_FILES_OR_PROCESSES = ['EMFILE', 'ENFILE', 'EAGAIN']
const TRY_AGAIN_MS = 20
const ZOMBIE = 'Z'
const user = process.getuid!()

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code!

async function fromProc(): Promise<Running[]> {
  const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
  const all = await Promise.all(
    pids.map(async (pid) => {
      try {
        const status = await readFile(`/proc/${pid}/status`, 'utf8')
        const field = (name: string) => new RegExp(`^${name}:\\s*(\\S+)`, 'm').exec(status)?.[1]
        if (field('State') === ZOMBIE || Number(field('Uid')) !== user) return []
        const [parent, kilobytes] = [Number(field('PPid')), Number(field('VmRSS') ?? 0)]
        const command = await readFile(`/proc/${pid}/cmdline`, 'utf8')
        return [{ pid: Number(pid), parent, kilobytes, command }]
      } catch (error) {
        if ([...HAS_ENDED, ...IS_OF_ANOTHER_USER].includes(codeOf(error))) return []
        throw error
      }
    }),
  )
  return all.flat()
}

async function fromPs(): Promise<Running[]> {
  const fields = 'pid=,ppid=,rss=,stat=,command='
  const looking = run('ps', ['-U', `${user}`, '-ww', '-o', fields], { maxBuffer: 1 << 26 })
  const { stdout } = await looking
  return [...stdout.matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s(.*)$/gm)]
    .filter(([, pid, , , state]) => !state!.startsWith(ZOMBIE) && Number(pid) !== looking.child.pid)
    .map(([, pid, parent, kilobytes, , command]) => ({
      pid: Number(pid),
      parent: Number(parent),
      kilobytes: Number(kilobytes),
      command: command!,
    }))
}

const look = process.platform === 'linux' ? fromProc : fromPs

async function running(): Promise<Running[]> {
  for (;;)
    try {
      return await look()
    } catch (error) {
      if (!IS_SHORT_OF_FILES_OR_PROCESSES.includes(codeOf(error))) throw error
      await sleep(TRY_AGAIN_MS)
    }
}

export class Family {
  private known = new Set<number>()

  constructor(private readonly folderInCommands: string) {}

  private async members(): Promise<Running[]> {
    const all = await running()
    const members = new Set(
      all.filter(
        ({ pid, command }) => this.known.has(pid) || command.includes(this.folderInCommands),
      ),
    )
    const pids = new Set([...members].map(({ pid }) => pid))
    for (const each of members)
      for (const other of all)
        if (other.parent === each.pid && !pids.has(other.pid)) {
          pids.add(other.pid)
          members.add(other)
        }
    this.known = pids
    return [...members]
  }

  async residentMb(): Promise<number> {
    const members = await this.members()
    return members.reduce((sum, { kilobytes }) => sum + kilobytes, 0) / 1024
  }

  async end({ except }: { except?: number } = {}): Promise<void> {
    const others = async () => (await this.members()).filter(({ pid }) => pid !== except)
    for (let left = await others(); left.length; left = await others()) {
      for (const { pid } of left.reverse())
        try {
          process.kill(pid, 'SIGKILL')
        } catch (error) {
          if (codeOf(error) !== 'ESRCH') throw error
        }
      await sleep(TRY_AGAIN_MS)
    }
  }
}
