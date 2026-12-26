import { normalizeLang, type Lang } from '@genoffice/i18n'
import wordmarkDark from '../apps/brand/clara-wordmark-on-dark.svg'
import wordmarkLight from '../apps/brand/clara-wordmark-on-light.svg'
import './about.css'
import './dialog.css'
import { language } from './language'
import { openBrowserTab } from './links'

export const GENOFFICE_URL = 'https://github.com/genspark-ai/genoffice'

interface AboutCopy {
  version: string
  originBefore: string
  originAfter: string
  trademark: string
  notice: string
  license: string
  thirdParty: string
  close: string
}

const COPY: Record<Lang, AboutCopy> = {
  en: {
    version: 'Version',
    originBefore: 'A browser port of ',
    originAfter: ', licensed under the Apache License, Version 2.0.',
    trademark:
      'The Clara name and logo marks are not licensed under Apache-2.0 (Section 6, Trademarks).',
    notice: 'NOTICE',
    license: 'License (Apache-2.0)',
    thirdParty: 'Third-party notices',
    close: 'Close',
  },
  ko: {
    version: '버전',
    originBefore: 'Apache License 2.0으로 배포되는 ',
    originAfter: '를 브라우저용으로 옮긴 편집기입니다.',
    trademark: 'Clara 이름과 로고는 Apache-2.0 라이선스의 허락 범위에 포함되지 않습니다(6조 상표).',
    notice: '고지(NOTICE)',
    license: '라이선스(Apache-2.0)',
    thirdParty: '오픈소스 고지',
    close: '닫기',
  },
  zh: {
    version: '版本',
    originBefore: '基于 ',
    originAfter: ' 移植的浏览器办公套件，采用 Apache License 2.0 许可。',
    trademark: 'Clara 名称和标志不在 Apache-2.0 许可范围内（第 6 条，商标）。',
    notice: '声明 (NOTICE)',
    license: '许可证 (Apache-2.0)',
    thirdParty: '第三方声明',
    close: '关闭',
  },
  'zh-TW': {
    version: '版本',
    originBefore: '基於 ',
    originAfter: ' 移植的瀏覽器辦公套件，採用 Apache License 2.0 授權。',
    trademark: 'Clara 名稱與標誌不在 Apache-2.0 授權範圍內（第 6 條，商標）。',
    notice: '聲明 (NOTICE)',
    license: '授權條款 (Apache-2.0)',
    thirdParty: '第三方聲明',
    close: '關閉',
  },
  ja: {
    version: 'バージョン',
    originBefore: 'Apache License 2.0 で公開されている ',
    originAfter: ' のブラウザ向け移植版です。',
    trademark: 'Clara の名称とロゴは Apache-2.0 の許諾対象外です（第 6 条 商標）。',
    notice: 'NOTICE',
    license: 'ライセンス (Apache-2.0)',
    thirdParty: 'サードパーティ通知',
    close: '閉じる',
  },
  fr: {
    version: 'Version',
    originBefore: 'Un portage navigateur de ',
    originAfter: ', sous licence Apache 2.0.',
    trademark:
      'Le nom et les logos Clara ne sont pas couverts par la licence Apache-2.0 (section 6, Marques).',
    notice: 'NOTICE',
    license: 'Licence (Apache-2.0)',
    thirdParty: 'Mentions tierces',
    close: 'Fermer',
  },
  de: {
    version: 'Version',
    originBefore: 'Eine Browser-Portierung von ',
    originAfter: ', lizenziert unter der Apache-Lizenz 2.0.',
    trademark:
      'Der Name Clara und die Logos sind nicht unter Apache-2.0 lizenziert (Abschnitt 6, Marken).',
    notice: 'NOTICE',
    license: 'Lizenz (Apache-2.0)',
    thirdParty: 'Hinweise zu Drittanbietern',
    close: 'Schließen',
  },
  es: {
    version: 'Versión',
    originBefore: 'Una adaptación para navegador de ',
    originAfter: ', bajo la Licencia Apache 2.0.',
    trademark:
      'El nombre y los logotipos de Clara no están licenciados bajo Apache-2.0 (Sección 6, Marcas).',
    notice: 'NOTICE',
    license: 'Licencia (Apache-2.0)',
    thirdParty: 'Avisos de terceros',
    close: 'Cerrar',
  },
  th: {
    version: 'เวอร์ชัน',
    originBefore: 'พอร์ตสำหรับเบราว์เซอร์ของ ',
    originAfter: ' ภายใต้สัญญาอนุญาต Apache 2.0',
    trademark: 'ชื่อและโลโก้ Clara ไม่ได้รับอนุญาตภายใต้ Apache-2.0 (มาตรา 6 เครื่องหมายการค้า)',
    notice: 'NOTICE',
    license: 'สัญญาอนุญาต (Apache-2.0)',
    thirdParty: 'ประกาศบุคคลที่สาม',
    close: 'ปิด',
  },
  id: {
    version: 'Versi',
    originBefore: 'Porting peramban dari ',
    originAfter: ', berlisensi Apache License 2.0.',
    trademark:
      'Nama dan logo Clara tidak dilisensikan di bawah Apache-2.0 (Bagian 6, Merek Dagang).',
    notice: 'NOTICE',
    license: 'Lisensi (Apache-2.0)',
    thirdParty: 'Pemberitahuan pihak ketiga',
    close: 'Tutup',
  },
  ru: {
    version: 'Версия',
    originBefore: 'Браузерный порт ',
    originAfter: ', распространяемый под лицензией Apache 2.0.',
    trademark:
      'Название и логотипы Clara не лицензируются по Apache-2.0 (раздел 6, Товарные знаки).',
    notice: 'NOTICE',
    license: 'Лицензия (Apache-2.0)',
    thirdParty: 'Уведомления третьих сторон',
    close: 'Закрыть',
  },
  ar: {
    version: 'الإصدار',
    originBefore: 'نسخة متصفح من ',
    originAfter: '، مرخصة بموجب رخصة Apache 2.0.',
    trademark: 'اسم وشعار Clara غير مرخصين بموجب Apache-2.0 (القسم 6، العلامات التجارية).',
    notice: 'NOTICE',
    license: 'الترخيص (Apache-2.0)',
    thirdParty: 'إشعارات الجهات الخارجية',
    close: 'إغلاق',
  },
  pt: {
    version: 'Versão',
    originBefore: 'Uma versão para navegador do ',
    originAfter: ', licenciada sob a Licença Apache 2.0.',
    trademark: 'O nome e os logotipos Clara não são licenciados sob Apache-2.0 (Seção 6, Marcas).',
    notice: 'NOTICE',
    license: 'Licença (Apache-2.0)',
    thirdParty: 'Avisos de terceiros',
    close: 'Fechar',
  },
  it: {
    version: 'Versione',
    originBefore: 'Un porting per browser di ',
    originAfter: ', distribuito con licenza Apache 2.0.',
    trademark:
      'Il nome e i loghi Clara non sono concessi in licenza sotto Apache-2.0 (Sezione 6, Marchi).',
    notice: 'NOTICE',
    license: 'Licenza (Apache-2.0)',
    thirdParty: 'Note di terze parti',
    close: 'Chiudi',
  },
  pl: {
    version: 'Wersja',
    originBefore: 'Wersja przeglądarkowa ',
    originAfter: ', na licencji Apache 2.0.',
    trademark:
      'Nazwa i znaki logo Clara nie są objęte licencją Apache-2.0 (Sekcja 6, Znaki towarowe).',
    notice: 'NOTICE',
    license: 'Licencja (Apache-2.0)',
    thirdParty: 'Informacje o oprogramowaniu zewnętrznym',
    close: 'Zamknij',
  },
  cs: {
    version: 'Verze',
    originBefore: 'Prohlížečový port ',
    originAfter: ', licencovaný pod Apache License 2.0.',
    trademark: 'Název a loga Clara nejsou licencovány pod Apache-2.0 (Oddíl 6, Ochranné známky).',
    notice: 'NOTICE',
    license: 'Licence (Apache-2.0)',
    thirdParty: 'Oznámení třetích stran',
    close: 'Zavřít',
  },
  nl: {
    version: 'Versie',
    originBefore: 'Een browserport van ',
    originAfter: ', gelicentieerd onder Apache-licentie 2.0.',
    trademark:
      'De naam en logo’s van Clara vallen niet onder Apache-2.0 (Sectie 6, Handelsmerken).',
    notice: 'NOTICE',
    license: 'Licentie (Apache-2.0)',
    thirdParty: 'Kennisgevingen van derden',
    close: 'Sluiten',
  },
  ms: {
    version: 'Versi',
    originBefore: 'Port pelayar bagi ',
    originAfter: ', dilesenkan di bawah Lesen Apache 2.0.',
    trademark:
      'Nama dan tanda logo Clara tidak dilesenkan di bawah Apache-2.0 (Seksyen 6, Tanda Dagangan).',
    notice: 'NOTICE',
    license: 'Lesen (Apache-2.0)',
    thirdParty: 'Notis pihak ketiga',
    close: 'Tutup',
  },
  he: {
    version: 'גרסה',
    originBefore: 'גרסת דפדפן של ',
    originAfter: ', תחת רישיון Apache 2.0.',
    trademark: 'השם והסמלים של Clara אינם מורשים תחת Apache-2.0 (סעיף 6, סימני מסחר).',
    notice: 'NOTICE',
    license: 'רישיון (Apache-2.0)',
    thirdParty: 'הודעות צד שלישי',
    close: 'סגור',
  },
  hi: {
    version: 'संस्करण',
    originBefore: '',
    originAfter: ' का ब्राउज़र पोर्ट, Apache लाइसेंस 2.0 के अंतर्गत।',
    trademark:
      'Clara नाम और लोगो चिह्न Apache-2.0 के अंतर्गत लाइसेंसित नहीं हैं (धारा 6, ट्रेडमार्क)।',
    notice: 'NOTICE',
    license: 'लाइसेंस (Apache-2.0)',
    thirdParty: 'तृतीय-पक्ष सूचनाएँ',
    close: 'बंद करें',
  },
  vi: {
    version: 'Phiên bản',
    originBefore: 'Bản chuyển sang trình duyệt của ',
    originAfter: ', theo Giấy phép Apache 2.0.',
    trademark:
      'Tên và biểu trưng Clara không thuộc phạm vi cấp phép của Apache-2.0 (Mục 6, Nhãn hiệu).',
    notice: 'NOTICE',
    license: 'Giấy phép (Apache-2.0)',
    thirdParty: 'Thông báo bên thứ ba',
    close: 'Đóng',
  },
  tr: {
    version: 'Sürüm',
    originBefore: 'Apache 2.0 Lisansı altındaki ',
    originAfter: ' uygulamasının tarayıcı uyarlamasıdır.',
    trademark:
      'Clara adı ve logo işaretleri Apache-2.0 kapsamında lisanslanmamıştır (Bölüm 6, Ticari Markalar).',
    notice: 'NOTICE',
    license: 'Lisans (Apache-2.0)',
    thirdParty: 'Üçüncü taraf bildirimleri',
    close: 'Kapat',
  },
  hu: {
    version: 'Verzió',
    originBefore: 'A(z) ',
    originAfter: ' böngészős átirata, Apache 2.0 licenc alatt.',
    trademark:
      'A Clara név és logó nem tartozik az Apache-2.0 licenc hatálya alá (6. szakasz, Védjegyek).',
    notice: 'NOTICE',
    license: 'Licenc (Apache-2.0)',
    thirdParty: 'Harmadik féltől származó közlemények',
    close: 'Bezárás',
  },
}

function externalLink(href: string, label: string): HTMLAnchorElement {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.textContent = label
  anchor.addEventListener('click', (event) => {
    event.preventDefault()
    openBrowserTab(anchor.href, '_blank', 'noopener,noreferrer')
  })
  return anchor
}

function markImage(src: string, variant: 'light' | 'dark'): HTMLImageElement {
  const img = document.createElement('img')
  img.src = src
  img.alt = 'Clara'
  img.className = `co-about-mark co-about-mark-${variant}`
  img.setAttribute('aria-hidden', 'true')
  return img
}

let openDialog: HTMLDialogElement | null = null

export function showAbout(version: string): void {
  if (openDialog?.isConnected) return
  const copy = COPY[normalizeLang(language)]
  const dialog = document.createElement('dialog')
  dialog.className = 'co-dialog co-about'
  dialog.setAttribute('aria-labelledby', 'co-about-title')

  const form = document.createElement('form')
  form.method = 'dialog'

  const header = document.createElement('div')
  header.className = 'co-about-header'
  const title = document.createElement('h2')
  title.id = 'co-about-title'
  title.className = 'co-about-title'
  title.textContent = 'Clara Office'
  const versionLine = document.createElement('p')
  versionLine.className = 'co-about-version'
  versionLine.textContent = `${copy.version} ${version}`
  header.append(
    markImage(wordmarkLight, 'light'),
    markImage(wordmarkDark, 'dark'),
    title,
    versionLine,
  )

  const origin = document.createElement('p')
  origin.className = 'co-about-body'
  origin.append(
    document.createTextNode(copy.originBefore),
    externalLink(GENOFFICE_URL, 'GenOffice'),
    document.createTextNode(copy.originAfter),
  )

  const trademark = document.createElement('p')
  trademark.className = 'co-about-trademark'
  trademark.textContent = copy.trademark

  const links = document.createElement('div')
  links.className = 'co-about-links'
  const beside = (name: string) => new URL(name, location.href).href
  links.append(
    externalLink(beside('NOTICE'), copy.notice),
    externalLink(beside('LICENSE'), copy.license),
    externalLink(beside('THIRD-PARTY-NOTICES.txt'), copy.thirdParty),
  )

  const footer = document.createElement('footer')
  const close = document.createElement('button')
  close.className = 'primary'
  close.value = 'close'
  close.textContent = copy.close
  footer.append(close)

  form.append(header, origin, trademark, links, footer)
  dialog.append(form)
  dialog.addEventListener('close', () => {
    dialog.remove()
    if (openDialog === dialog) openDialog = null
  })
  openDialog = dialog
  document.body.append(dialog)
  dialog.showModal()
  close.focus()
}
