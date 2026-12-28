import { existsSync, readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const repo = resolve(import.meta.dirname, '../..')
const JS_TS_EXTENSION = /\.[cm]?[jt]sx?$/
const TOP_LEVEL_WEB_MODULE = /^web\/[^/]+\.[cm]?[jt]sx?$/
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'] as const

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause
  if (!clause) return false
  if (clause.isTypeOnly) return true
  if (clause.name) return false
  const bindings = clause.namedBindings
  return Boolean(
    bindings &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly),
  )
}

function resolveLocalModulePath(specifier: string): string {
  const normalized = posix.normalize(posix.join('web', specifier))
  if (JS_TS_EXTENSION.test(normalized)) return normalized
  const fileMatch = EXTENSIONS.find((ext) => existsSync(resolve(repo, `${normalized}${ext}`)))
  if (fileMatch) return `${normalized}${fileMatch}`
  const indexMatch = EXTENSIONS.find((ext) =>
    existsSync(resolve(repo, `${normalized}/index${ext}`)),
  )
  if (indexMatch) return `${normalized}/index${indexMatch}`
  return `${normalized}.ts`
}

function relativeImportsInViteConfig(viteConfigSource: string): string[] {
  const ast = ts.createSourceFile(
    'vite.config.ts',
    viteConfigSource,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  )
  const modules = new Set<string>()
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement)) continue
    if (isTypeOnlyImport(statement)) continue
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue
    const specifier = statement.moduleSpecifier.text
    if (!specifier.startsWith('.')) continue
    modules.add(resolveLocalModulePath(specifier))
  }
  return [...modules].sort()
}

function auditModifications(viteConfigSource: string, modificationsMarkdown: string) {
  const imports = relativeImportsInViteConfig(viteConfigSource)
  const active = new Set(imports)
  const mentioned = new Set(
    [...modificationsMarkdown.matchAll(/`([^`\s]+)`/g)].map(([, path]) => path!),
  )
  const missing = imports.filter((file) => !mentioned.has(file))
  const stale = [...mentioned]
    .filter(
      (file) =>
        TOP_LEVEL_WEB_MODULE.test(file) && file !== 'web/vite.config.ts' && !active.has(file),
    )
    .sort()
  return { imports, missing, stale }
}

describe('MODIFICATIONS.md build-time transforms', () => {
  const viteConfig = readFileSync(resolve(repo, 'web/vite.config.ts'), 'utf8')
  const modifications = readFileSync(resolve(repo, 'MODIFICATIONS.md'), 'utf8')

  test('lists every build-time transform module in web/vite.config.ts without stale entries', () => {
    const { imports, missing, stale } = auditModifications(viteConfig, modifications)
    expect(imports.length).toBeGreaterThan(0)
    expect(missing).toEqual([])
    expect(stale).toEqual([])
    for (const file of imports) expect(existsSync(resolve(repo, file)), file).toBe(true)
  })

  test('fails when a new Vite transform module is added without updating MODIFICATIONS.md', () => {
    const withNewTransforms = `${viteConfig}\nimport { extraTransform } from './extra-transform'\nimport { nested } from './transforms/nested.mjs'\n`
    expect(auditModifications(withNewTransforms, modifications).missing).toEqual([
      'web/extra-transform.ts',
      'web/transforms/nested.mjs',
    ])
  })

  test('fails when an existing transform module is omitted from MODIFICATIONS.md', () => {
    const withoutOwnName = modifications.replace('`web/own-name.ts`', '`web/other-name.ts`')
    expect(auditModifications(viteConfig, withoutOwnName).missing).toEqual(['web/own-name.ts'])
  })

  test('ignores type-only relative imports and reports stale entries', () => {
    const withTypeOnly = `${viteConfig}\nimport type { Foo } from './type-only'\nimport { type Bar } from './named-type-only'\n`
    expect(auditModifications(withTypeOnly, modifications).missing).toEqual([])

    const withoutOwnNameImport = viteConfig.replace("import { ownName } from './own-name'\n", '')
    expect(auditModifications(withoutOwnNameImport, modifications).stale).toEqual([
      'web/own-name.ts',
    ])
  })
})
