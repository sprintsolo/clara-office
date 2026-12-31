/** The part of `node:fs` the editors' main-process code uses, over ../fs-tree. */
import { Buffer } from 'buffer'
import EventEmitter from 'events'
import { unavailable } from '../unavailable'
import {
  Directory,
  File,
  FsError,
  fileClosed,
  fileOpened,
  freeUnlessOpen,
  grown,
  lookup,
  makeDirs,
  mtimeOf,
  parentOf,
  replaceBytes,
  touch,
} from '../fs-tree'

type Data = string | ArrayBufferView | ArrayBuffer
type Options =
  | string
  | {
      encoding?: string | null
      flag?: string
      recursive?: boolean
      force?: boolean
      withFileTypes?: boolean
      start?: number
      end?: number
    }
  | null
  | undefined

export const constants = {
  F_OK: 0,
  X_OK: 1,
  W_OK: 2,
  R_OK: 4,
  COPYFILE_EXCL: 1,
  COPYFILE_FICLONE: 2,
  COPYFILE_FICLONE_FORCE: 4,
  O_RDONLY: 0,
  O_WRONLY: 1,
  O_RDWR: 2,
  O_CREAT: 64,
  O_EXCL: 128,
  O_TRUNC: 512,
  O_APPEND: 1024,
}

const text = (path: unknown): string => {
  if (path instanceof URL) return decodeURIComponent(path.pathname)
  return String(path)
}
const encodingOf = (options: Options) => (typeof options === 'string' ? options : options?.encoding)
const bytesOf = (data: Data, encoding = 'utf8'): Uint8Array =>
  typeof data === 'string'
    ? Buffer.from(data, encoding as BufferEncoding)
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

function need(path: string, syscall: string): Directory | File {
  if (!path) throw new FsError('ENOENT', syscall, path)
  const node = lookup(path)
  if (node) return node as Directory | File
  parentOf(path, syscall)
  throw new FsError('ENOENT', syscall, path)
}
function needFile(path: string, syscall: string): File {
  const node = need(path, syscall)
  if (node instanceof Directory) throw new FsError('EISDIR', syscall, path)
  return node
}

class Stats {
  readonly size: number
  readonly mtimeMs: number
  readonly ino: number
  readonly dev = 1
  readonly nlink = 1
  readonly uid = 0
  readonly gid = 0
  readonly mode: number
  private readonly directory: boolean
  constructor(node: Directory | File) {
    this.directory = node instanceof Directory
    this.size = node instanceof File ? node.data.byteLength : 0
    this.mtimeMs = mtimeOf(node)
    this.ino = Number(node.ino)
    this.mode = this.directory ? 0o40755 : 0o100644
  }
  get mtime() {
    return new Date(this.mtimeMs)
  }
  get ctime() {
    return this.mtime
  }
  get birthtime() {
    return this.mtime
  }
  get ctimeMs() {
    return this.mtimeMs
  }
  get birthtimeMs() {
    return this.mtimeMs
  }
  isDirectory() {
    return this.directory
  }
  isFile() {
    return !this.directory
  }
  isSymbolicLink() {
    return false
  }
}

export const existsSync = (path: unknown): boolean => {
  try {
    return !!need(text(path), 'access')
  } catch {
    return false
  }
}
export const accessSync = (path: unknown): void => void need(text(path), 'access')
export const statSync = (path: unknown, options?: { throwIfNoEntry?: boolean }) => {
  if (options?.throwIfNoEntry === false && !existsSync(path)) return undefined
  return new Stats(need(text(path), 'stat'))
}
export const lstatSync = statSync
export const realpathSync = Object.assign(
  (path: unknown): string => {
    need(text(path), 'realpath')
    return text(path)
  },
  { native: (path: unknown): string => text(path) },
)
export function readFileSync(path: unknown, options?: Options): Buffer | string {
  const file = typeof path === 'number' ? descriptor(path).file : needFile(text(path), 'open')
  const encoding = encodingOf(options)
  if (!encoding) return Buffer.from(file.data)
  const { buffer, byteOffset, byteLength } = file.data
  return Buffer.from(buffer, byteOffset, byteLength).toString(encoding as BufferEncoding)
}
function put(path: string, data: Uint8Array, exclusive = false): void {
  const { dir, name } = parentOf(path, 'open')
  const existing = dir.contents.get(name)
  if (existing instanceof Directory) throw new FsError('EISDIR', 'open', path)
  if (existing && exclusive) throw new FsError('EEXIST', 'open', path)
  const file = (existing as File | undefined) ?? new File(new ArrayBuffer(0))
  replaceBytes(file, new Uint8Array(data))
  touch(file)
  if (!existing) dir.contents.set(name, file)
}
/** Writes a file the page handed over, without reporting it as saved. */
export const placeFile = (path: string, data: Data): void => put(path, bytesOf(data))
export function writeFileSync(path: unknown, data: Data, options?: Options): void {
  const flag = (typeof options === 'object' && options?.flag) || 'w'
  const bytes = bytesOf(data, encodingOf(options) ?? 'utf8')
  const fd = typeof path === 'number' ? path : openSync(path, flag)
  try {
    writeSync(fd, bytes)
  } finally {
    if (fd !== path) closeSync(fd)
  }
}
export function appendFileSync(path: unknown, data: Data, options?: Options): void {
  const fd = openSync(path, 'a')
  writeSync(fd, bytesOf(data, encodingOf(options) ?? 'utf8'))
  closeSync(fd)
}
export function mkdirSync(path: unknown, options?: Options): string | undefined {
  const target = text(path)
  if (typeof options === 'object' && options?.recursive) return makeDirs(target)
  const { dir, name } = parentOf(target, 'mkdir')
  if (dir.contents.has(name)) throw new FsError('EEXIST', 'mkdir', target)
  makeDirs(target)
}
let tempId = 0
export function mkdtempSync(prefix: string): string {
  const path = `${prefix}${(++tempId).toString(36).padStart(6, '0')}`
  makeDirs(path)
  return path
}
export function readdirSync(path: unknown, options?: Options): unknown[] {
  const node = need(text(path), 'scandir')
  if (!(node instanceof Directory)) throw new FsError('ENOTDIR', 'scandir', text(path))
  const names = [...node.contents.keys()]
  if (typeof options !== 'object' || !options?.withFileTypes) return names
  return names.map((name) => {
    const stats = new Stats(node.contents.get(name) as Directory | File)
    return Object.assign(stats, { name, parentPath: text(path), path: text(path) })
  })
}
export function unlinkSync(path: unknown): void {
  const file = needFile(text(path), 'unlink')
  const { dir, name } = parentOf(text(path), 'unlink')
  dir.contents.delete(name)
  freeUnlessOpen(file)
}
export function rmSync(path: unknown, options?: Options): void {
  const target = text(path)
  const o = typeof options === 'object' ? options : null
  const node = lookup(target)
  if (!node) {
    if (o?.force) return
    throw new FsError('ENOENT', 'rm', target)
  }
  if (node instanceof Directory && !o?.recursive) throw new FsError('ERR_FS_EISDIR', 'rm', target)
  const { dir, name } = parentOf(target, 'rm')
  dir.contents.delete(name)
  freeUnlessOpen(node)
}
export function rmdirSync(path: unknown): void {
  const node = need(text(path), 'rmdir')
  if (!(node instanceof Directory)) throw new FsError('ENOTDIR', 'rmdir', text(path))
  if (node.contents.size) throw new FsError('ENOTEMPTY', 'rmdir', text(path))
  rmSync(path, { recursive: true })
}
export function renameSync(from: unknown, to: unknown): void {
  const node = need(text(from), 'rename')
  const target = parentOf(text(to), 'rename')
  const source = parentOf(text(from), 'rename')
  const replaced = target.dir.contents.get(target.name)
  if (replaced instanceof Directory) {
    if (!(node instanceof Directory)) throw new FsError('EISDIR', 'rename', text(to))
    if (replaced.contents.size) throw new FsError('ENOTEMPTY', 'rename', text(to))
  }
  source.dir.contents.delete(source.name)
  target.dir.contents.set(target.name, node)
  if (replaced && replaced !== node) freeUnlessOpen(replaced)
  afterReplacing(text(to))
}
let afterReplacing = (_path: string): void => {}
/** Hears of a file that was put in its place whole, as GenOffice writes its settings. */
export const onReplaced = (listener: typeof afterReplacing): void =>
  void (afterReplacing = listener)
export function copyFileSync(from: unknown, to: unknown, mode = 0): void {
  put(text(to), needFile(text(from), 'copyfile').data, (mode & constants.COPYFILE_EXCL) !== 0)
}
export const linkSync = unavailable('fs.linkSync')
export const chmodSync = (): void => {}

interface Descriptor {
  file: File
  path: string
  position: number
  append: boolean
  written: boolean
}
const descriptors = new Map<number, Descriptor>()
let nextDescriptor = 10
const descriptor = (fd: number): Descriptor => {
  const found = descriptors.get(fd)
  if (!found) throw new FsError('EBADF', 'fd', String(fd))
  return found
}
export function openSync(path: unknown, flags: string | number = 'r'): number {
  const target = text(path)
  const numeric = typeof flags === 'number'
  const creates = numeric ? (flags & constants.O_CREAT) !== 0 : /[wa]/.test(flags)
  const exclusive = numeric ? (flags & constants.O_EXCL) !== 0 : flags.includes('x')
  const truncates = numeric ? (flags & constants.O_TRUNC) !== 0 : flags.startsWith('w')
  if (creates && (exclusive || truncates || !existsSync(target)))
    put(target, new Uint8Array(0), exclusive)
  const file = needFile(target, 'open')
  const fd = nextDescriptor++
  fileOpened(file)
  descriptors.set(fd, {
    file,
    path: target,
    position: 0,
    append: numeric ? (flags & constants.O_APPEND) !== 0 : flags.startsWith('a'),
    written: false,
  })
  return fd
}
export function closeSync(fd: number): void {
  const { file } = descriptor(fd)
  descriptors.delete(fd)
  fileClosed(file)
}
export const fsyncSync = (fd: number): void => void descriptor(fd)
export const fstatSync = (fd: number) => new Stats(descriptor(fd).file)
export function readSync(
  fd: number,
  buffer: Uint8Array,
  offset = 0,
  length = buffer.byteLength - offset,
  position: number | null = null,
): number {
  const d = descriptor(fd)
  const start = position ?? d.position
  const chunk = d.file.data.subarray(start, start + length)
  buffer.set(chunk, offset)
  if (position === null) d.position += chunk.byteLength
  return chunk.byteLength
}
export function writeSync(
  fd: number,
  data: Data,
  offset?: number | null,
  length?: number | string,
  position: number | null = null,
): number {
  // A string is followed by its position and encoding, not by an offset and a length.
  if (typeof data === 'string')
    return writeSync(fd, bytesOf(data, String(length ?? 'utf8')), 0, undefined, offset)
  return writeBytes(fd, bytesOf(data), offset ?? 0, length as number | undefined, position)
}
function writeBytes(
  fd: number,
  all: Uint8Array,
  offset: number,
  length: number | undefined,
  position: number | null,
): number {
  const d = descriptor(fd)
  const chunk = all.subarray(offset, length === undefined ? undefined : offset + length)
  const start = d.append ? d.file.data.byteLength : (position ?? d.position)
  d.file.data = grown(d.file.data, start + chunk.byteLength)
  d.file.data.set(chunk, start)
  if (position === null) d.position = start + chunk.byteLength
  d.written = true
  touch(d.file)
  return chunk.byteLength
}

/** Whole-file "streams": the bytes are already in memory, so one chunk is enough. */
export function createReadStream(path: unknown, options?: Options): EventEmitter {
  const stream = new EventEmitter()
  queueMicrotask(() => {
    try {
      const o = typeof options === 'object' ? options : null
      const data = readFileSync(path) as Buffer
      stream.emit(
        'data',
        data.subarray(o?.start ?? 0, o?.end === undefined ? undefined : o.end + 1),
      )
      stream.emit('end')
      stream.emit('close')
    } catch (error) {
      stream.emit('error', error)
    }
  })
  return stream
}
export interface WriteTarget {
  write(chunk: Uint8Array): void
  end(): void
}
export function createWriteStream(path: unknown): WriteTarget {
  const fd = openSync(path, 'w')
  return { write: (chunk) => void writeSync(fd, chunk), end: () => closeSync(fd) }
}
export const watch = () => Object.assign(new EventEmitter(), { close() {} })
export const watchFile = (): void => {}
export const unwatchFile = (): void => {}

class FileHandle {
  constructor(readonly fd: number) {}
  async read(target?: unknown, offset?: number, length?: number, position?: number | null) {
    if (target && !ArrayBuffer.isView(target)) {
      const o = target as {
        buffer?: Uint8Array
        offset?: number
        length?: number
        position?: number | null
      }
      const buffer = o.buffer ?? Buffer.alloc(16384)
      return {
        bytesRead: readSync(this.fd, buffer, o.offset, o.length, o.position ?? null),
        buffer,
      }
    }
    const buffer = (target as Uint8Array | undefined) ?? Buffer.alloc(16384)
    return { bytesRead: readSync(this.fd, buffer, offset, length, position ?? null), buffer }
  }
  async write(data: Data, offset?: number, length?: number, position?: number | null) {
    return {
      bytesWritten: writeSync(this.fd, data, offset, length, position ?? null),
      buffer: data,
    }
  }
  async writeFile(data: Data) {
    writeSync(this.fd, data)
  }
  async appendFile(data: Data) {
    writeSync(this.fd, data)
  }
  async readFile(options?: Options) {
    return readFileSync(this.fd, options)
  }
  async stat() {
    return fstatSync(this.fd)
  }
  async sync() {}
  async datasync() {}
  async chmod() {}
  async close() {
    const { path, file, written } = descriptor(this.fd)
    closeSync(this.fd)
    if (written) await beforeLanding(path, () => new Uint8Array(file.data))
  }
  [Symbol.asyncDispose]() {
    return this.close()
  }
}

type BeforeLanding = (path: string, copyBytes: () => Uint8Array<ArrayBuffer>) => Promise<void>
let beforeLanding: BeforeLanding = async () => {}
export const onBeforeLanding = (ask: BeforeLanding): void => void (beforeLanding = ask)

const later =
  <A extends unknown[], R>(fn: (...args: A) => R) =>
  async (...args: A): Promise<R> =>
    fn(...args)
export const promises = {
  access: later(accessSync),
  appendFile: later(appendFileSync),
  chmod: later(chmodSync),
  async copyFile(from: unknown, to: unknown, mode?: number) {
    await beforeLanding(text(to), () => new Uint8Array(needFile(text(from), 'copyfile').data))
    copyFileSync(from, to, mode)
  },
  lstat: later(statSync),
  mkdir: later(mkdirSync),
  mkdtemp: later(mkdtempSync),
  readdir: later(readdirSync),
  readFile: later(readFileSync),
  realpath: later(realpathSync),
  async rename(from: unknown, to: unknown) {
    const node = need(text(from), 'rename')
    if (node instanceof File) await beforeLanding(text(to), () => new Uint8Array(node.data))
    renameSync(from, to)
  },
  rm: later(rmSync),
  rmdir: later(rmdirSync),
  stat: later(statSync),
  unlink: later(unlinkSync),
  async writeFile(path: unknown, data: Data, options?: Options) {
    if (typeof path !== 'number')
      await beforeLanding(
        text(path),
        () => new Uint8Array(bytesOf(data, encodingOf(options) ?? 'utf8')),
      )
    writeFileSync(path, data, options)
  },
  open: async (path: unknown, flags?: string | number) => new FileHandle(openSync(path, flags)),
  constants,
}
export default {
  constants,
  promises,
  existsSync,
  accessSync,
  statSync,
  lstatSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  unlinkSync,
  rmSync,
  rmdirSync,
  renameSync,
  copyFileSync,
  chmodSync,
  openSync,
  closeSync,
  fsyncSync,
  fstatSync,
  readSync,
  writeSync,
  createReadStream,
  createWriteStream,
  watch,
}
