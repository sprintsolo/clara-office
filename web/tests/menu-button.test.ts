import { transformSync } from '@babel/core'
import { expect, test } from 'vitest'
import { insertMenuButton } from '../menu-button'

function compile(script: string) {
  const { plugin, isPlaced } = insertMenuButton('button.tsx')
  const parserOpts = { plugins: ['jsx' as const] }
  const { code } = transformSync(script, { configFile: false, parserOpts, plugins: [plugin] })!
  return { code: code!.replace(/\s*\n\s*/g, ''), isPlaced: isPlaced() }
}

test.each(['<button className="qa-btn">Save</button>', '{quickActions}'])(
  'the button stands in front of the first quick action: %s',
  (quickAction) => {
    const { code, isPlaced } = compile(
      `<div className={\`ribbon-tabs \${wide}\`}>{file && <b />}${quickAction}<button className="qa-btn">Undo</button></div>`,
    )
    expect(isPlaced).toBe(true)
    expect(code).toContain('import { ApplicationMenuButton } from "button.tsx";')
    expect(code).toContain(`{file && <b />}<ApplicationMenuButton />${quickAction}<button`)
    expect(code.match(/<ApplicationMenuButton/g)).toHaveLength(1)
  },
)

test('a row without quick actions is reported', () => {
  expect(compile('<div className="ribbon-tabs"><button className="tab" /></div>').isPlaced).toBe(
    false,
  )
  expect(compile('<button className="qa-btn" />').isPlaced).toBe(false)
})
