import { normalizeLang, type Lang } from '@genoffice/i18n'
import { textArrived } from './changed-text'
import { fetchTextFirst, language } from './language'
import textFiles from 'interface-text:files'

type Table = Partial<Record<Lang, unknown>>
const tables: Table[] = []
const text = new Map<Lang, unknown[]>()

async function fetchText(lang: Lang): Promise<boolean> {
  if (text.has(lang)) return false
  const file = await textFiles[lang]?.().catch((error: unknown) => {
    console.error(`The interface stays in English: ${error}`)
  })
  if (file) text.set(lang, file.default)
  return file !== undefined
}

await fetchText(normalizeLang(language))

export function withChosenText<T extends Table>(index: number, table: T): T {
  tables[index] = table
  for (const [lang, inTables] of text) table[lang] = inTables[index]
  return table
}

fetchTextFirst(async (next) => {
  const lang = normalizeLang(next)
  if (!(await fetchText(lang))) return
  tables.forEach((table, index) => (table[lang] = text.get(lang)![index]))
  textArrived(lang)
})
