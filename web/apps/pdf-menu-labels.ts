/** From the table of GenOffice's shell, which cannot be imported by itself. */
import type { Lang } from '@genoffice/i18n'

interface PdfMenuLabels {
  file: string
  create: string
  open: string
  save: string
  saveAs: string
  print: string
  untitled: string
  saveAsFailed: string
  ownerPassword: string
  passwordTooLong: string
  passwordTooLongDetail: string
  cannotPrint: string
  cannotPrintDetail: string
}

export const PDF_MENU_LABELS: Record<Lang, PdfMenuLabels> = {
  zh: {
    file: '文件',
    create: '新建',
    open: '打开…',
    save: '保存',
    saveAs: '另存为…',
    print: '打印…',
    untitled: '未命名 PDF',
    saveAsFailed: '另存为 PDF 失败',
    ownerPassword: '输入所有者密码…',
    passwordTooLong: '密码过长',
    passwordTooLongDetail: 'PDF 只能使用密码的前 127 个字节。请使用较短的密码。',
    cannotPrint: '无法打印此 PDF',
    cannotPrintDetail: '只有所有者可以打印。如果您知道所有者密码，请在“文件”菜单中输入。',
  },
  en: {
    file: 'File',
    create: 'New',
    open: 'Open…',
    save: 'Save',
    saveAs: 'Save As…',
    print: 'Print…',
    untitled: 'Untitled PDF',
    saveAsFailed: 'Could not save the PDF copy',
    ownerPassword: 'Enter Owner Password…',
    passwordTooLong: 'The password is too long',
    passwordTooLongDetail:
      'A PDF uses only the first 127 bytes of a password. Choose a shorter one.',
    cannotPrint: 'This PDF cannot be printed',
    cannotPrintDetail:
      'Only its owner may print it. If you know the password of the owner, enter it from the File menu.',
  },
  vi: {
    file: 'Tệp',
    create: 'Mới',
    open: 'Mở…',
    save: 'Lưu',
    saveAs: 'Lưu dưới dạng…',
    print: 'In…',
    untitled: 'PDF chưa có tiêu đề',
    saveAsFailed: 'Không thể lưu bản sao PDF',
    ownerPassword: 'Nhập mật khẩu chủ sở hữu…',
    passwordTooLong: 'Mật khẩu quá dài',
    passwordTooLongDetail:
      'Tệp PDF chỉ dùng 127 byte đầu tiên của mật khẩu. Hãy chọn mật khẩu ngắn hơn.',
    cannotPrint: 'Không thể in tệp PDF này',
    cannotPrintDetail:
      'Chỉ chủ sở hữu mới được in. Nếu bạn biết mật khẩu chủ sở hữu, hãy nhập từ menu Tệp.',
  },
  tr: {
    file: 'Dosya',
    create: 'Yeni',
    open: 'Aç…',
    save: 'Kaydet',
    saveAs: 'Farklı Kaydet…',
    print: 'Yazdır…',
    untitled: 'Adsız PDF',
    saveAsFailed: 'PDF kopyası kaydedilemedi',
    ownerPassword: 'Sahip parolasını gir…',
    passwordTooLong: 'Parola çok uzun',
    passwordTooLongDetail:
      'Bir PDF, parolanın yalnızca ilk 127 baytını kullanır. Daha kısa bir parola seçin.',
    cannotPrint: 'Bu PDF yazdırılamaz',
    cannotPrintDetail:
      'Yalnızca sahibi yazdırabilir. Sahip parolasını biliyorsanız Dosya menüsünden girin.',
  },
  hu: {
    file: 'Fájl',
    create: 'Új',
    open: 'Megnyitás…',
    save: 'Mentés',
    saveAs: 'Mentés másként…',
    print: 'Nyomtatás…',
    untitled: 'Névtelen PDF',
    saveAsFailed: 'Nem sikerült menteni a PDF-másolatot',
    ownerPassword: 'Tulajdonosi jelszó megadása…',
    passwordTooLong: 'A jelszó túl hosszú',
    passwordTooLongDetail:
      'A PDF a jelszónak csak az első 127 bájtját használja. Válasszon rövidebbet.',
    cannotPrint: 'Ez a PDF nem nyomtatható',
    cannotPrintDetail:
      'Csak a tulajdonosa nyomtathatja ki. Ha ismeri a tulajdonosi jelszót, adja meg a Fájl menüben.',
  },
  ja: {
    file: 'ファイル',
    create: '新規作成',
    open: '開く…',
    save: '保存',
    saveAs: '名前を付けて保存…',
    print: '印刷…',
    untitled: '無題の PDF',
    saveAsFailed: 'PDF のコピーを保存できませんでした',
    ownerPassword: '所有者パスワードを入力…',
    passwordTooLong: 'パスワードが長すぎます',
    passwordTooLongDetail:
      'PDF で使われるのはパスワードの先頭 127 バイトだけです。短いパスワードを指定してください。',
    cannotPrint: 'この PDF は印刷できません',
    cannotPrintDetail:
      '印刷できるのは所有者だけです。所有者パスワードをご存じの場合は、［ファイル］メニューから入力してください。',
  },
  ko: {
    file: '파일',
    create: '새로 만들기',
    open: '열기…',
    save: '저장',
    saveAs: '다른 이름으로 저장…',
    print: '인쇄…',
    untitled: '제목 없는 PDF',
    saveAsFailed: 'PDF 복사본을 저장할 수 없습니다',
    ownerPassword: '소유자 암호 입력…',
    passwordTooLong: '암호가 너무 깁니다',
    passwordTooLongDetail:
      'PDF는 암호의 처음 127바이트(한글 42자)만 사용합니다. 더 짧은 암호를 입력하세요.',
    cannotPrint: '이 PDF는 인쇄할 수 없습니다',
    cannotPrintDetail:
      '소유자만 인쇄할 수 있습니다. 소유자 암호를 알고 있으면 파일 메뉴에서 입력하세요.',
  },
  fr: {
    file: 'Fichier',
    create: 'Nouveau',
    open: 'Ouvrir…',
    save: 'Enregistrer',
    saveAs: 'Enregistrer sous…',
    print: 'Imprimer…',
    untitled: 'PDF sans titre',
    saveAsFailed: 'Impossible d’enregistrer la copie du PDF',
    ownerPassword: 'Saisir le mot de passe du propriétaire…',
    passwordTooLong: 'Le mot de passe est trop long',
    passwordTooLongDetail:
      'Un PDF n’utilise que les 127 premiers octets d’un mot de passe. Choisissez-en un plus court.',
    cannotPrint: 'Ce PDF ne peut pas être imprimé',
    cannotPrintDetail:
      'Seul son propriétaire peut l’imprimer. Si vous connaissez le mot de passe du propriétaire, saisissez-le depuis le menu Fichier.',
  },
  de: {
    file: 'Datei',
    create: 'Neu',
    open: 'Öffnen…',
    save: 'Speichern',
    saveAs: 'Speichern unter…',
    print: 'Drucken…',
    untitled: 'Unbenanntes PDF',
    saveAsFailed: 'Die PDF-Kopie konnte nicht gespeichert werden',
    ownerPassword: 'Eigentümerkennwort eingeben…',
    passwordTooLong: 'Das Kennwort ist zu lang',
    passwordTooLongDetail:
      'Eine PDF-Datei verwendet nur die ersten 127 Byte eines Kennworts. Wählen Sie ein kürzeres.',
    cannotPrint: 'Diese PDF-Datei kann nicht gedruckt werden',
    cannotPrintDetail:
      'Nur der Eigentümer darf sie drucken. Wenn Sie das Eigentümerkennwort kennen, geben Sie es über das Menü „Datei“ ein.',
  },
  es: {
    file: 'Archivo',
    create: 'Nuevo',
    open: 'Abrir…',
    save: 'Guardar',
    saveAs: 'Guardar como…',
    print: 'Imprimir…',
    untitled: 'PDF sin título',
    saveAsFailed: 'No se pudo guardar la copia del PDF',
    ownerPassword: 'Introducir la contraseña de propietario…',
    passwordTooLong: 'La contraseña es demasiado larga',
    passwordTooLongDetail:
      'Un PDF solo usa los primeros 127 bytes de una contraseña. Elija una más corta.',
    cannotPrint: 'Este PDF no se puede imprimir',
    cannotPrintDetail:
      'Solo su propietario puede imprimirlo. Si conoce la contraseña de propietario, introdúzcala desde el menú Archivo.',
  },
  th: {
    file: 'ไฟล์',
    create: 'สร้างใหม่',
    open: 'เปิด…',
    save: 'บันทึก',
    saveAs: 'บันทึกเป็น…',
    print: 'พิมพ์…',
    untitled: 'PDF ไม่มีชื่อ',
    saveAsFailed: 'บันทึกสำเนา PDF ไม่สำเร็จ',
    ownerPassword: 'ป้อนรหัสผ่านเจ้าของ…',
    passwordTooLong: 'รหัสผ่านยาวเกินไป',
    passwordTooLongDetail: 'PDF ใช้เพียง 127 ไบต์แรกของรหัสผ่าน โปรดเลือกรหัสผ่านที่สั้นกว่านี้',
    cannotPrint: 'ไม่สามารถพิมพ์ PDF นี้ได้',
    cannotPrintDetail:
      'เฉพาะเจ้าของเท่านั้นที่พิมพ์ได้ หากคุณทราบรหัสผ่านเจ้าของ ให้ป้อนจากเมนูไฟล์',
  },
  id: {
    file: 'File',
    create: 'Baru',
    open: 'Buka…',
    save: 'Simpan',
    saveAs: 'Simpan Sebagai…',
    print: 'Cetak…',
    untitled: 'PDF tanpa judul',
    saveAsFailed: 'Gagal menyimpan salinan PDF',
    ownerPassword: 'Masukkan Kata Sandi Pemilik…',
    passwordTooLong: 'Kata sandi terlalu panjang',
    passwordTooLongDetail:
      'PDF hanya memakai 127 byte pertama dari kata sandi. Pilih kata sandi yang lebih pendek.',
    cannotPrint: 'PDF ini tidak dapat dicetak',
    cannotPrintDetail:
      'Hanya pemiliknya yang boleh mencetak. Jika Anda mengetahui kata sandi pemilik, masukkan dari menu File.',
  },
  ru: {
    file: 'Файл',
    create: 'Создать',
    open: 'Открыть…',
    save: 'Сохранить',
    saveAs: 'Сохранить как…',
    print: 'Печать…',
    untitled: 'PDF без названия',
    saveAsFailed: 'Не удалось сохранить копию PDF',
    ownerPassword: 'Ввести пароль владельца…',
    passwordTooLong: 'Пароль слишком длинный',
    passwordTooLongDetail: 'PDF использует только первые 127 байт пароля. Выберите пароль короче.',
    cannotPrint: 'Этот PDF нельзя напечатать',
    cannotPrintDetail:
      'Печатать его может только владелец. Если вы знаете пароль владельца, введите его через меню «Файл».',
  },
  ar: {
    file: 'ملف',
    create: 'جديد',
    open: 'فتح…',
    save: 'حفظ',
    saveAs: 'حفظ باسم…',
    print: 'طباعة…',
    untitled: 'PDF بدون عنوان',
    saveAsFailed: 'تعذّر حفظ نسخة PDF',
    ownerPassword: 'إدخال كلمة مرور المالك…',
    passwordTooLong: 'كلمة المرور طويلة جدًا',
    passwordTooLongDetail: 'يستخدم ملف PDF أول 127 بايت فقط من كلمة المرور. اختر كلمة مرور أقصر.',
    cannotPrint: 'لا يمكن طباعة ملف PDF هذا',
    cannotPrintDetail:
      'يمكن لمالكه فقط طباعته. إذا كنت تعرف كلمة مرور المالك، فأدخلها من قائمة ملف.',
  },
  pt: {
    file: 'Arquivo',
    create: 'Novo',
    open: 'Abrir…',
    save: 'Salvar',
    saveAs: 'Salvar Como…',
    print: 'Imprimir…',
    untitled: 'PDF sem título',
    saveAsFailed: 'Falha ao salvar a cópia do PDF',
    ownerPassword: 'Inserir a senha do proprietário…',
    passwordTooLong: 'A senha é longa demais',
    passwordTooLongDetail:
      'Um PDF usa apenas os primeiros 127 bytes de uma senha. Escolha uma mais curta.',
    cannotPrint: 'Este PDF não pode ser impresso',
    cannotPrintDetail:
      'Somente o proprietário pode imprimi-lo. Se você souber a senha do proprietário, insira-a pelo menu Arquivo.',
  },
  it: {
    file: 'File',
    create: 'Nuovo',
    open: 'Apri…',
    save: 'Salva',
    saveAs: 'Salva con nome…',
    print: 'Stampa…',
    untitled: 'PDF senza titolo',
    saveAsFailed: 'Impossibile salvare la copia del PDF',
    ownerPassword: 'Inserisci la password del proprietario…',
    passwordTooLong: 'La password è troppo lunga',
    passwordTooLongDetail:
      'Un PDF usa solo i primi 127 byte di una password. Scegline una più breve.',
    cannotPrint: 'Questo PDF non può essere stampato',
    cannotPrintDetail:
      'Solo il proprietario può stamparlo. Se conosci la password del proprietario, inseriscila dal menu File.',
  },
  pl: {
    file: 'Plik',
    create: 'Nowy',
    open: 'Otwórz…',
    save: 'Zapisz',
    saveAs: 'Zapisz jako…',
    print: 'Drukuj…',
    untitled: 'PDF bez tytułu',
    saveAsFailed: 'Nie udało się zapisać kopii PDF',
    ownerPassword: 'Wprowadź hasło właściciela…',
    passwordTooLong: 'Hasło jest za długie',
    passwordTooLongDetail: 'Plik PDF używa tylko pierwszych 127 bajtów hasła. Wybierz krótsze.',
    cannotPrint: 'Tego pliku PDF nie można wydrukować',
    cannotPrintDetail:
      'Może go wydrukować tylko właściciel. Jeśli znasz hasło właściciela, wprowadź je z menu Plik.',
  },
  cs: {
    file: 'Soubor',
    create: 'Nový',
    open: 'Otevřít…',
    save: 'Uložit',
    saveAs: 'Uložit jako…',
    print: 'Tisk…',
    untitled: 'PDF bez názvu',
    saveAsFailed: 'Kopii PDF se nepodařilo uložit',
    ownerPassword: 'Zadat heslo vlastníka…',
    passwordTooLong: 'Heslo je příliš dlouhé',
    passwordTooLongDetail: 'PDF používá jen prvních 127 bajtů hesla. Zvolte kratší.',
    cannotPrint: 'Tento soubor PDF nelze vytisknout',
    cannotPrintDetail:
      'Vytisknout ho může jen vlastník. Pokud znáte heslo vlastníka, zadejte ho z nabídky Soubor.',
  },
  nl: {
    file: 'Bestand',
    create: 'Nieuw',
    open: 'Openen…',
    save: 'Opslaan',
    saveAs: 'Opslaan als…',
    print: 'Afdrukken…',
    untitled: 'Naamloze PDF',
    saveAsFailed: 'PDF-kopie kon niet worden opgeslagen',
    ownerPassword: 'Eigenaarswachtwoord invoeren…',
    passwordTooLong: 'Het wachtwoord is te lang',
    passwordTooLongDetail:
      'Een pdf gebruikt alleen de eerste 127 bytes van een wachtwoord. Kies een korter wachtwoord.',
    cannotPrint: 'Deze pdf kan niet worden afgedrukt',
    cannotPrintDetail:
      'Alleen de eigenaar mag deze afdrukken. Als u het eigenaarswachtwoord kent, voert u het in via het menu Bestand.',
  },
  ms: {
    file: 'Fail',
    create: 'Baharu',
    open: 'Buka…',
    save: 'Simpan',
    saveAs: 'Simpan Sebagai…',
    print: 'Cetak…',
    untitled: 'PDF tanpa tajuk',
    saveAsFailed: 'Gagal menyimpan salinan PDF',
    ownerPassword: 'Masukkan Kata Laluan Pemilik…',
    passwordTooLong: 'Kata laluan terlalu panjang',
    passwordTooLongDetail:
      'PDF hanya menggunakan 127 bait pertama kata laluan. Pilih yang lebih pendek.',
    cannotPrint: 'PDF ini tidak boleh dicetak',
    cannotPrintDetail:
      'Hanya pemiliknya boleh mencetak. Jika anda tahu kata laluan pemilik, masukkannya daripada menu Fail.',
  },
  he: {
    file: 'קובץ',
    create: 'חדש',
    open: 'פתיחה…',
    save: 'שמירה',
    saveAs: 'שמירה בשם…',
    print: 'הדפסה…',
    untitled: 'PDF ללא שם',
    saveAsFailed: 'לא ניתן לשמור את עותק ה-PDF',
    ownerPassword: 'הזנת סיסמת הבעלים…',
    passwordTooLong: 'הסיסמה ארוכה מדי',
    passwordTooLongDetail:
      'קובץ PDF משתמש רק ב-127 הבתים הראשונים של הסיסמה. יש לבחור סיסמה קצרה יותר.',
    cannotPrint: 'לא ניתן להדפיס את קובץ ה-PDF הזה',
    cannotPrintDetail:
      'רק הבעלים רשאי להדפיס אותו. אם ידועה לך סיסמת הבעלים, יש להזין אותה מתפריט קובץ.',
  },
  hi: {
    file: 'फ़ाइल',
    create: 'नया',
    open: 'खोलें…',
    save: 'सहेजें',
    saveAs: 'इस रूप में सहेजें…',
    print: 'प्रिंट करें…',
    untitled: 'अनाम PDF',
    saveAsFailed: 'PDF की प्रति सहेजी नहीं जा सकी',
    ownerPassword: 'स्वामी पासवर्ड दर्ज करें…',
    passwordTooLong: 'पासवर्ड बहुत लंबा है',
    passwordTooLongDetail:
      'PDF पासवर्ड के केवल पहले 127 बाइट का उपयोग करता है। छोटा पासवर्ड चुनें।',
    cannotPrint: 'इस PDF को प्रिंट नहीं किया जा सकता',
    cannotPrintDetail:
      'केवल इसका स्वामी इसे प्रिंट कर सकता है। अगर आपको स्वामी पासवर्ड पता है, तो उसे फ़ाइल मेनू से दर्ज करें।',
  },
  'zh-TW': {
    file: '檔案',
    create: '新增',
    open: '開啟…',
    save: '儲存',
    saveAs: '另存新檔…',
    print: '列印…',
    untitled: '未命名 PDF',
    saveAsFailed: '另存為 PDF 失敗',
    ownerPassword: '輸入擁有者密碼…',
    passwordTooLong: '密碼過長',
    passwordTooLongDetail: 'PDF 只會使用密碼的前 127 個位元組。請使用較短的密碼。',
    cannotPrint: '無法列印此 PDF',
    cannotPrintDetail: '只有擁有者可以列印。如果您知道擁有者密碼，請從「檔案」功能表輸入。',
  },
}
