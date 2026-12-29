import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'
import { strings } from '../../apps/docs/src/renderer/i18n/strings'
import { isEmbedded } from '../runtime/embedded'
import { changeText } from '../runtime/changed-text'

if (isEmbedded) {
  MENU_COMMAND_HANDLERS['new-window'] = () => {}
  MENU_COMMAND_HANDLERS['file-new-from-template'] = () => {}
  const style = new CSSStyleSheet()
  document.adoptedStyleSheets.push(style)
  changeText(strings, ({ ribbonNewTabTip }) => {
    if (ribbonNewTabTip)
      style.insertRule(`button[data-tip=${JSON.stringify(ribbonNewTabTip)}] { display: none }`)
  })
}
