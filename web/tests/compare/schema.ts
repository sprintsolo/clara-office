import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import {
  mcePreprocess,
  newProblems,
  type SchemaProblem,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'

const SCHEMAS = ['../../../tools/ooxml-validate/schemas/', './schemas/'].map((folder) =>
  fileURLToPath(new URL(folder, import.meta.url)),
)
const CHECKED =
  /^word\/(document\d*|styles|numbering|settings|fontTable|webSettings|footnotes|endnotes|comments|header\d*|footer\d*)\.xml$/

function xmllint(files: string[], cwd: string, schema?: string): [file: string, message: string][] {
  if (!files.length) return []
  const args = ['--noout', '--nonet', ...(schema ? ['--schema', schema] : []), ...files]
  const { error, stderr } = spawnSync('xmllint', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 << 20,
  })
  if (error) throw error
  const found: [string, string][] = []
  for (const line of stderr.split('\n')) {
    const [, file, message] = /^(.*?\.xml):\d+: (.*)$/.exec(line) ?? []
    if (file) found.push([file, message!])
    else if (/Schemas parser error|failed to compile/.test(line)) throw new Error(line)
  }
  return found
}

function problemsOf(docx: Uint8Array): SchemaProblem[] {
  const folder = mkdtempSync(join(tmpdir(), 'docx-schema-'))
  try {
    for (const schemas of SCHEMAS) cpSync(schemas, folder, { recursive: true })
    const parts = new Map<string, string>()
    const write = (part: string, xml: string | Uint8Array) => {
      const file = `${parts.size}.xml`
      writeFileSync(join(folder, file), xml)
      parts.set(file, part)
      return file
    }
    const named = (found: [string, string][]) =>
      found.map(([file, message]) => ({ part: parts.get(basename(file))!, message }))

    const xml = Object.entries(unzipSync(docx)).filter(([part]) => /\.(xml|rels)$/.test(part))
    const broken = named(
      xmllint(
        xml.map(([part, bytes]) => write(part, bytes)),
        folder,
      ),
    )
    const unreadable = new Set(broken.map(({ part }) => part))
    const checked = xml
      .filter(([part]) => CHECKED.test(part) && !unreadable.has(part))
      .map(([part, bytes]) => write(part, mcePreprocess(strFromU8(bytes))))
    if (!checked.length && !broken.length) throw new Error('the file has no part the schema covers')
    return [...broken, ...named(xmllint(checked, folder, 'docx.xsd'))]
  } finally {
    rmSync(folder, { recursive: true })
  }
}

/** What the ISO/IEC 29500-4 schema finds wrong in `saved` and did not find in `original`. */
export const problemsAddedBySaving = (original: Uint8Array, saved: Uint8Array): SchemaProblem[] =>
  newProblems(problemsOf(original), problemsOf(saved))
