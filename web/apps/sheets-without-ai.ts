/** Takes the built-in AI out of GenOffice's messages, which the editor copies while it loads. */
import { appStrings } from '../../apps/sheets/src/renderer/i18n/strings-app'
import { statements } from './statements'

for (const strings of Object.values(appStrings)) {
  strings.redactDialogScope = statements(strings.redactDialogScope).rest
  strings.appReadyInitial = ''
}
