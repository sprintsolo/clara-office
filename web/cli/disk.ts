import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readSync,
  statSync,
  writeSync,
  type BigIntStats,
} from 'node:fs'
import { Fd, wasi } from '@bjorn3/browser_wasi_shim'

const ERRNO: Readonly<Record<string, number>> = {
  EACCES: wasi.ERRNO_ACCES,
  EBUSY: wasi.ERRNO_BUSY,
  EDQUOT: wasi.ERRNO_DQUOT,
  EEXIST: wasi.ERRNO_EXIST,
  EISDIR: wasi.ERRNO_ISDIR,
  ELOOP: wasi.ERRNO_LOOP,
  EMFILE: wasi.ERRNO_MFILE,
  ENAMETOOLONG: wasi.ERRNO_NAMETOOLONG,
  ENOENT: wasi.ERRNO_NOENT,
  ENOSPC: wasi.ERRNO_NOSPC,
  ENOTDIR: wasi.ERRNO_NOTDIR,
  EPERM: wasi.ERRNO_PERM,
  EROFS: wasi.ERRNO_ROFS,
}
const errno = (error: unknown): number =>
  ERRNO[(error as NodeJS.ErrnoException).code ?? ''] ?? wasi.ERRNO_IO

function filestat(stat: BigIntStats): wasi.Filestat {
  const type = stat.isDirectory() ? wasi.FILETYPE_DIRECTORY : wasi.FILETYPE_REGULAR_FILE
  const found = new wasi.Filestat(stat.ino, type, stat.size)
  found.mtim = stat.mtimeNs
  return found
}

class DiskFile extends Fd {
  private position = 0n
  constructor(private readonly fd: number) {
    super()
  }
  override fd_fdstat_get() {
    return { ret: 0, fdstat: new wasi.Fdstat(wasi.FILETYPE_REGULAR_FILE, 0) }
  }
  override fd_filestat_get() {
    try {
      return { ret: 0, filestat: filestat(fstatSync(this.fd, { bigint: true })) }
    } catch (error) {
      return { ret: errno(error), filestat: null }
    }
  }
  override fd_filestat_set_size(size: bigint): number {
    try {
      ftruncateSync(this.fd, Number(size))
      return 0
    } catch (error) {
      return errno(error)
    }
  }
  override fd_pread(size: number, offset: bigint) {
    try {
      const data = new Uint8Array(size)
      return { ret: 0, data: data.subarray(0, readSync(this.fd, data, 0, size, offset)) }
    } catch (error) {
      return { ret: errno(error), data: new Uint8Array() }
    }
  }
  override fd_read(size: number) {
    const read = this.fd_pread(size, this.position)
    this.position += BigInt(read.data.length)
    return read
  }
  override fd_pwrite(data: Uint8Array, offset: bigint) {
    try {
      return { ret: 0, nwritten: writeSync(this.fd, data, 0, data.length, Number(offset)) }
    } catch (error) {
      return { ret: errno(error), nwritten: 0 }
    }
  }
  override fd_write(data: Uint8Array) {
    const written = this.fd_pwrite(data, this.position)
    this.position += BigInt(written.nwritten)
    return written
  }
  override fd_seek(offset: bigint, whence: number) {
    const from =
      whence === wasi.WHENCE_SET
        ? 0n
        : whence === wasi.WHENCE_CUR
          ? this.position
          : fstatSync(this.fd, { bigint: true }).size
    if (from + offset < 0n) return { ret: wasi.ERRNO_INVAL, offset: 0n }
    this.position = from + offset
    return { ret: 0, offset: this.position }
  }
  override fd_tell() {
    return { ret: 0, offset: this.position }
  }
  override fd_sync(): number {
    try {
      fsyncSync(this.fd)
      return 0
    } catch (error) {
      return errno(error)
    }
  }
  override fd_close(): number {
    closeSync(this.fd)
    return 0
  }
}

export class Disk extends Fd {
  constructor(private readonly toHost: (path: string) => string) {
    super()
  }
  override fd_prestat_get() {
    return { ret: 0, prestat: wasi.Prestat.dir('/') }
  }
  override fd_fdstat_get() {
    return { ret: 0, fdstat: new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0) }
  }
  override path_filestat_get(_flags: number, path: string) {
    try {
      return { ret: 0, filestat: filestat(statSync(this.toHost(`/${path}`), { bigint: true })) }
    } catch (error) {
      return { ret: errno(error), filestat: null }
    }
  }
  override path_open(_dirflags: number, path: string, oflags: number, rights: bigint) {
    const has = (flag: number) => (oflags & flag) === flag
    const may = (right: number) => (rights & BigInt(right)) !== 0n
    const access = !may(wasi.RIGHTS_FD_WRITE)
      ? constants.O_RDONLY
      : may(wasi.RIGHTS_FD_READ)
        ? constants.O_RDWR
        : constants.O_WRONLY
    try {
      const flags =
        access |
        (has(wasi.OFLAGS_CREAT) ? constants.O_CREAT : 0) |
        (has(wasi.OFLAGS_EXCL) ? constants.O_EXCL : 0) |
        (has(wasi.OFLAGS_TRUNC) ? constants.O_TRUNC : 0)
      return { ret: 0, fd_obj: new DiskFile(openSync(this.toHost(`/${path}`), flags, 0o666)) }
    } catch (error) {
      return { ret: errno(error), fd_obj: null }
    }
  }
}
