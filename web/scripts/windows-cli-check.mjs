/**
 * Verifies the globally installed clara-office CLI and MCP server on Windows
 * paths containing drive letters, spaces, and Korean characters.
 */
import assert from 'node:assert/strict'
import { execSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { dirname, join, parse, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const samples = join(repo, 'web', 'tests', 'samples')
const work = fs.mkdtempSync(join(os.tmpdir(), 'clara \ud655\uc778-'))
const docs = join(work, '\ud55c\uae00 \ud3f4\ub354')
fs.mkdirSync(docs, { recursive: true })

function zipCrcs(file) {
  const bytes = fs.readFileSync(file)
  const found = {}
  const eocd = bytes.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  for (let at = bytes.readUInt32LE(eocd + 16); bytes.readUInt32LE(at) === 0x02014b50;) {
    const nameLen = bytes.readUInt16LE(at + 28)
    const extraLen = bytes.readUInt16LE(at + 30)
    const commentLen = bytes.readUInt16LE(at + 32)
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLen)
    if (!name.endsWith('/')) found[name] = bytes.readUInt32LE(at + 16)
    at += 46 + nameLen + extraLen + commentLen
  }
  return found
}

function changedParts(before, after) {
  const left = zipCrcs(before)
  const right = zipCrcs(after)
  return [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter((name) => left[name] !== right[name])
    .sort()
    .join(', ')
}

function runCli(args, { cwd = docs, env = {}, input } = {}) {
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'clara-office', ...args, '--json'], {
          cwd,
          input,
          encoding: 'utf8',
          env: { ...process.env, ...env },
        })
      : spawnSync('clara-office', [...args, '--json'], {
          cwd,
          input,
          encoding: 'utf8',
          env: { ...process.env, ...env },
        })
  assert.equal(res.error, undefined, String(res.error))
  try {
    return JSON.parse(res.stdout)
  } catch {
    throw new Error(`Non-JSON CLI output (code ${res.status}): ${res.stdout}\n${res.stderr}`)
  }
}

try {
  console.log(`${os.version()} ${os.release()} ${os.arch()} | node ${process.version}`)
  const version = execSync(
    process.platform === 'win32' ? 'cmd /c clara-office --version' : 'clara-office --version',
    { encoding: 'utf8' },
  ).trim()
  console.log(`clara-office --version: ${version}`)
  assert.ok(version.length > 0, 'empty version')

  const ops = {
    docx: [
      {
        op: 'findReplace',
        find: '\uc6d4\ubcc4 \uc785\uace0 \uac74\uc218',
        replace: '\uc6d4\ubcc4 \uc785\uace0 \uac74\uc218(6\uc6d4\uae4c\uc9c0)',
      },
    ],
    xlsx: [{ op: 'format_range', range: 'C2', format: { bold: true } }],
    pptx: [
      {
        op: 'setText',
        target: { slide: 0, el: 'e_2' },
        paragraphs: [{ runs: [{ text: '\uc0c8\ud574 \uacc4\ud68d' }] }],
      },
    ],
  }

  const kinds = [
    ['docx', 'docs', 'report.docx', '6\uc6d4\uae4c\uc9c0', 'docProps/core.xml, word/document.xml'],
    ['xlsx', 'sheet', 'sales.xlsx', null, 'xl/styles.xml, xl/worksheets/sheet1.xml'],
    ['pptx', 'slides', 'plan.pptx', '\uc0c8\ud574 \uacc4\ud68d', 'ppt/slides/slide1.xml'],
  ]

  for (const [kind, verb, sample, word, expected] of kinds) {
    const from = join(samples, sample)
    const file = join(docs, `\uace0\uce5c ${sample}`)
    const opsFile = join(docs, `${kind}.json`)
    fs.writeFileSync(opsFile, JSON.stringify(ops[kind]))

    const variants = [
      ['drive+space+korean', file],
      ['forward-slashes', file.replaceAll(sep, '/')],
      ['relative', relative(docs, file)],
      ['drive-relative', file.slice(parse(file).root.length - 1)],
    ]
    for (const [label, target] of variants) {
      fs.copyFileSync(from, file)
      const res = runCli([verb, 'apply', target, '--ops', opsFile])
      const diff = changedParts(from, file)
      assert.equal(res.status, 'ok', `${kind} ${label}: ${JSON.stringify(res)}`)
      assert.equal(diff, expected, `${kind} ${label} changed parts: ${diff}`)
      console.log(`OK ${kind} ${label} -> ${diff}`)
    }

    const read = runCli([
      verb,
      'read',
      file,
      ...(kind === 'xlsx' ? ['--range', 'A1:C2'] : ['--full']),
    ])
    assert.equal(read.status, 'ok', `${kind} read: ${JSON.stringify(read)}`)
    if (word) assert.ok(JSON.stringify(read.detail).includes(word), `${kind} missing edited text`)
  }

  const outside = runCli(
    [
      'docs',
      'apply',
      join(docs, '\uace0\uce5c report.docx'),
      '--ops',
      join(docs, 'docx.json'),
      '--out',
      join(work, '\ubc16.docx'),
    ],
    { env: { CLARA_OFFICE_ALLOWED_ROOTS: docs } },
  )
  assert.equal(outside.status, 'error')
  assert.match(outside.message, /outside/i)
  assert.equal(fs.existsSync(join(work, '\ubc16.docx')), false)
  console.log('OK allowed-roots boundary enforced')

  const piped = runCli(
    ['docs', 'apply', '\uace0\uce5c report.docx', '--ops', '-', '--out', '\ud30c\uc774\ud504.docx'],
    {
      input: JSON.stringify([
        { op: 'findReplace', find: '6\uc6d4\uae4c\uc9c0', replace: '\uc720\uc6d4\uae4c\uc9c0' },
      ]),
    },
  )
  assert.equal(piped.status, 'ok', JSON.stringify(piped))
  const pipedRead = runCli(['docs', 'read', '\ud30c\uc774\ud504.docx', '--full'])
  assert.ok(JSON.stringify(pipedRead.detail).includes('\uc720\uc6d4\uae4c\uc9c0'))
  console.log('OK stdin --ops -')

  const mcpInput =
    [
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'windows-check', version: '1.0.0' },
        },
      }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'docs_read',
          arguments: { path: join(docs, '\uace0\uce5c report.docx') },
        },
      }),
    ].join('\n') + '\n'
  const mcp =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'clara-office', 'mcp'], {
          cwd: docs,
          input: mcpInput,
          encoding: 'utf8',
          env: { ...process.env, CLARA_OFFICE_ALLOWED_ROOTS: docs },
        })
      : spawnSync('clara-office', ['mcp'], {
          cwd: docs,
          input: mcpInput,
          encoding: 'utf8',
          env: { ...process.env, CLARA_OFFICE_ALLOWED_ROOTS: docs },
        })
  assert.equal(mcp.error, undefined, String(mcp.error))
  const replies = mcp.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const listed = replies.find((msg) => msg.id === 2)
  assert.ok(listed?.result?.tools?.length >= 20, `expected MCP tools, got ${mcp.stdout}`)
  const called = replies.find((msg) => msg.id === 3)
  assert.ok(
    JSON.stringify(called?.result).includes('6\uc6d4\uae4c\uc9c0'),
    `MCP docs_read failed: ${JSON.stringify(called)}`,
  )
  console.log(
    `OK MCP stdio (${listed.result.tools.length} tools + docs_read on Korean Windows path)`,
  )
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
