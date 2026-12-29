/** Node globals for the worker. */
import './network'
import './node/buffer'
import { Buffer } from 'buffer'
import { makeDirs } from './fs-tree'
import { onMac } from './language'
import { clearImmediate, setImmediate } from './node/timers'

const stream = { write: (line: string) => void console.debug(line), isTTY: false }
Object.assign(globalThis, {
  global: globalThis,
  Buffer,
  setImmediate,
  clearImmediate,
  __dirname: '/app/out/main',
  process: {
    env: {},
    argv: ['clara-office'],
    platform: onMac ? 'darwin' : 'linux',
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
