import { appStrings } from '../../apps/docs/src/renderer/i18n/strings-app'

for (const [language, strings] of Object.entries(appStrings))
  strings.appExportMarkdownImagesDropped =
    language === 'ko'
      ? '(그림 {count}개는 빼고 내보냈습니다)'
      : '({count} picture(s) were left out)'
