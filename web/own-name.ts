import { relative } from 'node:path'
import ts from 'typescript'
import type { Plugin } from 'vite'

export const APP_NAME = 'Clara Office'

type Editor = 'docs' | 'sheets' | 'slides' | 'pdf'

interface Rule {
  match: (file: string) => boolean
  replace: (text: string) => string
  editors: readonly Editor[]
  label: string
}

const replaceName = (text: string) => text.replace(/\bGenOffice\b/g, APP_NAME)

const RULES: readonly Rule[] = [
  {
    label: 'docs window title',
    match: (f) => f === 'apps/docs/src/renderer/App.tsx',
    replace: (t) => t.replace(/\bGenOffice Docs\b/g, `${APP_NAME} Docs`),
    editors: ['docs'],
  },
  {
    label: 'docs zotero notices',
    match: (f) => f === 'apps/docs/src/renderer/i18n/strings-zotero.ts',
    replace: replaceName,
    editors: ['docs'],
  },
  {
    label: 'docs import dialogs',
    match: (f) => f === 'apps/docs/src/main/docs-main.ts',
    replace: replaceName,
    editors: ['docs'],
  },
  {
    label: 'docx new document application',
    match: (f) => f === 'packages/docx-engine/src/doc-properties.ts',
    replace: replaceName,
    editors: ['docs'],
  },
  {
    label: 'docx compare author',
    match: (f) => f === 'packages/docx-engine/src/compare.ts',
    replace: replaceName,
    editors: ['docs'],
  },
  {
    label: 'sheets import dialogs',
    match: (f) => f === 'apps/sheets/src/main/sheets-main.ts',
    replace: replaceName,
    editors: ['sheets'],
  },
  {
    label: 'sheets fallback comment author',
    match: (f) => f === 'apps/sheets/src/renderer/threaded-comments.ts',
    replace: (t) => t.replace(/\bGenOffice User\b/g, `${APP_NAME} User`),
    editors: ['sheets'],
  },
  {
    label: 'sheets redaction error messages',
    match: (f) => f === 'packages/xlsx-gateway/src/gateway/xlsx-redaction.ts',
    replace: replaceName,
    editors: ['sheets'],
  },
  {
    label: 'slides window title',
    match: (f) => f === 'apps/slides/src/main/slides-main.ts',
    replace: (t) => t.replace(/\bGenOffice Slides\b/g, `${APP_NAME} Slides`),
    editors: ['slides'],
  },
  {
    label: 'slides import dialogs',
    match: (f) => f === 'apps/slides/src/main/i18n-main.ts',
    replace: replaceName,
    editors: ['slides'],
  },
  {
    label: 'slides paste special object label',
    match: (f) => /^apps\/slides\/src\/renderer\/i18n\/ribbon\/[^/]+\.ts$/.test(f),
    replace: replaceName,
    editors: ['slides'],
  },
  {
    label: 'application menu labels',
    match: (f) => f === 'packages/electron-utils/src/app-menu.ts',
    replace: replaceName,
    editors: ['docs', 'sheets', 'slides', 'pdf'],
  },
  {
    label: 'pdf comments without an author',
    match: (f) => f === 'apps/pdf/src/renderer/NoteMargin.tsx',
    replace: replaceName,
    editors: ['pdf'],
  },
  {
    label: 'pdf author of new comments',
    match: (f) => f === 'apps/pdf/src/main/save-pdf.ts',
    replace: replaceName,
    editors: ['pdf'],
  },
]

function literalSpans(filePath: string, source: string): [number, number][] {
  const spans: [number, number][] = []
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const ast = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, false, kind)
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
      spans.push([node.getStart(ast), node.end])
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return spans
}

export function renameLiterals(
  filePath: string,
  source: string,
  replace: (text: string) => string,
): { code: string; changed: boolean } {
  let out = ''
  let cursor = 0
  let changed = false
  for (const [start, end] of literalSpans(filePath, source)) {
    const chunk = source.slice(start, end)
    const next = replace(chunk)
    if (next !== chunk) changed = true
    out += source.slice(cursor, start) + next
    cursor = end
  }
  return { code: out + source.slice(cursor), changed }
}

export function renameSource(
  relPath: string,
  source: string,
): { code: string; matched: Rule | null; changed: boolean } {
  const rule = RULES.find((entry) => entry.match(relPath))
  if (!rule) return { code: source, matched: null, changed: false }
  const { code, changed } = renameLiterals(relPath, source, rule.replace)
  return { code, matched: rule, changed }
}

const SPLIT_PREFIX = 'interface-text:'

export function ownName(repo: string, editor?: Editor) {
  const expected = new Set(
    editor ? RULES.filter((rule) => rule.editors.includes(editor)).map((rule) => rule.label) : [],
  )
  const transformPlugin = (checkUnused: boolean): Plugin => ({
    name: checkUnused ? 'own-name:page' : 'own-name:worker',
    transform(code, id) {
      if (id.startsWith(SPLIT_PREFIX)) {
        const result = renameLiterals('interface-text.js', code, replaceName)
        return result.changed ? { code: result.code, map: null } : null
      }
      const cleanId = id.replace(/\?.*$/, '')
      const rel = relative(repo, cleanId).replaceAll('\\', '/')
      const { code: next, matched, changed } = renameSource(rel, code)
      if (!matched) return null
      if (changed) expected.delete(matched.label)
      return changed ? { code: next, map: null } : null
    },
    renderStart() {
      if (checkUnused && expected.size)
        this.error(`own-name rules did not match in apps/${editor}: ${[...expected].join(', ')}`)
    },
  })
  return {
    page: () => transformPlugin(true),
    worker: () => transformPlugin(false),
  }
}
