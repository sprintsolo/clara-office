/** GenOffice copies its tables into one while it loads, so a text that arrives later has to go there too. */
import { strings } from '../../apps/docs/src/renderer/i18n/strings'
import { aiStrings } from '../../apps/docs/src/renderer/i18n/strings-ai'
import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { editorStrings } from '../../apps/docs/src/renderer/i18n/strings-editor'
import { ribbonStrings } from '../../apps/docs/src/renderer/i18n/strings-ribbon'
import { tableStrings } from '../../apps/docs/src/renderer/i18n/strings-table'
import { zoteroStrings } from '../../apps/docs/src/renderer/i18n/strings-zotero'
import { whenTextArrives } from '../runtime/changed-text'

const TABLES = [appStrings, ribbonStrings, tableStrings, editorStrings, aiStrings, zoteroStrings]
whenTextArrives((lang) => TABLES.forEach((table) => Object.assign(strings[lang], table[lang])))
