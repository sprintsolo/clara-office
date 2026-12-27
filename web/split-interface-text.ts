import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseAsync, traverse, type NodePath } from '@babel/core'
import type { ObjectExpression, ObjectProperty } from '@babel/types'
import { runnerImport, type Plugin } from 'vite'
import { LANGS, type Lang } from '../packages/i18n/src'

const ALWAYS_LOADED: Lang[] = ['zh', 'en']
const LOADED_WHEN_CHOSEN = LANGS.filter((lang) => !ALWAYS_LOADED.includes(lang))

const PREFIX = 'interface-text:'
const RUNTIME = resolve(import.meta.dirname, 'runtime/interface-text.ts')

type Text = Partial<Record<Lang, unknown>>

const nameOf = ({ key }: ObjectProperty) =>
  key.type === 'Identifier' ? key.name : key.type === 'StringLiteral' ? key.value : ''

async function readTable(file: string) {
  const code = await readFile(file, 'utf8')
  const ast = await parseAsync(code, {
    filename: file,
    configFile: false,
    parserOpts: { plugins: ['typescript'] },
  })
  const found: NodePath<ObjectExpression>[] = []
  traverse(ast!, {
    ObjectExpression(path) {
      const names = path.node.properties.map((p) => (p.type === 'ObjectProperty' ? nameOf(p) : ''))
      if (LANGS.every((lang) => names.includes(lang))) found.push(path)
    },
  })
  const [table] = found
  if (!table || found.length > 1)
    throw new Error(`${file} has ${found.length} tables with a text for every language, not one`)

  const text: Text = {}
  const kept: string[] = []
  for (const property of table.get('properties') as NodePath<ObjectProperty>[]) {
    const { start, end } = property.node
    const lang = nameOf(property.node) as Lang
    if (ALWAYS_LOADED.includes(lang)) kept.push(code.slice(start!, end!))
    else text[lang] = (property.get('value') as NodePath).evaluate().value
  }
  const missing = () => LOADED_WHEN_CHOSEN.filter((lang) => !text[lang])
  if (missing().length) {
    const { id } = table.findParent((p) => p.isVariableDeclarator())!.node as {
      id: { name: string }
    }
    const { module } = await runnerImport<Record<string, Text>>(file, { configFile: false })
    Object.assign(text, module[id.name])
  }
  if (missing().length) throw new Error(`the text in ${file} cannot be read for: ${missing()}`)
  const { start, end } = table.node
  return {
    text,
    withChosen: (chosen: string) =>
      `${code.slice(0, start!)}${chosen}{ ${kept.join(', ')} })${code.slice(end!)}`,
  }
}

function splitText(files: string[], unused: Set<string>): Plugin {
  let tables: Promise<Awaited<ReturnType<typeof readTable>>[]> | undefined
  const readTables = () => (tables ??= Promise.all(files.map(readTable)))
  return {
    name: 'split-interface-text',
    enforce: 'pre',
    resolveId: (id) => (id.startsWith(PREFIX) ? id : null),
    async load(id) {
      if (!id.startsWith(PREFIX)) return null
      const name = id.slice(PREFIX.length)
      if (name === 'files')
        return `export default {${LOADED_WHEN_CHOSEN.map((lang) => `'${lang}': () => import('${PREFIX}${lang}')`)}}`
      return `export default ${JSON.stringify((await readTables()).map(({ text }) => text[name as Lang]))}`
    },
    async transform(_, id) {
      const index = files.indexOf(id)
      if (index < 0) return null
      unused.delete(id)
      const table = (await readTables())[index]!
      return {
        code: `import { withChosenText } from ${JSON.stringify(RUNTIME)}\n${table.withChosen(`withChosenText(${index}, `)}`,
        map: null,
      }
    },
  }
}

export function splitInterfaceText(files: { page: string[]; worker: string[] }) {
  const unused = new Set([...files.page, ...files.worker])
  return {
    page: (): Plugin => ({
      ...splitText(files.page, unused),
      /** The page's workers are complete by now. */
      renderStart() {
        if (unused.size) this.error(`the editor no longer uses this interface text: ${[...unused]}`)
      },
    }),
    worker: () => splitText(files.worker, unused),
  }
}
