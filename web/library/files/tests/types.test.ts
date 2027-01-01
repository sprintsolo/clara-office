import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { node, project } from './library'

const compiler = join(createRequire(import.meta.url).resolve('typescript'), '../tsc.js')

function errorsIn(name: string, program: string): string[] {
  const folder = join(project, 'types')
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `${name}.mts`)
  writeFileSync(
    file,
    `import { edit, type EditAnswer, type Place, type Places } from 'clara-office-files'\nexport { edit as inProcess } from 'clara-office-files/in-process'\n${program}`,
  )
  const options =
    '--noEmit --strict --noUncheckedSideEffectImports --module nodenext --target es2023'.split(' ')
  try {
    execFileSync(node, [compiler, ...options, file], { cwd: project, encoding: 'utf8' })
    return []
  } catch (error) {
    return (error as { stdout: string }).stdout.match(/error TS.*/g) ?? []
  }
}

test('a program that asks for the answer first can take the bytes', () => {
  const program = `
export async function use(source: Uint8Array): Promise<Uint8Array | string> {
  const answer = await edit({ source, edits: [{ op: 'setText', target: { slide: 0, el: 'e_2' } }] }, { timeMs: 1000 })
  switch (answer.status) {
    case 'done': return answer.bytes
    case 'unsupported': return answer.reason + answer.edit
    case 'failed': return answer.step + answer.reason + answer.places.length
    case 'tooLarge': return answer.limit
    case 'locked': return answer.password
    case 'signed': return answer.reason
  }
}
export const word: Places['docx'][] = [{ block: 3 }, { block: 3, row: 0, col: 1 }, { part: 'word/header1.xml' }]
export const excel: Places['xlsx'][] = [{ sheet: 'Sales' }, { sheet: 'Sales', range: 'A1:B2' }, { part: 'xl/styles.xml' }]
export const powerPoint: Place[] = [{ slide: 0 }, { slide: 's_3', el: 'e_2', row: 0, col: 0 }]
`
  expect(errorsIn('good', program)).toEqual([])
})

test('what was read is typed, and its places are what an edit takes', () => {
  const program = `
import { capabilities, read, type FieldShape } from 'clara-office-files'
export async function use(source: Uint8Array): Promise<string | FieldShape> {
  const deck = await read({ source })
  if (deck.status !== 'done') return deck.reason
  if (deck.format === 'docx') return deck.content.blocks.map(({ place, text }) => place.block + text).join()
  if (deck.format === 'xlsx') {
    const { place, value, formula } = deck.content.sheets[0]!.cells[0]!
    const answer = await edit({ source, edits: [{ op: 'set_cell', ...place }], allowStaleFormulas: true })
    return answer.status === 'done' ? String(answer.staleFormulas?.[0]?.range) : place.sheet + value + formula
  }
  if (deck.format === 'pdf') {
    const { lines, links } = deck.content.pages[0]!
    const place: Places['pdf'] = lines[0]!.place
    const target = links[0]!.target
    const [comment] = deck.content.pages[0]!.annotations
    const answer = await edit({ source, edits: [{ op: 'deleteSavedAnnot', annot: comment!.annot }] })
    if (answer.status === 'done' && answer.lost) return answer.lost[0]!.what
    return place.page + (typeof target === 'string' ? target : String(target.page))
  }
  const [title] = deck.content.slides[0]!.elements
  const answer = await edit({ source, edits: [{ op: 'deleteElement', target: title!.place }] })
  if (answer.status === 'done')
    for (const { edit: number, before, after } of answer.changes) console.log(number === null ? 'calculated' : number + 1, before ?? after)
  const [first] = (await capabilities()).pptx
  return first!.supported ? first!.fields : first!.reason
}`
  expect(errorsIn('read', program)).toEqual([])
})

test('the package adds no names to the program', () => {
  expect(errorsIn('names', 'export const oldest = OLDEST')).toEqual([
    expect.stringContaining("Cannot find name 'OLDEST'"),
  ])
})

test.each(['unsupported', 'failed', 'tooLarge', 'locked'])(
  'the types refuse bytes from "%s"',
  (status) => {
    const program = `
declare const answer: Extract<EditAnswer, { status: '${status}' }>
export const bytes = answer.bytes`
    expect(errorsIn(status, program)).toEqual([
      expect.stringContaining("Property 'bytes' does not exist"),
    ])
  },
)

test('the types refuse bytes before the answer was looked at, and an answer that carries them', () => {
  const unseen = 'declare const answer: EditAnswer\nexport const bytes = answer.bytes'
  expect(errorsIn('unseen', unseen)).toEqual([
    expect.stringContaining("Property 'bytes' does not exist"),
  ])
  const carried = `export const answer: EditAnswer =
    { status: 'tooLarge', limit: 'time', reason: '', bytes: new Uint8Array() }`
  expect(errorsIn('carried', carried)).toEqual([expect.stringContaining("'bytes' does not exist")])
})

test('the types refuse a place of another format', () => {
  const program = `export const place: Places['xlsx'] = { slide: 0 }`
  expect(errorsIn('place', program)).toHaveLength(1)
})
