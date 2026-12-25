import { normalizeLang } from '@genoffice/i18n'
import { language } from './language'
import textFiles from 'interface-text:files'

const chosen = normalizeLang(language)
const file = await textFiles[chosen]?.().catch((error: unknown) => {
  console.error(`The interface stays in English: ${error}`)
})
const tables = file?.default

export const chosenText = (table: number) => tables && { [chosen]: tables[table] }
