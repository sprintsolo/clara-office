import type { Lang } from '@genoffice/i18n'

interface RecognitionLabels {
  question: string
  download: string
  limits: string
  recognize: string
  cancel: string
  keepPictures: string
  notStarted: string
  tryAgain: string
}

export const RECOGNITION_LABELS: Record<Lang, RecognitionLabels> = {
  zh: {
    question: '识别扫描页中的文字？',
    download:
      '首次使用需要下载约 {size} MB。识别在此浏览器中进行，页面不会发送到其他地方。每页需要数秒。',
    limits:
      '仅识别韩文、英文和数字。汉字、日文以及 ㎡、㈜、₩ 等符号会被遗漏或误读，且不会提示。结果可能有误，请核对重要内容。',
    recognize: '下载并识别',
    cancel: '取消',
    keepPictures: '保留为图片',
    notStarted: '无法启动文字识别',
    tryAgain: '请检查网络连接后重试。',
  },
  en: {
    question: 'Recognize the text of scanned pages?',
    download:
      'The first time, about {size} MB are downloaded. The work is done in this browser, and no page is sent anywhere. It takes some seconds for each page.',
    limits:
      'Only Korean, English and digits are read. Hanja, Japanese and signs such as ㎡, ㈜ and ₩ are left out or misread without a warning. Results can be wrong, so check what matters.',
    recognize: 'Download and recognize',
    cancel: 'Cancel',
    keepPictures: 'Keep as pictures',
    notStarted: 'Text recognition could not be started',
    tryAgain: 'Check the connection and try again.',
  },
  vi: {
    question: 'Nhận dạng chữ trên các trang quét?',
    download:
      'Lần đầu cần tải xuống khoảng {size} MB. Việc nhận dạng diễn ra trong trình duyệt này và không trang nào được gửi đi. Mỗi trang mất vài giây.',
    limits:
      'Chỉ đọc được tiếng Hàn, tiếng Anh và chữ số. Chữ Hán, tiếng Nhật và các ký hiệu như ㎡, ㈜, ₩ bị bỏ sót hoặc đọc sai mà không có cảnh báo. Kết quả có thể sai, hãy kiểm tra những phần quan trọng.',
    recognize: 'Tải xuống và nhận dạng',
    cancel: 'Hủy',
    keepPictures: 'Giữ dạng hình ảnh',
    notStarted: 'Không thể khởi động nhận dạng chữ',
    tryAgain: 'Hãy kiểm tra kết nối rồi thử lại.',
  },
  tr: {
    question: 'Taranmış sayfalardaki metin tanınsın mı?',
    download:
      'İlk kullanımda yaklaşık {size} MB indirilir. İşlem bu tarayıcıda yapılır, hiçbir sayfa başka bir yere gönderilmez. Her sayfa birkaç saniye sürer.',
    limits:
      'Yalnızca Korece, İngilizce ve rakamlar okunur. Çince karakterler, Japonca ve ㎡, ㈜, ₩ gibi işaretler uyarı verilmeden atlanır veya yanlış okunur. Sonuçlar hatalı olabilir, önemli yerleri denetleyin.',
    recognize: 'İndir ve tanı',
    cancel: 'İptal',
    keepPictures: 'Resim olarak bırak',
    notStarted: 'Metin tanıma başlatılamadı',
    tryAgain: 'Bağlantıyı denetleyip yeniden deneyin.',
  },
  hu: {
    question: 'Felismeri a beolvasott oldalak szövegét?',
    download:
      'Első alkalommal körülbelül {size} MB letöltése szükséges. A felismerés ebben a böngészőben történik, egyetlen oldal sem kerül máshová. Oldalanként néhány másodpercig tart.',
    limits:
      'Csak a koreai, az angol és a számjegyek olvashatók. A kínai írásjegyek, a japán szöveg és az olyan jelek, mint a ㎡, ㈜ és ₩, figyelmeztetés nélkül kimaradnak vagy hibásan jelennek meg. Az eredmény téves lehet, ezért ellenőrizze a fontos részeket.',
    recognize: 'Letöltés és felismerés',
    cancel: 'Mégse',
    keepPictures: 'Maradjon kép',
    notStarted: 'A szövegfelismerés nem indítható el',
    tryAgain: 'Ellenőrizze a kapcsolatot, és próbálja újra.',
  },
  ja: {
    question: 'スキャンページの文字を認識しますか？',
    download:
      '初回は約 {size} MB をダウンロードします。認識はこのブラウザー内で行われ、ページが外部に送信されることはありません。1 ページに数秒かかります。',
    limits:
      '読み取れるのは韓国語、英語、数字だけです。漢字、日本語、㎡・㈜・₩ などの記号は、警告なしに抜けたり誤って読まれたりします。結果は誤っている場合があるため、重要な箇所は確認してください。',
    recognize: 'ダウンロードして認識',
    cancel: 'キャンセル',
    keepPictures: '画像のままにする',
    notStarted: '文字認識を開始できませんでした',
    tryAgain: '接続を確認して、もう一度お試しください。',
  },
  ko: {
    question: '스캔한 쪽의 글자를 인식할까요?',
    download:
      '처음 한 번 약 {size}MB를 내려받습니다. 인식은 이 브라우저 안에서 하고, 쪽을 다른 곳으로 보내지 않습니다. 한 쪽에 몇 초씩 걸립니다.',
    limits:
      '한글, 영어, 숫자만 읽습니다. 한자와 일본어, ㎡ ㈜ ₩ 같은 기호는 알림 없이 빠지거나 다르게 읽힙니다. 결과가 틀릴 수 있으니 중요한 내용은 확인하세요.',
    recognize: '내려받아 인식',
    cancel: '취소',
    keepPictures: '그림으로 두기',
    notStarted: '글자 인식을 시작하지 못했습니다',
    tryAgain: '연결을 확인하고 다시 시도하세요.',
  },
  fr: {
    question: 'Reconnaître le texte des pages numérisées ?',
    download:
      'La première fois, environ {size} Mo sont téléchargés. La reconnaissance se fait dans ce navigateur et aucune page n’est envoyée ailleurs. Comptez quelques secondes par page.',
    limits:
      'Seuls le coréen, l’anglais et les chiffres sont lus. Les caractères chinois, le japonais et des signes comme ㎡, ㈜ et ₩ sont omis ou mal lus sans avertissement. Le résultat peut être erroné : vérifiez ce qui compte.',
    recognize: 'Télécharger et reconnaître',
    cancel: 'Annuler',
    keepPictures: 'Garder en images',
    notStarted: 'La reconnaissance de texte n’a pas pu démarrer',
    tryAgain: 'Vérifiez la connexion et réessayez.',
  },
  de: {
    question: 'Text der gescannten Seiten erkennen?',
    download:
      'Beim ersten Mal werden etwa {size} MB heruntergeladen. Die Erkennung läuft in diesem Browser, keine Seite wird verschickt. Sie dauert einige Sekunden pro Seite.',
    limits:
      'Gelesen werden nur Koreanisch, Englisch und Ziffern. Chinesische Schriftzeichen, Japanisch und Zeichen wie ㎡, ㈜ und ₩ werden ohne Warnung ausgelassen oder falsch gelesen. Das Ergebnis kann Fehler enthalten, prüfen Sie Wichtiges.',
    recognize: 'Herunterladen und erkennen',
    cancel: 'Abbrechen',
    keepPictures: 'Als Bilder belassen',
    notStarted: 'Die Texterkennung konnte nicht gestartet werden',
    tryAgain: 'Prüfen Sie die Verbindung und versuchen Sie es erneut.',
  },
  es: {
    question: '¿Reconocer el texto de las páginas escaneadas?',
    download:
      'La primera vez se descargan unos {size} MB. El reconocimiento se hace en este navegador y ninguna página se envía a otro lugar. Tarda unos segundos por página.',
    limits:
      'Solo se leen coreano, inglés y cifras. Los caracteres chinos, el japonés y signos como ㎡, ㈜ y ₩ se omiten o se leen mal sin aviso. El resultado puede contener errores: compruebe lo importante.',
    recognize: 'Descargar y reconocer',
    cancel: 'Cancelar',
    keepPictures: 'Dejar como imágenes',
    notStarted: 'No se pudo iniciar el reconocimiento de texto',
    tryAgain: 'Compruebe la conexión e inténtelo de nuevo.',
  },
  th: {
    question: 'จดจำข้อความในหน้าสแกนหรือไม่',
    download:
      'ครั้งแรกจะดาวน์โหลดประมาณ {size} MB การจดจำทำในเบราว์เซอร์นี้ และไม่มีการส่งหน้าใดออกไป ใช้เวลาหน้าละไม่กี่วินาที',
    limits:
      'อ่านได้เฉพาะภาษาเกาหลี ภาษาอังกฤษ และตัวเลข อักษรจีน ภาษาญี่ปุ่น และสัญลักษณ์อย่าง ㎡ ㈜ ₩ จะถูกข้ามหรืออ่านผิดโดยไม่มีคำเตือน ผลลัพธ์อาจผิดพลาด โปรดตรวจส่วนที่สำคัญ',
    recognize: 'ดาวน์โหลดและจดจำ',
    cancel: 'ยกเลิก',
    keepPictures: 'คงไว้เป็นรูปภาพ',
    notStarted: 'เริ่มการจดจำข้อความไม่ได้',
    tryAgain: 'โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง',
  },
  id: {
    question: 'Kenali teks pada halaman pindaian?',
    download:
      'Saat pertama kali, sekitar {size} MB diunduh. Pengenalan dilakukan di browser ini dan tidak ada halaman yang dikirim ke mana pun. Setiap halaman memerlukan beberapa detik.',
    limits:
      'Hanya bahasa Korea, bahasa Inggris, dan angka yang dibaca. Aksara Han, bahasa Jepang, dan tanda seperti ㎡, ㈜, dan ₩ terlewat atau salah dibaca tanpa peringatan. Hasilnya bisa keliru, jadi periksa bagian yang penting.',
    recognize: 'Unduh dan kenali',
    cancel: 'Batal',
    keepPictures: 'Biarkan sebagai gambar',
    notStarted: 'Pengenalan teks tidak dapat dimulai',
    tryAgain: 'Periksa koneksi lalu coba lagi.',
  },
  ru: {
    question: 'Распознать текст отсканированных страниц?',
    download:
      'При первом запуске загружается около {size} МБ. Распознавание выполняется в этом браузере, страницы никуда не отправляются. На каждую страницу уходит несколько секунд.',
    limits:
      'Распознаются только корейский, английский и цифры. Китайские иероглифы, японский текст и знаки вроде ㎡, ㈜ и ₩ пропускаются или читаются неверно без предупреждения. В результате возможны ошибки, проверьте важное.',
    recognize: 'Загрузить и распознать',
    cancel: 'Отмена',
    keepPictures: 'Оставить изображениями',
    notStarted: 'Не удалось запустить распознавание текста',
    tryAgain: 'Проверьте подключение и повторите попытку.',
  },
  ar: {
    question: 'هل تريد التعرّف على نص الصفحات الممسوحة ضوئيًا؟',
    download:
      'في المرة الأولى يتم تنزيل نحو {size} ميغابايت. يتم التعرّف داخل هذا المتصفح ولا تُرسل أي صفحة إلى أي مكان. تستغرق كل صفحة بضع ثوانٍ.',
    limits:
      'تُقرأ الكورية والإنجليزية والأرقام فقط. أما الأحرف الصينية واليابانية ورموز مثل ㎡ و㈜ و₩ فتُحذف أو تُقرأ خطأً دون تنبيه. قد تكون النتائج خاطئة، فتحقق مما يهمك.',
    recognize: 'تنزيل وتعرّف',
    cancel: 'إلغاء',
    keepPictures: 'الإبقاء كصور',
    notStarted: 'تعذّر بدء التعرّف على النص',
    tryAgain: 'تحقق من الاتصال وحاول مرة أخرى.',
  },
  pt: {
    question: 'Reconhecer o texto das páginas digitalizadas?',
    download:
      'Na primeira vez, são transferidos cerca de {size} MB. O reconhecimento é feito neste navegador e nenhuma página é enviada para outro lugar. Leva alguns segundos por página.',
    limits:
      'Só são lidos coreano, inglês e algarismos. Caracteres chineses, japonês e sinais como ㎡, ㈜ e ₩ são omitidos ou mal lidos sem aviso. O resultado pode ter erros; verifique o que for importante.',
    recognize: 'Transferir e reconhecer',
    cancel: 'Cancelar',
    keepPictures: 'Manter como imagens',
    notStarted: 'Não foi possível iniciar o reconhecimento de texto',
    tryAgain: 'Verifique a conexão e tente novamente.',
  },
  it: {
    question: 'Riconoscere il testo delle pagine scansionate?',
    download:
      'La prima volta vengono scaricati circa {size} MB. Il riconoscimento avviene in questo browser e nessuna pagina viene inviata altrove. Servono alcuni secondi per pagina.',
    limits:
      'Vengono letti solo coreano, inglese e cifre. I caratteri cinesi, il giapponese e segni come ㎡, ㈜ e ₩ vengono omessi o letti male senza avviso. Il risultato può contenere errori: controlla ciò che conta.',
    recognize: 'Scarica e riconosci',
    cancel: 'Annulla',
    keepPictures: 'Lascia come immagini',
    notStarted: 'Impossibile avviare il riconoscimento del testo',
    tryAgain: 'Controlla la connessione e riprova.',
  },
  pl: {
    question: 'Rozpoznać tekst zeskanowanych stron?',
    download:
      'Za pierwszym razem pobierane jest około {size} MB. Rozpoznawanie odbywa się w tej przeglądarce i żadna strona nie jest nigdzie wysyłana. Każda strona zajmuje kilka sekund.',
    limits:
      'Odczytywane są tylko język koreański, angielski i cyfry. Znaki chińskie, japoński i symbole takie jak ㎡, ㈜ i ₩ są pomijane lub błędnie odczytywane bez ostrzeżenia. Wynik może zawierać błędy, więc sprawdź to, co ważne.',
    recognize: 'Pobierz i rozpoznaj',
    cancel: 'Anuluj',
    keepPictures: 'Zostaw jako obrazy',
    notStarted: 'Nie udało się uruchomić rozpoznawania tekstu',
    tryAgain: 'Sprawdź połączenie i spróbuj ponownie.',
  },
  cs: {
    question: 'Rozpoznat text naskenovaných stránek?',
    download:
      'Poprvé se stáhne asi {size} MB. Rozpoznávání probíhá v tomto prohlížeči a žádná stránka se nikam neodesílá. Každá stránka trvá několik sekund.',
    limits:
      'Čte se pouze korejština, angličtina a číslice. Čínské znaky, japonština a značky jako ㎡, ㈜ a ₩ se bez upozornění vynechají nebo přečtou chybně. Výsledek může obsahovat chyby, důležité údaje zkontrolujte.',
    recognize: 'Stáhnout a rozpoznat',
    cancel: 'Zrušit',
    keepPictures: 'Ponechat jako obrázky',
    notStarted: 'Rozpoznávání textu se nepodařilo spustit',
    tryAgain: 'Zkontrolujte připojení a zkuste to znovu.',
  },
  nl: {
    question: 'Tekst van gescande pagina’s herkennen?',
    download:
      'De eerste keer wordt ongeveer {size} MB gedownload. De herkenning gebeurt in deze browser en er wordt geen pagina verstuurd. Elke pagina duurt enkele seconden.',
    limits:
      'Alleen Koreaans, Engels en cijfers worden gelezen. Chinese tekens, Japans en tekens als ㎡, ㈜ en ₩ worden zonder waarschuwing weggelaten of verkeerd gelezen. Het resultaat kan fouten bevatten, controleer wat belangrijk is.',
    recognize: 'Downloaden en herkennen',
    cancel: 'Annuleren',
    keepPictures: 'Als afbeeldingen houden',
    notStarted: 'De tekstherkenning kan niet worden gestart',
    tryAgain: 'Controleer de verbinding en probeer het opnieuw.',
  },
  ms: {
    question: 'Cam teks pada halaman imbasan?',
    download:
      'Kali pertama, kira-kira {size} MB dimuat turun. Pengecaman dibuat dalam pelayar ini dan tiada halaman dihantar ke mana-mana. Setiap halaman mengambil beberapa saat.',
    limits:
      'Hanya bahasa Korea, bahasa Inggeris dan angka dibaca. Aksara Cina, bahasa Jepun dan tanda seperti ㎡, ㈜ dan ₩ tertinggal atau tersalah baca tanpa amaran. Hasilnya mungkin salah, jadi semak perkara yang penting.',
    recognize: 'Muat turun dan cam',
    cancel: 'Batal',
    keepPictures: 'Kekalkan sebagai gambar',
    notStarted: 'Pengecaman teks tidak dapat dimulakan',
    tryAgain: 'Semak sambungan dan cuba lagi.',
  },
  he: {
    question: 'לזהות את הטקסט בעמודים הסרוקים?',
    download:
      'בפעם הראשונה יורדים כ-{size} MB. הזיהוי מתבצע בדפדפן הזה ואף עמוד אינו נשלח לשום מקום. כל עמוד נמשך כמה שניות.',
    limits:
      'נקראים רק קוריאנית, אנגלית וספרות. סימניות סיניות, יפנית וסימנים כמו ㎡, ㈜ ו-₩ מושמטים או נקראים באופן שגוי ללא אזהרה. ייתכנו טעויות בתוצאה, לכן יש לבדוק את מה שחשוב.',
    recognize: 'הורדה וזיהוי',
    cancel: 'ביטול',
    keepPictures: 'השארה כתמונות',
    notStarted: 'לא ניתן להפעיל את זיהוי הטקסט',
    tryAgain: 'יש לבדוק את החיבור ולנסות שוב.',
  },
  hi: {
    question: 'स्कैन किए गए पृष्ठों का टेक्स्ट पहचानें?',
    download:
      'पहली बार लगभग {size} MB डाउनलोड होता है। पहचान इसी ब्राउज़र में होती है और कोई पृष्ठ कहीं नहीं भेजा जाता। हर पृष्ठ में कुछ सेकंड लगते हैं।',
    limits:
      'केवल कोरियाई, अंग्रेज़ी और अंक पढ़े जाते हैं। चीनी अक्षर, जापानी और ㎡, ㈜, ₩ जैसे चिह्न बिना चेतावनी के छूट जाते हैं या गलत पढ़े जाते हैं। परिणाम गलत हो सकते हैं, इसलिए ज़रूरी बातें जाँच लें।',
    recognize: 'डाउनलोड करें और पहचानें',
    cancel: 'रद्द करें',
    keepPictures: 'चित्र ही रहने दें',
    notStarted: 'टेक्स्ट पहचान शुरू नहीं हो सकी',
    tryAgain: 'कनेक्शन जाँचें और फिर से कोशिश करें।',
  },
  'zh-TW': {
    question: '辨識掃描頁中的文字？',
    download:
      '首次使用需要下載約 {size} MB。辨識在此瀏覽器中進行，頁面不會傳送到其他地方。每頁需要數秒。',
    limits:
      '僅辨識韓文、英文和數字。漢字、日文以及 ㎡、㈜、₩ 等符號會被遺漏或誤讀，且不會提示。結果可能有誤，請核對重要內容。',
    recognize: '下載並辨識',
    cancel: '取消',
    keepPictures: '保留為圖片',
    notStarted: '無法啟動文字辨識',
    tryAgain: '請檢查網路連線後再試一次。',
  },
}
