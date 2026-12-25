import { normalizeLang } from '@genoffice/i18n'
import { language } from './language'
import textFiles from 'interface-text:files'

const chosen = normalizeLang(language)
const tables = (await textFiles[chosen]?.())?.default

/** What a table of GenOffice's interface text says in the language of the page. */
export const chosenText = (table: number) => tables && { [chosen]: tables[table] }
