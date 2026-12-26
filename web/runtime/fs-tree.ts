/**
 * The in-memory disk. Node's `fs` (./node/fs.ts) and the engine's WASI imports
 * (./engine.ts) work on the same tree, so a path means the same file to both.
 */
import { Directory, File, OpenDirectory, OpenFile, type Inode } from '@bjorn3/browser_wasi_shim'

export { Directory, File }

export const root = new Directory(new Map())

const mtimes = new WeakMap<Inode, number>()
export const touch = (node: Inode): void => void mtimes.set(node, Date.now())
export const mtimeOf = (node: Inode): number => mtimes.get(node) ?? 0

export class FsError extends Error {
  constructor(
    readonly code: string,
    readonly syscall: string,
    readonly path: string,
  ) {
    super(`${code}: ${syscall} '${path}'`)
  }
}

export const partsOf = (path: string): string[] => {
  const out: string[] = []
  for (const part of String(path).split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out
}

export function lookup(path: string, from: Directory = root): Inode | null {
  let node: Inode = from
  for (const part of partsOf(path)) {
    if (!(node instanceof Directory)) return null
    const next = node.contents.get(part)
    if (!next) return null
    node = next
  }
  return node
}

export function parentOf(path: string, syscall: string): { dir: Directory; name: string } {
  const parts = partsOf(path)
  const name = parts.pop()
  if (name === undefined) throw new FsError('EPERM', syscall, path)
  const dir = lookup(parts.join('/'))
  if (!dir) throw new FsError('ENOENT', syscall, path)
  if (!(dir instanceof Directory)) throw new FsError('ENOTDIR', syscall, path)
  return { dir, name }
}

/** Makes the missing folders of a path and returns the first of them, as `fs.mkdir` does. */
export function makeDirs(path: string): string | undefined {
  let dir = root
  let at = ''
  let first: string | undefined
  for (const part of partsOf(path)) {
    at += `/${part}`
    let next = dir.contents.get(part)
    if (!next) {
      const created = new Directory(new Map())
      ;(created as unknown as { parent: Directory }).parent = dir
      touch(created)
      dir.contents.set(part, created)
      next = created
      first ??= at
    }
    if (!(next instanceof Directory)) throw new FsError('ENOTDIR', 'mkdir', path)
    dir = next
  }
  return first
}

const watchers = new Set<(path: string) => void>()
/** Called with the path of every file whose content was just completed by a write or a rename. */
export function onFileWritten(listener: (path: string) => void): () => void {
  watchers.add(listener)
  return () => watchers.delete(listener)
}
export function fileWritten(path: string): void {
  const full = `/${partsOf(path).join('/')}`
  for (const listener of watchers) listener(full)
}

// The WASI shim reallocates to the exact size on every append, which makes
// writing a large workbook quadratic: grow the backing buffer geometrically.
type OpenFileInternals = { file: File & { readonly: boolean }; file_pos: bigint }
;(OpenFile.prototype as unknown as { fd_write: unknown }).fd_write = function (
  this: OpenFileInternals,
  data: Uint8Array,
) {
  if (this.file.readonly) return { ret: 8, nwritten: 0 }
  const start = Number(this.file_pos)
  this.file.data = grown(this.file.data, start + data.byteLength)
  this.file.data.set(data, start)
  this.file_pos += BigInt(data.byteLength)
  touch(this.file)
  return { ret: 0, nwritten: data.byteLength }
}

type OwnBuffer = ArrayBuffer & {
  /** Moves the bytes and frees the old memory at once. TypeScript describes it from ES2024 on. */
  transfer(size: number): ArrayBuffer
}
const bufferOf = (data: Uint8Array) => data.buffer as OwnBuffer

export function grown(current: Uint8Array, end: number): Uint8Array {
  if (end <= current.byteLength) return current
  if (current.byteOffset === 0 && end <= current.buffer.byteLength)
    return new Uint8Array(current.buffer, 0, end)
  const size = Math.max(end, current.byteLength * 2, 1 << 16)
  return new Uint8Array(bufferOf(current).transfer(size), 0, end)
}

const timesOpen = new WeakMap<Inode, number>()
export const fileOpened = (file: Inode): void =>
  void timesOpen.set(file, (timesOpen.get(file) ?? 0) + 1)
export function fileClosed(file: Inode): void {
  const left = (timesOpen.get(file) ?? 1) - 1
  if (left) timesOpen.set(file, left)
  else timesOpen.delete(file)
}
export function replaceBytes(file: File, bytes: Uint8Array): void {
  bufferOf(file.data).transfer(0)
  file.data = bytes
}
/**
 * Frees the memory of a deleted file, as a disk does. A garbage collection may come much later, because these bytes are
 * outside the heap that it watches. A file that is still open keeps its bytes.
 */
export function freeDeleted(node: Inode): void {
  if (node instanceof Directory) node.contents.forEach(freeDeleted)
  else if (node instanceof File && !timesOpen.has(node)) replaceBytes(node, new Uint8Array(0))
}

type FileInternals = { path_open(...how: unknown[]): { fd_obj: { file: File } | null } }
const fileProto = File.prototype as unknown as FileInternals
const openFile = fileProto.path_open
fileProto.path_open = function (this: File, ...how) {
  const result = openFile.apply(this as unknown as FileInternals, how)
  if (result.fd_obj) fileOpened(this)
  return result
}
OpenFile.prototype.fd_close = function (this: OpenFile) {
  fileClosed(this.file)
  return 0
}

// The shim indexes a live directory by cookie, so Rust's remove_dir_all, which
// deletes while it iterates, skips entries: list from a snapshot instead.
type OpenDirectoryInternals = { dir: Directory; listing?: Map<string, Inode> }
const dirProto = OpenDirectory.prototype as unknown as {
  fd_readdir_single(this: OpenDirectoryInternals, cookie: bigint): unknown
}
const readdirSingle = dirProto.fd_readdir_single
dirProto.fd_readdir_single = function (cookie) {
  if (cookie === 0n || !this.listing) this.listing = new Map(this.dir.contents)
  const live = this.dir.contents
  this.dir.contents = this.listing
  try {
    return readdirSingle.call(this, cookie)
  } finally {
    this.dir.contents = live
  }
}
type DirectoryInternals = {
  dir: Directory
  path_unlink_file(path: string): number
}
const directoryProto = OpenDirectory.prototype as unknown as DirectoryInternals
const unlinkFile = directoryProto.path_unlink_file
directoryProto.path_unlink_file = function (this: DirectoryInternals, path) {
  const file = lookup(path, this.dir)
  const error = unlinkFile.call(this, path)
  if (!error && file) freeDeleted(file)
  return error
}
