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
  exportAsWord: string
  exportAsPowerPoint: string
  exportAsExcel: string
  ownerPassword: string
  passwordTooLong: string
  passwordTooLongDetail: string
  passwordNotTyped: string
  passwordNotTypedDetail: string
  limitsNobody: string
  limitsNobodyDetail: string
  hiddenLayers: string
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
    passwordNotTyped: '密码中有无法输入的字符',
    passwordNotTypedDetail:
      '其他程序中可能无法再次输入该密码，例如其中有不可见字符或全角字符。请直接键入密码，不要粘贴，或换一个密码。',
    limitsNobody: '这些限制不会起作用',
    limitsNobodyDetail:
      '只有当所有者密码与打开文件的密码不同时，读者才会受到限制。请输入所有者密码，或允许所有操作。',
    hiddenLayers: '此 PDF 有隐藏的图层，而此命令会使它们显示出来，因此没有创建新文件。',
    exportAsWord: '导出为 Word…',
    exportAsPowerPoint: '导出为 PPT…',
    exportAsExcel: '导出为 Excel…',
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
    passwordNotTyped: 'The password has letters that cannot be typed',
    passwordNotTypedDetail:
      'Another program could not open the PDF with it. The password has invisible or full-width letters, for example, or letters written in parts. Type it instead of pasting it, or choose another one.',
    limitsNobody: 'These limits would stop nobody',
    limitsNobodyDetail:
      'Readers are held to the limits only when the owner password differs from the password that opens the file. Enter an owner password, or allow everything.',
    hiddenLayers:
      'This PDF has hidden layers, and this command would show them. No new file was made.',
    exportAsWord: 'Export as Word…',
    exportAsPowerPoint: 'Export as PowerPoint…',
    exportAsExcel: 'Export as Excel…',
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
    passwordNotTyped: 'Mật khẩu có ký tự không thể gõ được',
    passwordNotTypedDetail:
      'Chương trình khác sẽ không mở được tệp PDF bằng mật khẩu này, ví dụ vì có ký tự ẩn, ký tự toàn chiều rộng hoặc ký tự ghép rời. Hãy gõ mật khẩu thay vì dán, hoặc chọn mật khẩu khác.',
    limitsNobody: 'Các giới hạn này không ngăn được ai',
    limitsNobodyDetail:
      'Người đọc chỉ bị giới hạn khi mật khẩu chủ sở hữu khác với mật khẩu mở tệp. Hãy nhập mật khẩu chủ sở hữu hoặc cho phép tất cả.',
    hiddenLayers:
      'PDF này có các lớp bị ẩn và lệnh này sẽ làm chúng hiện ra. Không có tệp mới nào được tạo.',
    exportAsWord: 'Xuất dưới dạng Word…',
    exportAsPowerPoint: 'Xuất dưới dạng PowerPoint…',
    exportAsExcel: 'Xuất dưới dạng Excel…',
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
    passwordNotTyped: 'Parolada yazılamayan karakterler var',
    passwordNotTypedDetail:
      'Başka bir program PDF’yi bu parolayla açamaz; örneğin görünmeyen, tam genişlikte veya parçalı yazılmış karakterler var. Parolayı yapıştırmak yerine yazın ya da başka bir parola seçin.',
    limitsNobody: 'Bu sınırlamalar kimseyi durdurmaz',
    limitsNobodyDetail:
      'Okuyucular yalnızca sahip parolası dosyayı açan paroladan farklıysa sınırlanır. Bir sahip parolası girin ya da her şeye izin verin.',
    hiddenLayers:
      'Bu PDF’de gizli katmanlar var ve bu komut onları görünür yapardı. Yeni dosya oluşturulmadı.',
    exportAsWord: 'Word Olarak Dışa Aktar…',
    exportAsPowerPoint: 'PowerPoint Olarak Dışa Aktar…',
    exportAsExcel: 'Excel Olarak Dışa Aktar…',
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
    passwordNotTyped: 'A jelszóban nem begépelhető karakterek vannak',
    passwordNotTypedDetail:
      'Más program nem tudná megnyitni vele a PDF-et, például láthatatlan, teljes szélességű vagy részekből álló karakterek miatt. Gépelje be a jelszót beillesztés helyett, vagy válasszon másikat.',
    limitsNobody: 'Ezek a korlátozások senkit sem állítanának meg',
    limitsNobodyDetail:
      'Az olvasókra csak akkor vonatkoznak, ha a tulajdonosi jelszó eltér a fájlt megnyitó jelszótól. Adjon meg tulajdonosi jelszót, vagy engedélyezzen mindent.',
    hiddenLayers:
      'Ebben a PDF-ben rejtett rétegek vannak, és ez a parancs láthatóvá tenné őket. Nem készült új fájl.',
    exportAsWord: 'Exportálás Word formátumba…',
    exportAsPowerPoint: 'Exportálás PowerPoint formátumba…',
    exportAsExcel: 'Exportálás Excel formátumba…',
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
    passwordNotTyped: 'パスワードに入力できない文字があります',
    passwordNotTypedDetail:
      '見えない文字、全角文字、分解された文字などがあり、ほかのプログラムではこのパスワードで PDF を開けません。貼り付けずに入力するか、別のパスワードを指定してください。',
    limitsNobody: 'この制限は誰にも効きません',
    limitsNobodyDetail:
      '読者に制限がかかるのは、所有者のパスワードがファイルを開くパスワードと異なる場合だけです。所有者のパスワードを入力するか、すべての操作を許可してください。',
    hiddenLayers:
      'この PDF には非表示のレイヤーがあり、このコマンドを実行すると表示されてしまいます。新しいファイルは作成されませんでした。',
    exportAsWord: 'Word として書き出す…',
    exportAsPowerPoint: 'PowerPoint として書き出す…',
    exportAsExcel: 'Excel として書き出す…',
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
    passwordNotTyped: '암호에 칠 수 없는 글자가 있습니다',
    passwordNotTypedDetail:
      '보이지 않는 글자, 전각 글자, 풀어 쓴 글자처럼 다른 프로그램에서 칠 수 없는 글자가 있어 이 암호로 PDF를 열 수 없게 됩니다. 붙여 넣지 말고 직접 입력하거나 다른 암호를 쓰세요.',
    limitsNobody: '이 제한은 지켜지지 않습니다',
    limitsNobodyDetail:
      '제한은 소유자 비밀번호가 열기 비밀번호와 다를 때만 지켜집니다. 소유자 비밀번호를 입력하거나 모든 작업을 허용하세요.',
    hiddenLayers:
      '이 PDF에는 숨겨진 레이어가 있고, 이 명령은 그것을 보이게 만듭니다. 새 파일을 만들지 않았습니다.',
    exportAsWord: 'Word로 내보내기…',
    exportAsPowerPoint: 'PowerPoint로 내보내기…',
    exportAsExcel: 'Excel로 내보내기…',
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
    passwordNotTyped: 'Le mot de passe contient des caractères impossibles à saisir',
    passwordNotTypedDetail:
      'Un autre programme ne pourrait pas ouvrir le PDF avec ce mot de passe, par exemple à cause de caractères invisibles, pleine chasse ou décomposés. Saisissez-le au lieu de le coller, ou choisissez-en un autre.',
    limitsNobody: 'Ces limites n’arrêteraient personne',
    limitsNobodyDetail:
      'Les lecteurs n’y sont soumis que si le mot de passe propriétaire est différent de celui qui ouvre le fichier. Saisissez un mot de passe propriétaire ou autorisez tout.',
    hiddenLayers:
      'Ce PDF contient des calques masqués, et cette commande les rendrait visibles. Aucun fichier n’a été créé.',
    exportAsWord: 'Exporter en Word…',
    exportAsPowerPoint: 'Exporter en PowerPoint…',
    exportAsExcel: 'Exporter en Excel…',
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
    passwordNotTyped: 'Das Kennwort enthält Zeichen, die niemand eingeben kann',
    passwordNotTypedDetail:
      'Ein anderes Programm könnte die PDF damit nicht öffnen, etwa wegen unsichtbarer, vollbreiter oder zerlegter Zeichen. Tippen Sie das Kennwort ein, statt es einzufügen, oder wählen Sie ein anderes.',
    limitsNobody: 'Diese Einschränkungen würden niemanden aufhalten',
    limitsNobodyDetail:
      'Sie gelten für Leser nur, wenn sich das Besitzer-Kennwort von dem Kennwort unterscheidet, das die Datei öffnet. Geben Sie ein Besitzer-Kennwort ein, oder erlauben Sie alles.',
    hiddenLayers:
      'Diese PDF hat ausgeblendete Ebenen, und dieser Befehl würde sie sichtbar machen. Es wurde keine neue Datei erstellt.',
    exportAsWord: 'Als Word exportieren…',
    exportAsPowerPoint: 'Als PowerPoint exportieren…',
    exportAsExcel: 'Als Excel exportieren…',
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
    passwordNotTyped: 'La contraseña tiene caracteres que no se pueden escribir',
    passwordNotTypedDetail:
      'Otro programa no podría abrir el PDF con ella, por ejemplo por caracteres invisibles, de ancho completo o descompuestos. Escriba la contraseña en lugar de pegarla, o elija otra.',
    limitsNobody: 'Estos límites no detendrían a nadie',
    limitsNobodyDetail:
      'Los lectores solo quedan sujetos a ellos si la contraseña de propietario es distinta de la que abre el archivo. Introduzca una contraseña de propietario o permita todo.',
    hiddenLayers:
      'Este PDF tiene capas ocultas y este comando las mostraría. No se ha creado ningún archivo.',
    exportAsWord: 'Exportar como Word…',
    exportAsPowerPoint: 'Exportar como PowerPoint…',
    exportAsExcel: 'Exportar como Excel…',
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
    passwordNotTyped: 'รหัสผ่านมีอักขระที่พิมพ์ไม่ได้',
    passwordNotTypedDetail:
      'โปรแกรมอื่นจะเปิด PDF ด้วยรหัสผ่านนี้ไม่ได้ เช่น มีอักขระที่มองไม่เห็นหรืออักขระเต็มความกว้าง โปรดพิมพ์รหัสผ่านแทนการวาง หรือเลือกรหัสผ่านอื่น',
    limitsNobody: 'ข้อจำกัดเหล่านี้จะไม่มีผลกับใคร',
    limitsNobodyDetail:
      'ผู้อ่านจะถูกจำกัดก็ต่อเมื่อรหัสผ่านเจ้าของต่างจากรหัสผ่านที่ใช้เปิดไฟล์ โปรดป้อนรหัสผ่านเจ้าของ หรืออนุญาตทุกอย่าง',
    hiddenLayers:
      'PDF นี้มีเลเยอร์ที่ซ่อนอยู่ และคำสั่งนี้จะทำให้เลเยอร์เหล่านั้นแสดงขึ้นมา จึงไม่ได้สร้างไฟล์ใหม่',
    exportAsWord: 'ส่งออกเป็น Word…',
    exportAsPowerPoint: 'ส่งออกเป็น PowerPoint…',
    exportAsExcel: 'ส่งออกเป็น Excel…',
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
    passwordNotTyped: 'Kata sandi berisi karakter yang tidak dapat diketik',
    passwordNotTypedDetail:
      'Program lain tidak dapat membuka PDF dengan kata sandi ini, misalnya karena ada karakter tak terlihat, karakter lebar penuh, atau karakter terurai. Ketik kata sandi, jangan ditempel, atau pilih yang lain.',
    limitsNobody: 'Batasan ini tidak akan menghentikan siapa pun',
    limitsNobodyDetail:
      'Pembaca hanya dibatasi jika kata sandi pemilik berbeda dari kata sandi yang membuka file. Masukkan kata sandi pemilik, atau izinkan semuanya.',
    hiddenLayers:
      'PDF ini memiliki lapisan tersembunyi, dan perintah ini akan menampilkannya. Tidak ada file baru yang dibuat.',
    exportAsWord: 'Ekspor sebagai Word…',
    exportAsPowerPoint: 'Ekspor sebagai PowerPoint…',
    exportAsExcel: 'Ekspor sebagai Excel…',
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
    passwordNotTyped: 'В пароле есть символы, которые нельзя ввести',
    passwordNotTypedDetail:
      'Другая программа не сможет открыть PDF с этим паролем, например из-за невидимых, полноширинных или разложенных на части символов. Введите пароль вручную, а не вставляйте его, или выберите другой.',
    limitsNobody: 'Эти ограничения никого не остановят',
    limitsNobodyDetail:
      'Они действуют на читателей, только если пароль владельца отличается от пароля, который открывает файл. Введите пароль владельца или разрешите всё.',
    hiddenLayers:
      'В этом PDF есть скрытые слои, и эта команда сделала бы их видимыми. Новый файл не создан.',
    exportAsWord: 'Экспортировать в Word…',
    exportAsPowerPoint: 'Экспортировать в PowerPoint…',
    exportAsExcel: 'Экспортировать в Excel…',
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
    passwordNotTyped: 'تحتوي كلمة المرور على أحرف لا يمكن كتابتها',
    passwordNotTypedDetail:
      'لن يتمكن برنامج آخر من فتح ملف PDF بها، بسبب أحرف غير مرئية أو كاملة العرض أو مفككة مثلًا. اكتب كلمة المرور بدلًا من لصقها، أو اختر غيرها.',
    limitsNobody: 'لن تمنع هذه القيود أحدًا',
    limitsNobodyDetail:
      'لا تسري القيود على القراء إلا إذا اختلفت كلمة مرور المالك عن كلمة المرور التي تفتح الملف. أدخل كلمة مرور للمالك، أو اسمح بكل شيء.',
    hiddenLayers:
      'يحتوي ملف PDF هذا على طبقات مخفية، وسيؤدي هذا الأمر إلى إظهارها. لم يتم إنشاء ملف جديد.',
    exportAsWord: 'تصدير كملف Word…',
    exportAsPowerPoint: 'تصدير كملف PowerPoint…',
    exportAsExcel: 'تصدير كملف Excel…',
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
    passwordNotTyped: 'A senha tem caracteres que não podem ser digitados',
    passwordNotTypedDetail:
      'Outro programa não conseguiria abrir o PDF com ela, por exemplo por causa de caracteres invisíveis, de largura total ou decompostos. Digite a senha em vez de colá-la ou escolha outra.',
    limitsNobody: 'Esses limites não impediriam ninguém',
    limitsNobodyDetail:
      'Os leitores só ficam sujeitos a eles quando a senha do proprietário é diferente da que abre o arquivo. Insira uma senha do proprietário ou permita tudo.',
    hiddenLayers:
      'Este PDF tem camadas ocultas, e este comando as mostraria. Nenhum arquivo novo foi criado.',
    exportAsWord: 'Exportar como Word…',
    exportAsPowerPoint: 'Exportar como PowerPoint…',
    exportAsExcel: 'Exportar como Excel…',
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
    passwordNotTyped: 'La password contiene caratteri che non si possono digitare',
    passwordNotTypedDetail:
      'Un altro programma non potrebbe aprire il PDF con questa password, ad esempio per caratteri invisibili, a larghezza intera o scomposti. Digita la password invece di incollarla oppure scegline un’altra.',
    limitsNobody: 'Questi limiti non fermerebbero nessuno',
    limitsNobodyDetail:
      'I lettori sono soggetti ai limiti solo se la password del proprietario è diversa da quella che apre il file. Inserisci una password del proprietario oppure consenti tutto.',
    hiddenLayers:
      'Questo PDF contiene livelli nascosti e questo comando li renderebbe visibili. Non è stato creato alcun file.',
    exportAsWord: 'Esporta come Word…',
    exportAsPowerPoint: 'Esporta come PowerPoint…',
    exportAsExcel: 'Esporta come Excel…',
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
    passwordNotTyped: 'Hasło zawiera znaki, których nie można wpisać',
    passwordNotTypedDetail:
      'Inny program nie otworzy pliku PDF tym hasłem, na przykład z powodu znaków niewidocznych, pełnej szerokości lub rozłożonych. Wpisz hasło zamiast je wklejać albo wybierz inne.',
    limitsNobody: 'Te ograniczenia nikogo nie powstrzymają',
    limitsNobodyDetail:
      'Czytających obowiązują one tylko wtedy, gdy hasło właściciela różni się od hasła otwierającego plik. Wprowadź hasło właściciela albo zezwól na wszystko.',
    hiddenLayers:
      'Ten plik PDF ma ukryte warstwy, a to polecenie by je pokazało. Nie utworzono nowego pliku.',
    exportAsWord: 'Eksportuj jako Word…',
    exportAsPowerPoint: 'Eksportuj jako PowerPoint…',
    exportAsExcel: 'Eksportuj jako Excel…',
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
    passwordNotTyped: 'Heslo obsahuje znaky, které nelze napsat',
    passwordNotTypedDetail:
      'Jiný program by s ním PDF neotevřel, například kvůli neviditelným znakům, znakům s plnou šířkou nebo rozloženým znakům. Heslo místo vložení napište, nebo zvolte jiné.',
    limitsNobody: 'Tato omezení by nikoho nezastavila',
    limitsNobodyDetail:
      'Čtenáři se jimi musí řídit jen tehdy, když se heslo vlastníka liší od hesla, které soubor otevírá. Zadejte heslo vlastníka, nebo povolte vše.',
    hiddenLayers:
      'Toto PDF má skryté vrstvy a tento příkaz by je zobrazil. Nový soubor nebyl vytvořen.',
    exportAsWord: 'Exportovat jako Word…',
    exportAsPowerPoint: 'Exportovat jako PowerPoint…',
    exportAsExcel: 'Exportovat jako Excel…',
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
    passwordNotTyped: 'Het wachtwoord bevat tekens die niemand kan typen',
    passwordNotTypedDetail:
      'Een ander programma kan de PDF er niet mee openen, bijvoorbeeld door onzichtbare tekens, tekens van volle breedte of tekens die uit losse delen bestaan. Typ het wachtwoord in plaats van het te plakken, of kies een ander.',
    limitsNobody: 'Deze beperkingen houden niemand tegen',
    limitsNobodyDetail:
      'Ze gelden voor lezers alleen als het eigenaarswachtwoord verschilt van het wachtwoord waarmee het bestand opent. Voer een eigenaarswachtwoord in, of sta alles toe.',
    hiddenLayers:
      'Deze PDF heeft verborgen lagen en deze opdracht zou ze zichtbaar maken. Er is geen nieuw bestand gemaakt.',
    exportAsWord: 'Exporteren als Word…',
    exportAsPowerPoint: 'Exporteren als PowerPoint…',
    exportAsExcel: 'Exporteren als Excel…',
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
    passwordNotTyped: 'Kata laluan mengandungi aksara yang tidak dapat ditaip',
    passwordNotTypedDetail:
      'Program lain tidak dapat membuka PDF dengannya, contohnya kerana aksara halimunan, aksara lebar penuh atau aksara terurai. Taip kata laluan dan jangan tampal, atau pilih yang lain.',
    limitsNobody: 'Had ini tidak akan menghalang sesiapa',
    limitsNobodyDetail:
      'Pembaca hanya dihadkan apabila kata laluan pemilik berbeza daripada kata laluan yang membuka fail. Masukkan kata laluan pemilik, atau benarkan semuanya.',
    hiddenLayers:
      'PDF ini mempunyai lapisan tersembunyi, dan perintah ini akan memaparkannya. Tiada fail baharu dibuat.',
    exportAsWord: 'Eksport sebagai Word…',
    exportAsPowerPoint: 'Eksport sebagai PowerPoint…',
    exportAsExcel: 'Eksport sebagai Excel…',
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
    passwordNotTyped: 'הסיסמה מכילה תווים שאי אפשר להקליד',
    passwordNotTypedDetail:
      'תוכנה אחרת לא תוכל לפתוח איתה את ה-PDF, למשל בגלל תווים בלתי נראים, תווים ברוחב מלא או תווים מפורקים. יש להקליד את הסיסמה במקום להדביק אותה, או לבחור סיסמה אחרת.',
    limitsNobody: 'ההגבלות האלה לא יעצרו איש',
    limitsNobodyDetail:
      'הן חלות על הקוראים רק כאשר סיסמת הבעלים שונה מהסיסמה שפותחת את הקובץ. יש להזין סיסמת בעלים, או לאפשר הכול.',
    hiddenLayers: 'ב-PDF הזה יש שכבות מוסתרות, והפקודה הזאת הייתה מציגה אותן. לא נוצר קובץ חדש.',
    exportAsWord: 'ייצוא כ-Word…',
    exportAsPowerPoint: 'ייצוא כ-PowerPoint…',
    exportAsExcel: 'ייצוא כ-Excel…',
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
    passwordNotTyped: 'पासवर्ड में ऐसे अक्षर हैं जिन्हें टाइप नहीं किया जा सकता',
    passwordNotTypedDetail:
      'कोई दूसरा प्रोग्राम इससे PDF नहीं खोल पाएगा, जैसे अदृश्य या पूरी चौड़ाई वाले अक्षरों के कारण। पासवर्ड चिपकाने के बजाय टाइप करें, या कोई दूसरा चुनें।',
    limitsNobody: 'ये सीमाएँ किसी को नहीं रोकेंगी',
    limitsNobodyDetail:
      'पाठकों पर सीमाएँ तभी लागू होती हैं जब मालिक का पासवर्ड फ़ाइल खोलने वाले पासवर्ड से अलग हो। मालिक का पासवर्ड दर्ज करें, या सब कुछ की अनुमति दें।',
    hiddenLayers:
      'इस PDF में छिपी हुई लेयर हैं और यह कमांड उन्हें दिखा देता। कोई नई फ़ाइल नहीं बनाई गई।',
    exportAsWord: 'Word के रूप में निर्यात करें…',
    exportAsPowerPoint: 'PowerPoint के रूप में निर्यात करें…',
    exportAsExcel: 'Excel के रूप में निर्यात करें…',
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
    passwordNotTyped: '密碼中有無法輸入的字元',
    passwordNotTypedDetail:
      '其他程式可能無法再次輸入此密碼，例如其中有看不見的字元或全形字元。請直接輸入密碼，不要貼上，或改用其他密碼。',
    limitsNobody: '這些限制不會有作用',
    limitsNobodyDetail:
      '只有當擁有者密碼與開啟檔案的密碼不同時，讀者才會受到限制。請輸入擁有者密碼，或允許所有操作。',
    hiddenLayers: '此 PDF 有隱藏的圖層，而此命令會使它們顯示出來，因此沒有建立新檔案。',
    exportAsWord: '匯出為 Word…',
    exportAsPowerPoint: '匯出為 PPT…',
    exportAsExcel: '匯出為 Excel…',
    cannotPrint: '無法列印此 PDF',
    cannotPrintDetail: '只有擁有者可以列印。如果您知道擁有者密碼，請從「檔案」功能表輸入。',
  },
}
