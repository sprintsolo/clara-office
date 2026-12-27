import { t } from '../../apps/docs/src/renderer/i18n/locale'
import { isEmbedded } from '../runtime/embedded'

if (isEmbedded) {
  const style = new CSSStyleSheet()
  style.insertRule(`button[data-tip=${JSON.stringify(t('ribbonNewTabTip'))}] { display: none }`)
  document.adoptedStyleSheets.push(style)
}
