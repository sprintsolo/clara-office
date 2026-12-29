import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const VIRTUAL_ID = 'carlito:faces'
const RESOLVED_ID = `\0${VIRTUAL_ID}`
const FACE_BLOCK = /@font-face\s*\{[^}]*\}/g
const CARLITO_URL =
  /url\(\s*(['"]?)@genoffice\/ui\/fonts\/(Carlito-(?:Regular|Bold|Italic|BoldItalic)\.ttf)\1\s*\)/

export interface ExtractedCarlitoFaces {
  css: string
  files: string[]
  rules: string[]
}

export function extractCarlitoFaces(css: string): ExtractedCarlitoFaces {
  const files: string[] = []
  const fileIndex = new Map<string, number>()
  const rules: string[] = []

  const stripped = css.replace(FACE_BLOCK, (block) => {
    const match = CARLITO_URL.exec(block)
    if (!match) return block
    const name = match[2]!
    let index = fileIndex.get(name)
    if (index === undefined) {
      index = files.length
      files.push(name)
      fileIndex.set(name, index)
    }
    rules.push(block.replace(CARLITO_URL, `url("__CARLITO_${index}__")`))
    return ''
  })

  if (files.length !== 4 || rules.length < 8) {
    throw new Error(
      `styles.css no longer declares the bundled Carlito faces (found ${rules.length} rules across ${files.length} files)`,
    )
  }
  return { css: stripped, files, rules }
}

/**
 * Excel and PowerPoint declare several @font-face families over the same four Carlito TTF files,
 * and PowerPoint's worker loads them separately for metrics. Moving those @font-face rules to
 * runtime blob URLs lets each font file cross the wire once instead of three times.
 */
export function singleCarlitoFonts(repo: string, app: string | undefined): Plugin {
  const active = app === 'sheets' || app === 'slides'
  const target = active ? resolve(repo, `apps/${app}/src/renderer/styles.css`) : null
  const extracted = target ? extractCarlitoFaces(readFileSync(target, 'utf8')) : null
  let applied = false

  return {
    name: 'single-carlito-fonts',
    enforce: 'pre',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null
    },
    load(id) {
      if (id !== RESOLVED_ID) return null
      if (!extracted) return 'export const CARLITO_FILES = [];\nexport const CARLITO_RULES = [];\n'
      const imports = extracted.files
        .map(
          (name, i) =>
            `import u${i} from ${JSON.stringify(`${resolve(repo, 'packages/ui/src/fonts', name)}?url`)}`,
        )
        .join('\n')
      const filesExpr = extracted.files
        .map((name, i) => `{ name: ${JSON.stringify(name)}, url: u${i} }`)
        .join(', ')
      return `${imports}\nexport const CARLITO_FILES = [${filesExpr}];\nexport const CARLITO_RULES = ${JSON.stringify(extracted.rules)};\n`
    },
    transform(code, id) {
      if (!target || id !== target) return null
      applied = true
      return { code: extractCarlitoFaces(code).css, map: null }
    },
    renderStart() {
      if (target && !applied) {
        this.error(`${target} was not transformed to deduplicate Carlito @font-face downloads`)
      }
    },
  }
}
