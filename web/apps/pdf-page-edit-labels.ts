import type { Lang } from '@genoffice/i18n'
import type { LostPart } from '../pdf/compose'

interface PageEditLabels {
  leftOut: string
  signatureWillGo: string
  signatureWillGoWithSave: string
  locked: string
  madeByXfa: string
  parts: Record<LostPart, string>
}

export const PAGE_EDIT_LABELS: Record<Lang, PageEditLabels> = {
  zh: {
    leftOut: '无法保留：{parts}。',
    signatureWillGo: '保存这些页面更改会移除数字签名。撤销更改即可保留签名。',
    signatureWillGoWithSave: '保存这些更改会移除数字签名。如需保留签名，请不要保存。',
    locked: '无法添加有密码的 PDF。请先移除它的密码。',
    madeByXfa: '此 PDF 的页面由 XFA 表单生成，因此无法增减、移动或合并其页面。',
    parts: {
      links: '指向已移除页面的链接',
      scripts: '脚本',
      tags: '无障碍标签',
      xfa: 'XFA 表单数据',
      articles: '文章阅读顺序',
      templates: '隐藏的页面模板',
      applicationData: '其他程序的数据',
      colorProfile: '印刷用颜色配置文件',
      looksOfFields: '表单域的外观',
      signatures: '数字签名',
    },
  },
  en: {
    leftOut: 'Could not be kept: {parts}.',
    signatureWillGo:
      'Saving these page changes removes the digital signature. Undo them to keep it.',
    signatureWillGoWithSave:
      'Saving these changes removes the digital signature. To keep it, do not save them.',
    locked: 'A PDF with a password cannot be added. Remove its password first.',
    madeByXfa:
      'The pages of this PDF are made by an XFA form, so they cannot be added, removed, moved or combined.',
    parts: {
      links: 'links to removed pages',
      scripts: 'scripts',
      tags: 'accessibility tags',
      xfa: 'XFA form data',
      articles: 'article reading order',
      templates: 'hidden page templates',
      applicationData: 'data of other programs',
      colorProfile: 'the color profile for printing',
      looksOfFields: 'the look of form fields',
      signatures: 'digital signatures',
    },
  },
  vi: {
    leftOut: 'Không thể giữ lại: {parts}.',
    signatureWillGo: 'Lưu các thay đổi trang này sẽ xóa chữ ký số. Hãy hoàn tác để giữ chữ ký.',
    signatureWillGoWithSave: 'Lưu các thay đổi này sẽ xóa chữ ký số. Để giữ chữ ký, đừng lưu.',
    locked: 'Không thể thêm PDF có mật khẩu. Trước tiên hãy xóa mật khẩu của tệp đó.',
    madeByXfa:
      'Các trang của PDF này do biểu mẫu XFA tạo ra nên không thể thêm, xóa, di chuyển hoặc ghép chúng.',
    parts: {
      links: 'liên kết đến các trang đã xóa',
      scripts: 'tập lệnh',
      tags: 'thẻ trợ năng',
      xfa: 'dữ liệu biểu mẫu XFA',
      articles: 'thứ tự đọc bài viết',
      templates: 'mẫu trang ẩn',
      applicationData: 'dữ liệu của chương trình khác',
      colorProfile: 'cấu hình màu để in',
      looksOfFields: 'giao diện của các trường biểu mẫu',
      signatures: 'chữ ký số',
    },
  },
  tr: {
    leftOut: 'Korunamadı: {parts}.',
    signatureWillGo:
      'Bu sayfa değişikliklerini kaydetmek dijital imzayı kaldırır. İmzayı korumak için değişiklikleri geri alın.',
    signatureWillGoWithSave:
      'Bu değişiklikleri kaydetmek dijital imzayı kaldırır. İmzayı korumak için kaydetmeyin.',
    locked: 'Parolası olan bir PDF eklenemez. Önce parolasını kaldırın.',
    madeByXfa:
      'Bu PDF’nin sayfalarını bir XFA formu oluşturuyor; bu yüzden sayfaları eklenemez, kaldırılamaz, taşınamaz veya birleştirilemez.',
    parts: {
      links: 'kaldırılan sayfalara giden bağlantılar',
      scripts: 'betikler',
      tags: 'erişilebilirlik etiketleri',
      xfa: 'XFA form verileri',
      articles: 'makale okuma sırası',
      templates: 'gizli sayfa şablonları',
      applicationData: 'diğer programların verileri',
      colorProfile: 'baskı renk profili',
      looksOfFields: 'form alanlarının görünümü',
      signatures: 'dijital imzalar',
    },
  },
  hu: {
    leftOut: 'Nem sikerült megőrizni: {parts}.',
    signatureWillGo:
      'Ezeknek az oldalmódosításoknak a mentése eltávolítja a digitális aláírást. Vonja vissza őket, ha meg szeretné tartani.',
    signatureWillGoWithSave:
      'Ezeknek a módosításoknak a mentése eltávolítja a digitális aláírást. Ha meg szeretné tartani, ne mentse őket.',
    locked: 'Jelszóval védett PDF nem adható hozzá. Előbb távolítsa el a jelszavát.',
    madeByXfa:
      'Ennek a PDF-nek az oldalait egy XFA-űrlap állítja elő, ezért nem lehet hozzáadni, eltávolítani, áthelyezni vagy egyesíteni őket.',
    parts: {
      links: 'eltávolított oldalakra mutató hivatkozások',
      scripts: 'parancsfájlok',
      tags: 'akadálymentességi címkék',
      xfa: 'XFA-űrlapadatok',
      articles: 'cikkek olvasási sorrendje',
      templates: 'rejtett oldalsablonok',
      applicationData: 'más programok adatai',
      colorProfile: 'nyomtatási színprofil',
      looksOfFields: 'az űrlapmezők megjelenése',
      signatures: 'digitális aláírások',
    },
  },
  ja: {
    leftOut: '保持できなかったもの: {parts}。',
    signatureWillGo:
      'このページの変更を保存すると電子署名が削除されます。署名を残すには変更を元に戻してください。',
    signatureWillGoWithSave:
      'この変更を保存すると電子署名が削除されます。署名を残すには保存しないでください。',
    locked: 'パスワード付きの PDF は追加できません。先にパスワードを解除してください。',
    madeByXfa:
      'この PDF のページは XFA フォームで作られているため、追加、削除、移動、結合はできません。',
    parts: {
      links: '削除されたページへのリンク',
      scripts: 'スクリプト',
      tags: 'アクセシビリティタグ',
      xfa: 'XFA フォームデータ',
      articles: 'アーティクルの読み上げ順',
      templates: '非表示のページテンプレート',
      applicationData: '他のプログラムのデータ',
      colorProfile: '印刷用カラープロファイル',
      looksOfFields: 'フォームフィールドの外観',
      signatures: '電子署名',
    },
  },
  ko: {
    leftOut: '유지하지 못한 항목: {parts}.',
    signatureWillGo:
      '이 페이지 변경을 저장하면 디지털 서명이 없어집니다. 서명을 남기려면 실행을 취소하세요.',
    signatureWillGoWithSave:
      '이 변경을 저장하면 디지털 서명이 없어집니다. 서명을 남기려면 저장하지 마세요.',
    locked: '암호가 있는 PDF는 추가할 수 없습니다. 먼저 그 파일의 암호를 제거하세요.',
    madeByXfa:
      '이 PDF의 페이지는 XFA 양식이 만들기 때문에 추가하거나 빼거나 옮기거나 합칠 수 없습니다.',
    parts: {
      links: '없어진 페이지로 가는 링크',
      scripts: '스크립트',
      tags: '접근성 태그',
      xfa: 'XFA 양식 데이터',
      articles: '아티클 읽기 순서',
      templates: '숨겨진 페이지 템플릿',
      applicationData: '다른 프로그램의 데이터',
      colorProfile: '인쇄용 색상 프로필',
      looksOfFields: '양식 필드의 모양',
      signatures: '디지털 서명',
    },
  },
  fr: {
    leftOut: 'Éléments non conservés : {parts}.',
    signatureWillGo:
      'L’enregistrement de ces modifications de pages supprime la signature numérique. Annulez-les pour la conserver.',
    signatureWillGoWithSave:
      'L’enregistrement de ces modifications supprime la signature numérique. Pour la conserver, ne les enregistrez pas.',
    locked: 'Impossible d’ajouter un PDF avec mot de passe. Supprimez d’abord son mot de passe.',
    madeByXfa:
      'Les pages de ce PDF sont produites par un formulaire XFA ; elles ne peuvent être ni ajoutées, ni supprimées, ni déplacées, ni combinées.',
    parts: {
      links: 'liens vers des pages supprimées',
      scripts: 'scripts',
      tags: 'balises d’accessibilité',
      xfa: 'données du formulaire XFA',
      articles: 'ordre de lecture des articles',
      templates: 'modèles de page masqués',
      applicationData: 'données d’autres programmes',
      colorProfile: 'profil de couleurs pour l’impression',
      looksOfFields: 'aspect des champs de formulaire',
      signatures: 'signatures numériques',
    },
  },
  de: {
    leftOut: 'Nicht erhalten geblieben: {parts}.',
    signatureWillGo:
      'Beim Speichern dieser Seitenänderungen wird die digitale Signatur entfernt. Machen Sie sie rückgängig, um die Signatur zu behalten.',
    signatureWillGoWithSave:
      'Beim Speichern dieser Änderungen wird die digitale Signatur entfernt. Speichern Sie nicht, um die Signatur zu behalten.',
    locked:
      'Eine PDF-Datei mit Kennwort kann nicht hinzugefügt werden. Entfernen Sie zuerst das Kennwort.',
    madeByXfa:
      'Die Seiten dieser PDF-Datei werden von einem XFA-Formular erzeugt und können daher nicht hinzugefügt, entfernt, verschoben oder kombiniert werden.',
    parts: {
      links: 'Links zu entfernten Seiten',
      scripts: 'Skripte',
      tags: 'Tags für Barrierefreiheit',
      xfa: 'XFA-Formulardaten',
      articles: 'Lesereihenfolge der Artikel',
      templates: 'ausgeblendete Seitenvorlagen',
      applicationData: 'Daten anderer Programme',
      colorProfile: 'Farbprofil für den Druck',
      looksOfFields: 'Aussehen der Formularfelder',
      signatures: 'digitale Signaturen',
    },
  },
  es: {
    leftOut: 'No se pudo conservar: {parts}.',
    signatureWillGo:
      'Al guardar estos cambios de páginas se elimina la firma digital. Deshágalos para conservarla.',
    signatureWillGoWithSave:
      'Al guardar estos cambios se elimina la firma digital. Para conservarla, no los guarde.',
    locked: 'No se puede añadir un PDF con contraseña. Quite antes su contraseña.',
    madeByXfa:
      'Las páginas de este PDF las genera un formulario XFA, por lo que no se pueden añadir, quitar, mover ni combinar.',
    parts: {
      links: 'enlaces a páginas eliminadas',
      scripts: 'scripts',
      tags: 'etiquetas de accesibilidad',
      xfa: 'datos del formulario XFA',
      articles: 'orden de lectura de los artículos',
      templates: 'plantillas de página ocultas',
      applicationData: 'datos de otros programas',
      colorProfile: 'perfil de color para impresión',
      looksOfFields: 'aspecto de los campos de formulario',
      signatures: 'firmas digitales',
    },
  },
  th: {
    leftOut: 'เก็บไว้ไม่ได้: {parts}',
    signatureWillGo:
      'การบันทึกการเปลี่ยนแปลงหน้าเหล่านี้จะลบลายเซ็นดิจิทัล เลิกทำเพื่อเก็บลายเซ็นไว้',
    signatureWillGoWithSave:
      'การบันทึกการเปลี่ยนแปลงเหล่านี้จะลบลายเซ็นดิจิทัล หากต้องการเก็บลายเซ็นไว้ โปรดอย่าบันทึก',
    locked: 'ไม่สามารถเพิ่ม PDF ที่มีรหัสผ่านได้ โปรดลบรหัสผ่านของไฟล์นั้นก่อน',
    madeByXfa: 'หน้าของ PDF นี้สร้างจากฟอร์ม XFA จึงเพิ่ม ลบ ย้าย หรือรวมหน้าไม่ได้',
    parts: {
      links: 'ลิงก์ไปยังหน้าที่ถูกลบ',
      scripts: 'สคริปต์',
      tags: 'แท็กการช่วยการเข้าถึง',
      xfa: 'ข้อมูลฟอร์ม XFA',
      articles: 'ลำดับการอ่านบทความ',
      templates: 'เทมเพลตหน้าที่ซ่อนอยู่',
      applicationData: 'ข้อมูลของโปรแกรมอื่น',
      colorProfile: 'โปรไฟล์สีสำหรับการพิมพ์',
      looksOfFields: 'ลักษณะของช่องฟอร์ม',
      signatures: 'ลายเซ็นดิจิทัล',
    },
  },
  id: {
    leftOut: 'Tidak dapat dipertahankan: {parts}.',
    signatureWillGo:
      'Menyimpan perubahan halaman ini akan menghapus tanda tangan digital. Urungkan untuk mempertahankannya.',
    signatureWillGoWithSave:
      'Menyimpan perubahan ini akan menghapus tanda tangan digital. Untuk mempertahankannya, jangan simpan.',
    locked: 'PDF dengan kata sandi tidak dapat ditambahkan. Hapus dahulu kata sandinya.',
    madeByXfa:
      'Halaman PDF ini dibuat oleh formulir XFA, sehingga tidak dapat ditambah, dihapus, dipindahkan, atau digabungkan.',
    parts: {
      links: 'tautan ke halaman yang dihapus',
      scripts: 'skrip',
      tags: 'tag aksesibilitas',
      xfa: 'data formulir XFA',
      articles: 'urutan baca artikel',
      templates: 'templat halaman tersembunyi',
      applicationData: 'data program lain',
      colorProfile: 'profil warna untuk pencetakan',
      looksOfFields: 'tampilan bidang formulir',
      signatures: 'tanda tangan digital',
    },
  },
  ru: {
    leftOut: 'Не удалось сохранить: {parts}.',
    signatureWillGo:
      'При сохранении этих изменений страниц цифровая подпись будет удалена. Отмените их, чтобы сохранить её.',
    signatureWillGoWithSave:
      'При сохранении этих изменений цифровая подпись будет удалена. Чтобы сохранить её, не сохраняйте изменения.',
    locked: 'Нельзя добавить PDF с паролем. Сначала снимите с него пароль.',
    madeByXfa:
      'Страницы этого PDF создаются формой XFA, поэтому их нельзя добавлять, удалять, перемещать или объединять.',
    parts: {
      links: 'ссылки на удалённые страницы',
      scripts: 'сценарии',
      tags: 'теги специальных возможностей',
      xfa: 'данные формы XFA',
      articles: 'порядок чтения статей',
      templates: 'скрытые шаблоны страниц',
      applicationData: 'данные других программ',
      colorProfile: 'цветовой профиль для печати',
      looksOfFields: 'вид полей формы',
      signatures: 'цифровые подписи',
    },
  },
  ar: {
    leftOut: 'تعذّر الاحتفاظ بما يلي: {parts}.',
    signatureWillGo:
      'يؤدي حفظ تغييرات الصفحات هذه إلى إزالة التوقيع الرقمي. تراجع عنها للاحتفاظ به.',
    signatureWillGoWithSave:
      'يؤدي حفظ هذه التغييرات إلى إزالة التوقيع الرقمي. للاحتفاظ به، لا تحفظها.',
    locked: 'لا يمكن إضافة ملف PDF له كلمة مرور. أزل كلمة المرور أولاً.',
    madeByXfa:
      'صفحات ملف PDF هذا ينشئها نموذج XFA، لذلك لا يمكن إضافتها أو إزالتها أو نقلها أو دمجها.',
    parts: {
      links: 'الروابط إلى الصفحات المحذوفة',
      scripts: 'البرامج النصية',
      tags: 'علامات إمكانية الوصول',
      xfa: 'بيانات نموذج XFA',
      articles: 'ترتيب قراءة المقالات',
      templates: 'قوالب الصفحات المخفية',
      applicationData: 'بيانات البرامج الأخرى',
      colorProfile: 'ملف تعريف الألوان للطباعة',
      looksOfFields: 'مظهر حقول النموذج',
      signatures: 'التوقيعات الرقمية',
    },
  },
  pt: {
    leftOut: 'Não foi possível manter: {parts}.',
    signatureWillGo:
      'Salvar estas alterações de páginas remove a assinatura digital. Desfaça-as para mantê-la.',
    signatureWillGoWithSave:
      'Salvar estas alterações remove a assinatura digital. Para mantê-la, não as salve.',
    locked: 'Não é possível adicionar um PDF com senha. Remova antes a senha dele.',
    madeByXfa:
      'As páginas deste PDF são geradas por um formulário XFA e, por isso, não podem ser adicionadas, removidas, movidas nem combinadas.',
    parts: {
      links: 'links para páginas removidas',
      scripts: 'scripts',
      tags: 'marcas de acessibilidade',
      xfa: 'dados do formulário XFA',
      articles: 'ordem de leitura dos artigos',
      templates: 'modelos de página ocultos',
      applicationData: 'dados de outros programas',
      colorProfile: 'perfil de cores para impressão',
      looksOfFields: 'aparência dos campos de formulário',
      signatures: 'assinaturas digitais',
    },
  },
  it: {
    leftOut: 'Non è stato possibile mantenere: {parts}.',
    signatureWillGo:
      'Il salvataggio di queste modifiche alle pagine rimuove la firma digitale. Annullale per mantenerla.',
    signatureWillGoWithSave:
      'Il salvataggio di queste modifiche rimuove la firma digitale. Per mantenerla, non salvarle.',
    locked: 'Non è possibile aggiungere un PDF con password. Rimuovi prima la password.',
    madeByXfa:
      'Le pagine di questo PDF sono generate da un modulo XFA, quindi non possono essere aggiunte, rimosse, spostate o unite.',
    parts: {
      links: 'collegamenti a pagine rimosse',
      scripts: 'script',
      tags: 'tag di accessibilità',
      xfa: 'dati del modulo XFA',
      articles: 'ordine di lettura degli articoli',
      templates: 'modelli di pagina nascosti',
      applicationData: 'dati di altri programmi',
      colorProfile: 'profilo colore per la stampa',
      looksOfFields: 'aspetto dei campi modulo',
      signatures: 'firme digitali',
    },
  },
  pl: {
    leftOut: 'Nie udało się zachować: {parts}.',
    signatureWillGo:
      'Zapisanie tych zmian stron usunie podpis cyfrowy. Cofnij je, aby go zachować.',
    signatureWillGoWithSave:
      'Zapisanie tych zmian usunie podpis cyfrowy. Aby go zachować, nie zapisuj ich.',
    locked: 'Nie można dodać pliku PDF z hasłem. Najpierw usuń jego hasło.',
    madeByXfa:
      'Strony tego pliku PDF tworzy formularz XFA, więc nie można ich dodawać, usuwać, przenosić ani łączyć.',
    parts: {
      links: 'łącza do usuniętych stron',
      scripts: 'skrypty',
      tags: 'znaczniki ułatwień dostępu',
      xfa: 'dane formularza XFA',
      articles: 'kolejność czytania artykułów',
      templates: 'ukryte szablony stron',
      applicationData: 'dane innych programów',
      colorProfile: 'profil kolorów do druku',
      looksOfFields: 'wygląd pól formularza',
      signatures: 'podpisy cyfrowe',
    },
  },
  cs: {
    leftOut: 'Nepodařilo se zachovat: {parts}.',
    signatureWillGo:
      'Uložením těchto změn stránek se odstraní digitální podpis. Chcete-li jej zachovat, vraťte změny zpět.',
    signatureWillGoWithSave:
      'Uložením těchto změn se odstraní digitální podpis. Chcete-li jej zachovat, změny neukládejte.',
    locked: 'PDF s heslem nelze přidat. Nejprve odstraňte jeho heslo.',
    madeByXfa:
      'Stránky tohoto PDF vytváří formulář XFA, proto je nelze přidávat, odebírat, přesouvat ani slučovat.',
    parts: {
      links: 'odkazy na odstraněné stránky',
      scripts: 'skripty',
      tags: 'značky usnadnění přístupu',
      xfa: 'data formuláře XFA',
      articles: 'pořadí čtení článků',
      templates: 'skryté šablony stránek',
      applicationData: 'data jiných programů',
      colorProfile: 'barevný profil pro tisk',
      looksOfFields: 'vzhled polí formuláře',
      signatures: 'digitální podpisy',
    },
  },
  nl: {
    leftOut: 'Kon niet worden behouden: {parts}.',
    signatureWillGo:
      'Als u deze paginawijzigingen opslaat, wordt de digitale handtekening verwijderd. Maak ze ongedaan om die te behouden.',
    signatureWillGoWithSave:
      'Als u deze wijzigingen opslaat, wordt de digitale handtekening verwijderd. Sla ze niet op om die te behouden.',
    locked:
      'Een pdf met een wachtwoord kan niet worden toegevoegd. Verwijder eerst het wachtwoord.',
    madeByXfa:
      'De pagina’s van deze pdf worden door een XFA-formulier gemaakt en kunnen daarom niet worden toegevoegd, verwijderd, verplaatst of gecombineerd.',
    parts: {
      links: 'koppelingen naar verwijderde pagina’s',
      scripts: 'scripts',
      tags: 'toegankelijkheidstags',
      xfa: 'XFA-formuliergegevens',
      articles: 'leesvolgorde van artikelen',
      templates: 'verborgen paginasjablonen',
      applicationData: 'gegevens van andere programma’s',
      colorProfile: 'kleurprofiel voor afdrukken',
      looksOfFields: 'uiterlijk van formuliervelden',
      signatures: 'digitale handtekeningen',
    },
  },
  ms: {
    leftOut: 'Tidak dapat dikekalkan: {parts}.',
    signatureWillGo:
      'Menyimpan perubahan halaman ini akan mengalih keluar tandatangan digital. Buat asal untuk mengekalkannya.',
    signatureWillGoWithSave:
      'Menyimpan perubahan ini akan mengalih keluar tandatangan digital. Untuk mengekalkannya, jangan simpan.',
    locked:
      'PDF yang mempunyai kata laluan tidak boleh ditambah. Alih keluar kata laluannya dahulu.',
    madeByXfa:
      'Halaman PDF ini dihasilkan oleh borang XFA, jadi ia tidak boleh ditambah, dialih keluar, dipindahkan atau digabungkan.',
    parts: {
      links: 'pautan ke halaman yang dialih keluar',
      scripts: 'skrip',
      tags: 'tag kebolehcapaian',
      xfa: 'data borang XFA',
      articles: 'susunan bacaan artikel',
      templates: 'templat halaman tersembunyi',
      applicationData: 'data program lain',
      colorProfile: 'profil warna untuk cetakan',
      looksOfFields: 'rupa medan borang',
      signatures: 'tandatangan digital',
    },
  },
  he: {
    leftOut: 'לא ניתן היה לשמור: {parts}.',
    signatureWillGo:
      'שמירת שינויי העמודים האלה מסירה את החתימה הדיגיטלית. בטלו אותם כדי לשמור עליה.',
    signatureWillGoWithSave:
      'שמירת השינויים האלה מסירה את החתימה הדיגיטלית. כדי לשמור עליה, אל תשמרו אותם.',
    locked: 'לא ניתן להוסיף קובץ PDF עם סיסמה. הסירו תחילה את הסיסמה שלו.',
    madeByXfa:
      'העמודים של קובץ ה-PDF הזה נוצרים על ידי טופס XFA, ולכן לא ניתן להוסיף, להסיר, להעביר או למזג אותם.',
    parts: {
      links: 'קישורים לעמודים שהוסרו',
      scripts: 'סקריפטים',
      tags: 'תגי נגישות',
      xfa: 'נתוני טופס XFA',
      articles: 'סדר הקריאה של מאמרים',
      templates: 'תבניות עמוד מוסתרות',
      applicationData: 'נתונים של תוכנות אחרות',
      colorProfile: 'פרופיל הצבע להדפסה',
      looksOfFields: 'המראה של שדות הטופס',
      signatures: 'חתימות דיגיטליות',
    },
  },
  hi: {
    leftOut: 'इन्हें रखा नहीं जा सका: {parts}।',
    signatureWillGo:
      'पेजों के ये बदलाव सहेजने से डिजिटल हस्ताक्षर हट जाता है। उसे रखने के लिए बदलाव पूर्ववत करें।',
    signatureWillGoWithSave:
      'ये बदलाव सहेजने से डिजिटल हस्ताक्षर हट जाता है। उसे रखने के लिए इन्हें न सहेजें।',
    locked: 'पासवर्ड वाली PDF नहीं जोड़ी जा सकती। पहले उसका पासवर्ड हटाएँ।',
    madeByXfa:
      'इस PDF के पेज XFA फ़ॉर्म से बनते हैं, इसलिए उन्हें जोड़ा, हटाया, खिसकाया या मिलाया नहीं जा सकता।',
    parts: {
      links: 'हटाए गए पेजों के लिंक',
      scripts: 'स्क्रिप्ट',
      tags: 'सुलभता टैग',
      xfa: 'XFA फ़ॉर्म डेटा',
      articles: 'लेखों का पढ़ने का क्रम',
      templates: 'छिपे हुए पेज टेम्पलेट',
      applicationData: 'दूसरे प्रोग्रामों का डेटा',
      colorProfile: 'प्रिंट के लिए रंग प्रोफ़ाइल',
      looksOfFields: 'फ़ॉर्म फ़ील्ड का रूप',
      signatures: 'डिजिटल हस्ताक्षर',
    },
  },
  'zh-TW': {
    leftOut: '無法保留：{parts}。',
    signatureWillGo: '儲存這些頁面變更會移除數位簽章。復原變更即可保留簽章。',
    signatureWillGoWithSave: '儲存這些變更會移除數位簽章。若要保留簽章，請不要儲存。',
    locked: '無法加入有密碼的 PDF。請先移除它的密碼。',
    madeByXfa: '此 PDF 的頁面由 XFA 表單產生，因此無法增減、移動或合併其頁面。',
    parts: {
      links: '指向已移除頁面的連結',
      scripts: '指令碼',
      tags: '協助工具標籤',
      xfa: 'XFA 表單資料',
      articles: '文章閱讀順序',
      templates: '隱藏的頁面範本',
      applicationData: '其他程式的資料',
      colorProfile: '列印用色彩描述檔',
      looksOfFields: '表單欄位的外觀',
      signatures: '數位簽章',
    },
  },
}
