import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { strFromU8, unzipSync } from 'fflate'
import {
  mcePreprocess,
  newProblems,
  type SchemaProblem,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'

export type Format = 'docs' | 'sheets' | 'slides'

const SCHEMAS = ['../../../tools/ooxml-validate/schemas/', './schemas/'].map((folder) =>
  fileURLToPath(new URL(folder, import.meta.url)),
)
const AM3D = 'http://schemas.microsoft.com/office/drawing/2017/model3d'

const PART_SCHEMAS: Record<Format, [RegExp, string][]> = {
  docs: [
    [
      /^word\/(document\d*|styles|numbering|settings|fontTable|webSettings|footnotes|endnotes|comments|header\d*|footer\d*)\.xml$/,
      'docx.xsd',
    ],
  ],
  sheets: [
    [
      /^xl\/(workbook|styles|sharedStrings|calcChain|comments\d*)\.xml$|^xl\/(worksheets\/sheet\d*|tables\/table\d*|drawings\/drawing\d*)\.xml$/,
      'xlsx.xsd',
    ],
    [/^xl\/charts\/chart[^/]*\.xml$/, 'dml-chart.xsd'],
    [/^xl\/theme\/theme[^/]*\.xml$/, 'dml-main.xsd'],
  ],
  slides: [
    [
      /^ppt\/(slides|slideLayouts|slideMasters|notesSlides|notesMasters|handoutMasters|comments)\/[^/]+\.xml$/,
      'pml.xsd',
    ],
    [/^ppt\/(presentation|presProps|viewProps|commentAuthors)\.xml$/, 'pml.xsd'],
    [/^ppt\/charts\/chart[^/]*\.xml$/, 'dml-chart.xsd'],
    [/^ppt\/diagrams\/(data|layout|quickStyle|colors)[^/]*\.xml$/, 'dml-diagram.xsd'],
    [/^ppt\/theme\/theme[^/]*\.xml$/, 'dml-main.xsd'],
    [/^ppt\/tableStyles\.xml$/, 'dml-main.xsd'],
  ],
}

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

function problemsOf(bytes: Uint8Array, format: Format): SchemaProblem[] {
  const folder = mkdtempSync(join(tmpdir(), `${format}-schema-`))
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

    const xml = Object.entries(unzipSync(bytes)).filter(([part]) => /\.(xml|rels)$/.test(part))
    const broken = named(
      xmllint(
        xml.map(([part, content]) => write(part, content)),
        folder,
      ),
    )
    const unreadable = new Set(broken.map(({ part }) => part))
    const groups = new Map<string, string[]>()
    const queue = (schema: string, file: string) => {
      const list = groups.get(schema) ?? []
      list.push(file)
      groups.set(schema, list)
    }

    for (const [part, content] of xml) {
      if (unreadable.has(part)) continue
      const schema = PART_SCHEMAS[format].find(([pattern]) => pattern.test(part))?.[1]
      if (!schema) continue
      const text = strFromU8(content)
      queue(schema, write(part, mcePreprocess(text)))
      if (format === 'slides' && /^ppt\/slides\/[^/]+\.xml$/.test(part)) {
        const parsed = new DOMParser().parseFromString(text, 'text/xml')
        for (const model of Array.from(parsed.getElementsByTagNameNS(AM3D, 'model3d')))
          queue('am3d.xsd', write(part, new XMLSerializer().serializeToString(model)))
      }
    }
    if (!groups.size && !broken.length) throw new Error('the file has no part the schema covers')
    return [
      ...broken,
      ...[...groups.entries()].flatMap(([schema, files]) => named(xmllint(files, folder, schema))),
    ]
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

export const problemsAddedBySaving = (
  original: Uint8Array,
  saved: Uint8Array,
  format: Format = 'docs',
): SchemaProblem[] => newProblems(problemsOf(original, format), problemsOf(saved, format))
