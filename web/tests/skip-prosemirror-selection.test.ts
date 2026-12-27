import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { skipProseMirrorSelectionIn } from '../skip-prosemirror-selection'

const REACT_DOM_CJS = new URL('../../node_modules/react-dom/cjs/', import.meta.url)

function loadHasSelectionCapabilities(code: string): (elem: unknown) => unknown {
  const transformed = skipProseMirrorSelectionIn(code)
  const start = transformed.indexOf('function hasSelectionCapabilities(')
  expect(start).toBeGreaterThan(-1)
  let depth = 0
  let end = -1
  for (let i = transformed.indexOf('{', start); i < transformed.length; i++) {
    if (transformed[i] === '{') depth++
    else if (transformed[i] === '}' && --depth === 0) {
      end = i + 1
      break
    }
  }
  expect(end).toBeGreaterThan(start)
  return new Function(`return (${transformed.slice(start, end)})`)() as (elem: unknown) => unknown
}

describe('skipProseMirrorSelection', () => {
  test.each(['react-dom-client.production.js', 'react-dom-client.development.js'])(
    'skips ProseMirror roots while keeping inputs, textareas, and other contentEditable elements (%s)',
    (file) => {
      const code = readFileSync(new URL(file, REACT_DOM_CJS), 'utf8')
      const hasSelectionCapabilities = loadHasSelectionCapabilities(code)

      const classList = (...names: string[]) => ({
        contains: (name: string) => names.includes(name),
      })

      expect(
        Boolean(
          hasSelectionCapabilities({
            nodeName: 'DIV',
            contentEditable: 'true',
            classList: classList('ProseMirror', 'doc-page'),
          }),
        ),
      ).toBe(false)

      expect(
        Boolean(
          hasSelectionCapabilities({
            nodeName: 'TD',
            contentEditable: 'true',
            classList: classList('doc-cell'),
          }),
        ),
      ).toBe(true)

      expect(
        Boolean(
          hasSelectionCapabilities({
            nodeName: 'INPUT',
            type: 'text',
            contentEditable: 'inherit',
          }),
        ),
      ).toBe(true)

      expect(
        Boolean(
          hasSelectionCapabilities({
            nodeName: 'TEXTAREA',
            contentEditable: 'inherit',
          }),
        ),
      ).toBe(true)
    },
  )

  test('throws when react-dom-client no longer matches the expected check', () => {
    expect(() => skipProseMirrorSelectionIn('')).toThrow('contentEditable')
  })
})
