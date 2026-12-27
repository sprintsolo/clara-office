import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'
import { strings } from '../../apps/docs/src/renderer/i18n/strings'
import { isEmbedded } from '../runtime/embedded'

if (isEmbedded) {
  MENU_COMMAND_HANDLERS['new-window'] = () => {}
  MENU_COMMAND_HANDLERS['file-new-from-template'] = () => {}
  const tips = Object.values(strings).map(({ ribbonNewTabTip }) => JSON.stringify(ribbonNewTabTip))
  const style = new CSSStyleSheet()
  style.insertRule(`button:is(${tips.map((tip) => `[data-tip=${tip}]`)}) { display: none }`)
  document.adoptedStyleSheets.push(style)
}
