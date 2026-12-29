import { transformSync } from '@babel/core'
import { expect, test } from 'vitest'
import { withoutBuiltInAi } from '../without-built-in-ai'

const editor = () =>
  withoutBuiltInAi({
    marks: {
      classes: ['ai'],
      components: ['AiPanel'],
      cmdValues: ['ask-ai'],
      buttonIcons: ['ai-icon'],
      trueOptions: ['ai'],
      messages: ['askAi'],
      calls: ['openAi'],
    },
    buttonWrappers: ['split'],
    separators: ['sep'],
    labels: ['label'],
  })
function compileScript(script: string, { plugin } = editor()) {
  const parserOpts = { plugins: ['jsx' as const] }
  const { code } = transformSync(script, { configFile: false, parserOpts, plugins: [plugin] })!
  return code!.replace(/\s*\n\s*/g, '')
}
const compile = (jsx: string, from = editor()) => compileScript(`<>${jsx}</>`, from)
const group = (content: string) =>
  `<div className="group"><div>${content}</div><p className="label">Name</p></div>`
const SEPARATOR = `<hr className="sep" />`
const NEIGHBOR = `<button className="again">Neighbor</button>`

test('an emptied group goes with one separator, wherever it stands', () => {
  const [ai, first, last] = [group(`<b className="ai" />`), group('1'), group('2')]
  const remaining = `<>${first}${SEPARATOR}${last}</>;`
  for (const groups of [
    [ai, first, last],
    [first, ai, last],
    [first, last, ai],
  ])
    expect(compile(groups.join(SEPARATOR))).toBe(remaining)
})

test('a separator in front of emptied menu entries stays for the entries that follow', () => {
  const entries = `<div className="split">{item({ ai: true })}</div>{item({ ai: true })}`
  expect(compile(`${NEIGHBOR}{open && <>${SEPARATOR}${entries}</>}${NEIGHBOR}`)).toBe(
    `<>${NEIGHBOR}{open && <>${SEPARATOR}</>}${NEIGHBOR}</>;`,
  )
})

test('what a button opens goes with it, and its neighbors stay', () => {
  const button = `<button><i className="ai-icon" /></button>`
  const opened = `{open && <ul><AiPanel /><li /></ul>}`
  expect(compile(group(`<div className="split">${button}${opened}</div>${NEIGHBOR}`))).toBe(
    `<>${group(NEIGHBOR)}</>;`,
  )
  const split = (list: string) =>
    `<div className="split">${NEIGHBOR}{open && <ul>${list}</ul>}</div>`
  expect(compile(split('<Command cmd="ask-ai" /><li />'))).toBe(`<>${split('<li />')}</>;`)
})

test('what is only named by its text goes, whether it is an element or an entry of a list', () => {
  const said = `<button>{t('askAi')}</button><div className="menu" title={t('askAi')}><b /></div>`
  expect(compile(`${NEIGHBOR}${said}{t('other')}`)).toBe(`<>${NEIGHBOR}{t('other')}</>;`)

  const entry = `{ label: t('askAi'), run: () => ask() }`
  const other = `{label: t('other')}`
  expect(compileScript(`show([${other}, ${entry}, null, ${other}])`)).toBe(
    `show([${other}, null, ${other}]);`,
  )
  expect(compileScript(`show([...(open ? [${entry}, null] : []), ${other}])`)).toBe(
    `show([...(open ? [] : []), ${other}]);`,
  )
})

test('a command-label pair in a list goes with its command mark, while other arrays stay', () => {
  expect(
    compileScript(
      `const rows = [['keep', 'keepLabel'], ['ask-ai', 'askAiLabel'], ['ask-ai', 1, 2]]`,
    ),
  ).toBe(`const rows = [['keep', 'keepLabel'], ['ask-ai', 1, 2]];`)
})

test('a key that opened the AI does nothing else', () => {
  expect(compileScript(`if (key === 'k') { stop(); app.openAi(); done() }`)).toBe(
    `if (key === 'k') {stop();done();}`,
  )
})

test('a mark that is found nowhere is reported', () => {
  const { plugin, unused } = editor()
  compile(`${NEIGHBOR}<div className={\`ai\${open ? '' : ' closed'}\`} />{item({ ai: false })}`, {
    plugin,
    unused,
  })
  expect([...unused]).toEqual([
    'components: AiPanel',
    'cmdValues: ask-ai',
    'buttonIcons: ai-icon',
    'trueOptions: ai',
    'messages: askAi',
    'calls: openAi',
  ])
})

test('an emptied component return becomes null, including marks inside nested maps', () => {
  const card = `function Card() { return <div className="card"><div className="split"><button className="ai" />{items.map((x) => <button key={x}><i className="ai-icon" /></button>)}</div></div> }`
  expect(compileScript(card)).toBe(`function Card() {return null;}`)
})

test('a mark that nothing can be left out for stops the build', () => {
  expect(() => compile(`{open ? <AiPanel /> : null}`)).toThrow('cannot be taken out')
})
