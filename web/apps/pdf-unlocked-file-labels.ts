import type { Lang } from '@genoffice/i18n'

interface UnlockedFileLabels {
  cancel: string
  withoutPassword: string
  withoutPasswordDetail: string
  copyForbidden: string
  needsOwnerPassword: string
}

export const UNLOCKED_FILE_LABELS: Record<Lang, UnlockedFileLabels> = {
  zh: {
    cancel: '取消',
    withoutPassword: '新文件将没有密码',
    withoutPasswordDetail:
      '此 PDF 受密码保护，但新文件不受保护。任何拿到该文件的人都可以打开、复制和修改它。',
    copyForbidden: '此 PDF 的所有者不允许复制其内容',
    needsOwnerPassword: '需要所有者密码。',
  },
  en: {
    cancel: 'Cancel',
    withoutPassword: 'The new file will have no password',
    withoutPasswordDetail:
      'This PDF is protected, but the new file is not. Anyone who gets that file can open, copy and change it.',
    copyForbidden: 'The owner of this PDF does not allow copying',
    needsOwnerPassword: 'This needs the password of the owner.',
  },
  vi: {
    cancel: 'Hủy',
    withoutPassword: 'Tệp mới sẽ không có mật khẩu',
    withoutPasswordDetail:
      'PDF này được bảo vệ, nhưng tệp mới thì không. Bất kỳ ai có tệp đó đều có thể mở, sao chép và thay đổi nó.',
    copyForbidden: 'Chủ sở hữu của PDF này không cho phép sao chép',
    needsOwnerPassword: 'Cần có mật khẩu của chủ sở hữu.',
  },
  tr: {
    cancel: 'İptal',
    withoutPassword: 'Yeni dosyanın parolası olmayacak',
    withoutPasswordDetail:
      'Bu PDF korumalı, ancak yeni dosya korumalı değil. Dosyayı alan herkes onu açabilir, kopyalayabilir ve değiştirebilir.',
    copyForbidden: 'Bu PDF’nin sahibi kopyalamaya izin vermiyor',
    needsOwnerPassword: 'Bunun için sahip parolası gerekir.',
  },
  hu: {
    cancel: 'Mégse',
    withoutPassword: 'Az új fájlnak nem lesz jelszava',
    withoutPasswordDetail:
      'Ez a PDF védett, de az új fájl nem az. Bárki megnyithatja, másolhatja és módosíthatja, aki hozzájut.',
    copyForbidden: 'A PDF tulajdonosa nem engedélyezi a másolást',
    needsOwnerPassword: 'Ehhez a tulajdonosi jelszó szükséges.',
  },
  ja: {
    cancel: 'キャンセル',
    withoutPassword: '新しいファイルにはパスワードが付きません',
    withoutPasswordDetail:
      'この PDF は保護されていますが、新しいファイルは保護されません。ファイルを入手した人は誰でも開いて、コピーし、変更できます。',
    copyForbidden: 'この PDF の所有者はコピーを許可していません',
    needsOwnerPassword: '所有者パスワードが必要です。',
  },
  ko: {
    cancel: '취소',
    withoutPassword: '새 파일에는 암호가 없습니다',
    withoutPasswordDetail:
      '이 PDF는 보호되어 있지만 새 파일은 보호되지 않습니다. 그 파일을 받은 사람은 누구나 열고, 복사하고, 고칠 수 있습니다.',
    copyForbidden: '이 PDF의 소유자가 복사를 허용하지 않습니다',
    needsOwnerPassword: '소유자 암호가 필요합니다.',
  },
  fr: {
    cancel: 'Annuler',
    withoutPassword: 'Le nouveau fichier n’aura pas de mot de passe',
    withoutPasswordDetail:
      'Ce PDF est protégé, mais le nouveau fichier ne l’est pas. Toute personne qui l’obtient peut l’ouvrir, le copier et le modifier.',
    copyForbidden: 'Le propriétaire de ce PDF n’autorise pas la copie',
    needsOwnerPassword: 'Le mot de passe du propriétaire est nécessaire.',
  },
  de: {
    cancel: 'Abbrechen',
    withoutPassword: 'Die neue Datei hat kein Kennwort',
    withoutPasswordDetail:
      'Diese PDF-Datei ist geschützt, die neue Datei nicht. Wer sie erhält, kann sie öffnen, kopieren und ändern.',
    copyForbidden: 'Der Eigentümer dieser PDF-Datei erlaubt kein Kopieren',
    needsOwnerPassword: 'Dafür ist das Eigentümerkennwort erforderlich.',
  },
  es: {
    cancel: 'Cancelar',
    withoutPassword: 'El archivo nuevo no tendrá contraseña',
    withoutPasswordDetail:
      'Este PDF está protegido, pero el archivo nuevo no. Cualquiera que lo reciba puede abrirlo, copiarlo y modificarlo.',
    copyForbidden: 'El propietario de este PDF no permite copiar',
    needsOwnerPassword: 'Se necesita la contraseña de propietario.',
  },
  th: {
    cancel: 'ยกเลิก',
    withoutPassword: 'ไฟล์ใหม่จะไม่มีรหัสผ่าน',
    withoutPasswordDetail:
      'PDF นี้มีการป้องกัน แต่ไฟล์ใหม่ไม่มี ทุกคนที่ได้รับไฟล์นั้นสามารถเปิด คัดลอก และแก้ไขได้',
    copyForbidden: 'เจ้าของ PDF นี้ไม่อนุญาตให้คัดลอก',
    needsOwnerPassword: 'ต้องใช้รหัสผ่านเจ้าของ',
  },
  id: {
    cancel: 'Batal',
    withoutPassword: 'File baru tidak akan memiliki kata sandi',
    withoutPasswordDetail:
      'PDF ini dilindungi, tetapi file baru tidak. Siapa pun yang mendapatkan file itu dapat membuka, menyalin, dan mengubahnya.',
    copyForbidden: 'Pemilik PDF ini tidak mengizinkan penyalinan',
    needsOwnerPassword: 'Kata sandi pemilik diperlukan.',
  },
  ru: {
    cancel: 'Отмена',
    withoutPassword: 'У нового файла не будет пароля',
    withoutPasswordDetail:
      'Этот PDF защищён, а новый файл — нет. Любой, кто его получит, сможет открыть, скопировать и изменить его.',
    copyForbidden: 'Владелец этого PDF не разрешает копирование',
    needsOwnerPassword: 'Для этого нужен пароль владельца.',
  },
  ar: {
    cancel: 'إلغاء',
    withoutPassword: 'لن يكون للملف الجديد كلمة مرور',
    withoutPasswordDetail:
      'ملف PDF هذا محمي، لكن الملف الجديد غير محمي. يمكن لأي شخص يحصل عليه فتحه ونسخه وتغييره.',
    copyForbidden: 'مالك ملف PDF هذا لا يسمح بالنسخ',
    needsOwnerPassword: 'يتطلب ذلك كلمة مرور المالك.',
  },
  pt: {
    cancel: 'Cancelar',
    withoutPassword: 'O novo arquivo não terá senha',
    withoutPasswordDetail:
      'Este PDF está protegido, mas o novo arquivo não. Qualquer pessoa que o receber poderá abri-lo, copiá-lo e alterá-lo.',
    copyForbidden: 'O proprietário deste PDF não permite cópia',
    needsOwnerPassword: 'É necessária a senha do proprietário.',
  },
  it: {
    cancel: 'Annulla',
    withoutPassword: 'Il nuovo file non avrà una password',
    withoutPasswordDetail:
      'Questo PDF è protetto, ma il nuovo file non lo è. Chiunque lo riceva può aprirlo, copiarlo e modificarlo.',
    copyForbidden: 'Il proprietario di questo PDF non consente la copia',
    needsOwnerPassword: 'È necessaria la password del proprietario.',
  },
  pl: {
    cancel: 'Anuluj',
    withoutPassword: 'Nowy plik nie będzie miał hasła',
    withoutPasswordDetail:
      'Ten plik PDF jest chroniony, ale nowy plik nie. Każdy, kto go otrzyma, może go otworzyć, skopiować i zmienić.',
    copyForbidden: 'Właściciel tego pliku PDF nie zezwala na kopiowanie',
    needsOwnerPassword: 'Wymagane jest hasło właściciela.',
  },
  cs: {
    cancel: 'Zrušit',
    withoutPassword: 'Nový soubor nebude mít heslo',
    withoutPasswordDetail:
      'Tento PDF je chráněný, ale nový soubor není. Kdokoli jej získá, může ho otevřít, kopírovat a změnit.',
    copyForbidden: 'Vlastník tohoto PDF nepovoluje kopírování',
    needsOwnerPassword: 'Je k tomu potřeba heslo vlastníka.',
  },
  nl: {
    cancel: 'Annuleren',
    withoutPassword: 'Het nieuwe bestand heeft geen wachtwoord',
    withoutPasswordDetail:
      'Deze pdf is beveiligd, maar het nieuwe bestand niet. Iedereen die het krijgt, kan het openen, kopiëren en wijzigen.',
    copyForbidden: 'De eigenaar van deze pdf staat kopiëren niet toe',
    needsOwnerPassword: 'Hiervoor is het wachtwoord van de eigenaar nodig.',
  },
  ms: {
    cancel: 'Batal',
    withoutPassword: 'Fail baharu tidak akan mempunyai kata laluan',
    withoutPasswordDetail:
      'PDF ini dilindungi, tetapi fail baharu tidak. Sesiapa yang mendapat fail itu boleh membuka, menyalin dan mengubahnya.',
    copyForbidden: 'Pemilik PDF ini tidak membenarkan penyalinan',
    needsOwnerPassword: 'Kata laluan pemilik diperlukan.',
  },
  he: {
    cancel: 'ביטול',
    withoutPassword: 'לקובץ החדש לא תהיה סיסמה',
    withoutPasswordDetail:
      'קובץ ה-PDF הזה מוגן, אבל הקובץ החדש אינו מוגן. כל מי שיקבל אותו יוכל לפתוח, להעתיק ולשנות אותו.',
    copyForbidden: 'הבעלים של קובץ ה-PDF הזה אינו מאפשר העתקה',
    needsOwnerPassword: 'לשם כך נדרשת סיסמת הבעלים.',
  },
  hi: {
    cancel: 'रद्द करें',
    withoutPassword: 'नई फ़ाइल में पासवर्ड नहीं होगा',
    withoutPasswordDetail:
      'यह PDF सुरक्षित है, लेकिन नई फ़ाइल सुरक्षित नहीं है। जिसे भी वह फ़ाइल मिले, वह उसे खोल, कॉपी और बदल सकता है।',
    copyForbidden: 'इस PDF का स्वामी कॉपी करने की अनुमति नहीं देता',
    needsOwnerPassword: 'इसके लिए स्वामी का पासवर्ड चाहिए।',
  },
  'zh-TW': {
    cancel: '取消',
    withoutPassword: '新檔案不會有密碼',
    withoutPasswordDetail:
      '此 PDF 受密碼保護，但新檔案不受保護。任何取得該檔案的人都可以開啟、複製和修改它。',
    copyForbidden: '此 PDF 的擁有者不允許複製內容',
    needsOwnerPassword: '需要擁有者密碼。',
  },
}
