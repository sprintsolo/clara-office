import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

const HAS_ENDED = {
  proc: ['ENOENT', 'ESRCH'] as unknown[],
  ps: [1] as unknown[],
}

const fromProc = async (pid: number) =>
  /^VmRSS:\s*(\d+) kB$/m.exec(await readFile(`/proc/${pid}/status`, 'utf8'))?.[1]

const fromPs = async (pid: number) => (await run('ps', ['-o', 'rss=', '-p', String(pid)])).stdout

export async function residentMb(pid: number): Promise<number> {
  const source = process.platform === 'linux' ? 'proc' : 'ps'
  try {
    const kilobytes = source === 'proc' ? await fromProc(pid) : await fromPs(pid)
    return Number(kilobytes ?? 0) / 1024
  } catch (error) {
    if (HAS_ENDED[source].includes((error as { code?: unknown }).code)) return 0
    throw error
  }
}
