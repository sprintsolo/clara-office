import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'
import { changeText } from '../runtime/changed-text'

changeText(appStrings, (strings, lang) => {
  strings.appExportMarkdownImagesDropped =
    lang === 'ko' ? '(그림 {count}개는 빼고 내보냈습니다)' : '({count} picture(s) were left out)'
})
