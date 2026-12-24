import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { makeDirs, onFileWritten } from '../runtime/fs-tree'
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

test('a finished save is reported once, under its final name', () => {
  makeDirs('/work')
  const seen: string[] = []
  const stop = onFileWritten((path) => seen.push(path))
  webFs.placeFile('/work/opened.xlsx', 'bytes from the page')
  const fd = webFs.openSync('/work/opened.xlsx.1.tmp', 'w')
  webFs.writeSync(fd, 'part one')
  webFs.writeSync(fd, 'part two')
  webFs.closeSync(fd)
  webFs.renameSync('/work/opened.xlsx.1.tmp', '/work/opened.xlsx')
  stop()
  expect(seen).toEqual(['/work/opened.xlsx.1.tmp', '/work/opened.xlsx'])
})
