import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { type File, lookup, makeDirs } from '../runtime/fs-tree'
import { onBeforeLanding } from '../runtime/node/fs'
import * as webFs from '../runtime/node/fs'

type Fs = typeof nodeFs
/** Runs `script` on Node's file system and on ours; results and error codes must agree. */
function sameAsNode(script: (fs: Fs, dir: string) => unknown): void {
  const nodeDir = nodeFs.mkdtempSync(join(tmpdir(), 'web-fs-'))
  makeDirs('/t')
  const webDir = webFs.mkdtempSync('/t/x-')
  const outcome = (fs: Fs, dir: string) => {
    try {
      return { value: script(fs, dir) }
    } catch (error) {
      return { code: (error as NodeJS.ErrnoException).code }
    }
  }
  expect(outcome(webFs as unknown as Fs, webDir)).toEqual(outcome(nodeFs, nodeDir))
  nodeFs.rmSync(nodeDir, { recursive: true })
}
const text = (fs: Fs, path: string) => fs.readFileSync(path, 'utf8')

test('writes, reads, appends and copies', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, '가나다')
    fs.appendFileSync(`${d}/a`, '라')
    fs.copyFileSync(`${d}/a`, `${d}/b`)
    fs.writeFileSync(`${d}/a`, 'x')
    return [
      text(fs, `${d}/a`),
      text(fs, `${d}/b`),
      fs.statSync(`${d}/b`).size,
      fs.readdirSync(d).sort(),
    ]
  })
})

test('a read is a copy: changing it leaves the file alone', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, 'abc')
    fs.readFileSync(`${d}/a`)[0] = 0
    return text(fs, `${d}/a`)
  })
})

test('descriptors keep positions, positioned writes do not move them', () => {
  sameAsNode((fs, d) => {
    const fd = fs.openSync(`${d}/a`, 'w+')
    fs.writeSync(fd, Buffer.from('hello world'))
    fs.writeSync(fd, Buffer.from('J'), 0, 1, 0)
    fs.writeSync(fd, Buffer.from('!'))
    const chunk = Buffer.alloc(4)
    const count = fs.readSync(fd, chunk, 0, 4, 9)
    fs.closeSync(fd)
    return [text(fs, `${d}/a`), count, chunk.toString()]
  })
})

test('rename replaces the target', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, 'new')
    fs.writeFileSync(`${d}/b`, 'old')
    fs.renameSync(`${d}/a`, `${d}/b`)
    return [fs.existsSync(`${d}/a`), text(fs, `${d}/b`)]
  })
})

test('strings go where Node puts them: position, encoding, append flag', () => {
  sameAsNode((fs, d) => {
    const fd = fs.openSync(`${d}/a`, 'w')
    fs.writeSync(fd, 'hello world')
    const written = fs.writeSync(fd, 'J', 0, 'utf8')
    fs.closeSync(fd)
    fs.writeFileSync(`${d}/b`, 'one')
    fs.writeFileSync(`${d}/b`, 'two', { flag: 'a' })
    fs.appendFileSync(`${d}/b`, 'dGhyZWU=', 'base64')
    const { O_WRONLY, O_CREAT, O_APPEND } = fs.constants
    const log = fs.openSync(`${d}/b`, O_WRONLY | O_CREAT | O_APPEND)
    fs.writeSync(log, Buffer.from('!'))
    fs.closeSync(log)
    return [written, text(fs, `${d}/a`), text(fs, `${d}/b`)]
  })
})

test('a file never replaces a folder', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, 'file')
    fs.mkdirSync(`${d}/dir/deep`, { recursive: true })
    const codes = [`${d}/dir`, `${d}/none/a`].map((target) => {
      try {
        return fs.renameSync(`${d}/a`, target)
      } catch (error) {
        return (error as NodeJS.ErrnoException).code
      }
    })
    return [codes, text(fs, `${d}/a`), fs.existsSync(`${d}/dir/deep`), fs.existsSync('')]
  })
})

test('mkdir names the first folder it made', () => {
  sameAsNode((fs, d) => [
    fs.mkdirSync(`${d}/p/q/r`, { recursive: true })?.slice(d.length),
    fs.mkdirSync(`${d}/p/q/r`, { recursive: true }),
  ])
})

test('errors carry the codes the editors branch on', () => {
  const failing: ((fs: Fs, d: string) => unknown)[] = [
    (fs, d) => fs.readFileSync(`${d}/none`),
    (fs, d) => fs.statSync(`${d}/none`),
    (fs, d) => fs.writeFileSync(`${d}/none/a`, ''),
    (fs, d) => fs.readFileSync(d),
    (fs, d) => fs.unlinkSync(`${d}/none`),
    (fs, d) => fs.mkdirSync(d),
    (fs, d) => fs.readdirSync(`${d}/none`),
    (fs, d) => (fs.writeFileSync(`${d}/a`, ''), fs.openSync(`${d}/a`, 'wx')),
    (fs, d) => (
      fs.writeFileSync(`${d}/a`, ''),
      fs.copyFileSync(`${d}/a`, `${d}/a2`, 0),
      fs.copyFileSync(`${d}/a`, `${d}/a2`, 1)
    ),
    (fs, d) => (fs.mkdirSync(`${d}/n/m`, { recursive: true }), fs.rmdirSync(`${d}/n`)),
    (fs, d) => fs.rmSync(`${d}/none`, { force: true }),
    (fs, d) => fs.rmSync(d),
    (fs) => fs.statSync(''),
    (fs, d) => (fs.writeFileSync(`${d}/a`, ''), fs.statSync(`${d}/a/b`)),
    (fs, d) => (fs.writeFileSync(`${d}/a`, ''), fs.rmdirSync(`${d}/a`)),
  ]
  for (const script of failing) sameAsNode(script)
})

test('a file lands after everyone agreed, once and under its final name', async () => {
  makeDirs('/work')
  makeDirs('/tmp')
  const { promises: disk } = webFs
  const asked: string[] = []
  onBeforeLanding(async (path, bytes) => {
    asked.push(`${path}: ${Buffer.from(bytes()).toString()}`)
    if (path.endsWith('refused.xlsx')) throw new Error('no room')
  })
  webFs.placeFile('/work/refused.xlsx', 'old')

  await disk.writeFile('/work/a.csv', 'direct')
  await disk.writeFile('/tmp/b', 'renamed')
  await disk.rename('/tmp/b', '/work/b.xlsx')
  await disk.writeFile('/tmp/c', 'new')
  await expect(disk.rename('/tmp/c', '/work/refused.xlsx')).rejects.toThrow('no room')
  await expect(disk.writeFile('/work/refused.xlsx', 'new')).rejects.toThrow('no room')
  const film = await disk.open('/work/film.mp4', 'w')
  await film.write(Buffer.from('fi'))
  await film.write(Buffer.from('lm'))
  await film.close()
  const read = await disk.open('/work/film.mp4', 'r+')
  await read.close()
  onBeforeLanding(async () => {})

  expect(asked).toEqual([
    '/work/a.csv: direct',
    '/tmp/b: renamed',
    '/work/b.xlsx: renamed',
    '/tmp/c: new',
    '/work/refused.xlsx: new',
    '/work/refused.xlsx: new',
    '/work/film.mp4: film',
  ])
  expect(webFs.readFileSync('/work/refused.xlsx', 'utf8')).toBe('old')
  expect(webFs.readFileSync('/tmp/c', 'utf8')).toBe('new')
})

const FREED = { detached: true }
const bufferOf = (path: string) => (lookup(path) as File).data.buffer

test('deleting, replacing and growing a file frees its memory at once', () => {
  makeDirs('/free/folder')
  const names = ['unlinked', 'removed', 'folder/inside', 'written', 'renamed-over', 'grown']
  for (const name of [...names, 'newer']) webFs.writeFileSync(`/free/${name}`, name)
  const buffers = names.map((name) => bufferOf(`/free/${name}`))

  webFs.unlinkSync('/free/unlinked')
  webFs.rmSync('/free/removed')
  webFs.rmSync('/free/folder', { recursive: true })
  webFs.writeFileSync('/free/written', 'again')
  webFs.renameSync('/free/newer', '/free/renamed-over')
  webFs.appendFileSync('/free/grown', 'x'.repeat(100_000))

  for (const [index, buffer] of buffers.entries()) expect(buffer, names[index]).toMatchObject(FREED)
  expect(webFs.readFileSync('/free/written', 'utf8')).toBe('again')
  expect(webFs.readFileSync('/free/renamed-over', 'utf8')).toBe('newer')
  expect(webFs.readFileSync('/free/grown', 'utf8')).toBe(`grown${'x'.repeat(100_000)}`)
})

test('an open file can be read after it was deleted or replaced', () => {
  for (const remove of ['unlink', 'rename'])
    sameAsNode((fs, d) => {
      fs.writeFileSync(`${d}/a`, 'still here')
      fs.writeFileSync(`${d}/b`, 'another')
      const [first, second] = [fs.openSync(`${d}/a`, 'r'), fs.openSync(`${d}/a`, 'r')]
      fs.closeSync(first)
      if (remove === 'unlink') fs.unlinkSync(`${d}/a`)
      else fs.renameSync(`${d}/b`, `${d}/a`)
      const read = Buffer.alloc(10)
      fs.readSync(second, read)
      fs.closeSync(second)
      return read.toString()
    })
})

test('a file renamed onto itself keeps its bytes', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, 'same')
    fs.renameSync(`${d}/a`, `${d}/a`)
    return text(fs, `${d}/a`)
  })
})

test('what was read stays when the file is written again and deleted', () => {
  sameAsNode((fs, d) => {
    fs.writeFileSync(`${d}/a`, 'first')
    const read = fs.readFileSync(`${d}/a`)
    fs.writeFileSync(`${d}/a`, 'later')
    fs.unlinkSync(`${d}/a`)
    return read.toString()
  })
})
