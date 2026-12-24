/** Node globals for the worker. Must be the first import of every worker entry. */
import { Buffer } from 'buffer'
import { makeDirs } from './fs-tree'

const stream = { write: (line: string) => void console.debug(line), isTTY: false }
Object.assign(globalThis, {
  global: globalThis,
  Buffer,
  setImmediate: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    setTimeout(fn, 0, ...args),
  clearImmediate: (id: number) => clearTimeout(id),
  __dirname: '/app/out/main',
  process: {
    env: {},
    argv: ['clara-office'],
    platform: 'linux',
    arch: 'wasm32',
    pid: 1,
    version: 'v22.0.0',
    versions: { node: '22.0.0' },
    resourcesPath: '/app',
    stdout: stream,
    stderr: stream,
    execPath: '/app/clara-office',
    cwd: () => '/',
    on() {},
    once() {},
    off() {},
    emitWarning() {},
    getuid: () => 0,
    uptime: () => performance.now() / 1000,
    memoryUsage: () => ({ rss: 0, heapUsed: 0, heapTotal: 0, external: 0 }),
    hrtime: Object.assign(() => [0, 0], {
      bigint: () => BigInt(Math.round(performance.now() * 1e6)),
    }),
    nextTick: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
      queueMicrotask(() => fn(...args)),
  },
})
for (const dir of [
  '/tmp',
  '/work',
  '/home/.app',
  '/home/Documents',
  '/home/Downloads',
  '/app/assets',
])
  makeDirs(dir)
