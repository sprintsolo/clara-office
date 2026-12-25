/**
 * Loaded before the command (`node --require`), it gives the command the path rules of Windows on
 * another system: `path`, `url`, `os` and `process` answer as they do there, and the files of
 * C:\ and \\server\share are in the folder WINDOWS_DISK. Nothing else of Windows is imitated.
 */
const Module = require('node:module')
const { mkdirSync } = require('node:fs')
const { pathToFileURL } = require('node:url')
const { win32 } = require('node:path')

const disk = process.env.WINDOWS_DISK
const home = process.env.USERPROFILE
const [drive] = home.split('\\')
const folder = process.env.WINDOWS_CWD
process.cwd = () => folder
Object.defineProperty(process, 'platform', { value: 'win32' })

function real(path) {
  if (typeof path !== 'string' || path.replaceAll('\\', '/').startsWith(`${disk}/`))
    return typeof path === 'string' ? path.replaceAll('\\', '/') : path
  const full = win32.resolve(path)
  const inside = full.startsWith('\\\\') ? full.slice(2) : full.replace(':', '')
  // Windows refuses these characters in a name, and a colon outside the drive.
  if (/[<>:"|?*]/.test(inside))
    throw Object.assign(new Error(`EINVAL: invalid name, '${full}'`), { code: 'EINVAL' })
  return `${disk}/${inside.replaceAll('\\', '/')}`
}
function named(path) {
  if (typeof path !== 'string' || !path.startsWith(`${disk}/`)) return path
  const [first, ...rest] = path.slice(disk.length + 1).split('/')
  return [first.length === 1 ? `${first}:` : `\\\\${first}`, ...rest].join('\\')
}

const TWO_PATHS = /^(?:rename|copyFile|cp|link|symlink)(?:Sync)?$/
const ANSWERS_A_PATH = /^(?:realpath|mkdtemp|readlink)(?:Sync)?$/
const onDisk = (fs) =>
  Object.fromEntries(
    Object.entries(fs).map(([name, value]) => {
      if (typeof value !== 'function' || /^[A-Z]/.test(name)) return [name, value]
      const call = (first, second, ...rest) => {
        const answer = value(real(first), TWO_PATHS.test(name) ? real(second) : second, ...rest)
        if (!ANSWERS_A_PATH.test(name)) return answer
        return answer instanceof Promise ? answer.then(named) : named(answer)
      }
      if (value.native) call.native = (path) => named(value.native(real(path)))
      return [name, call]
    }),
  )

const promises = onDisk(require('node:fs/promises'))
const url = require('node:url')
const os = require('node:os')
const childProcess = require('node:child_process')
const WINDOWS = {
  path: win32,
  'path/win32': win32,
  fs: { ...onDisk(require('node:fs')), promises },
  'fs/promises': promises,
  url: {
    ...url,
    fileURLToPath: (from) => url.fileURLToPath(from, { windows: true }),
    pathToFileURL: (path) => url.pathToFileURL(named(path), { windows: true }),
  },
  os: { ...os, homedir: () => home, tmpdir: () => process.env.TEMP },
  child_process: {
    ...childProcess,
    spawn: (command, args, options) => childProcess.spawn(command, args.map(real), options),
  },
}
const load = Module._load
Module._load = function (request, ...rest) {
  return WINDOWS[request.replace(/^node:/, '')] ?? load.call(this, request, ...rest)
}
Module.registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith(`file:///${drive}/`)
        ? pathToFileURL(real(url.fileURLToPath(specifier, { windows: true }))).href
        : specifier,
      context,
    ),
})
mkdirSync(real(process.env.TEMP), { recursive: true })
