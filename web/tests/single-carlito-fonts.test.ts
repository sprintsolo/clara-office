import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractCarlitoFaces } from '../single-carlito-fonts'

const repo = resolve(import.meta.dirname, '../..')

describe('single-carlito-fonts', () => {
  it('extracts all 12 Carlito @font-face rules from Excel styles.css across 4 files', () => {
    const css = readFileSync(resolve(repo, 'apps/sheets/src/renderer/styles.css'), 'utf8')
    const result = extractCarlitoFaces(css)
    expect(result.files).toHaveLength(4)
    expect(result.rules).toHaveLength(12)
    expect(result.css).not.toContain('Carlito-Regular.ttf')
    expect(result.css).not.toContain('Carlito-Bold.ttf')
    expect(result.rules.every((r) => /__CARLITO_[0-3]__/.test(r))).toBe(true)
    expect(result.rules.some((r) => r.includes('font-family: Aptos'))).toBe(true)
    expect(result.rules.some((r) => r.includes('font-family: Calibri'))).toBe(true)
    expect(result.rules.some((r) => r.includes('font-family: Carlito'))).toBe(true)
  })

  it('extracts all 8 Carlito @font-face rules from PowerPoint styles.css across 4 files', () => {
    const css = readFileSync(resolve(repo, 'apps/slides/src/renderer/styles.css'), 'utf8')
    const result = extractCarlitoFaces(css)
    expect(result.files).toHaveLength(4)
    expect(result.rules).toHaveLength(8)
    expect(result.css).not.toContain('Carlito-Regular.ttf')
    expect(result.rules.some((r) => r.includes("'Carlito'"))).toBe(true)
    expect(result.rules.some((r) => r.includes("'Carlito GO'"))).toBe(true)
  })

  it('throws when upstream removes or renames the Carlito @font-face rules', () => {
    expect(() => extractCarlitoFaces('body { color: black; }')).toThrow(/no longer declares/)
  })
})
