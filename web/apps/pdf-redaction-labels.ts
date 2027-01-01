import type { Lang } from '@genoffice/i18n'

interface RedactionLabels {
  stillSeen: string
  stillUnseen: string
  unreadable: string
  looksOtherwise: string
  filesRemoved: string
  notRedacted: string
  where: string
  places: Record<'page' | 'field' | 'property' | 'bookmark' | 'attachment', string>
}

export const REDACTION_LABELS: Record<Lang, RedactionLabels> = {
  zh: {
    stillSeen: '涂黑的文本仍显示在其他位置。页码：{pages}。',
    stillUnseen: '涂黑的文本仍以不可见文本的形式留在文件中。页码：{pages}。',
    unreadable: '部分文字无法读取，其中可能包含涂黑的文本。页码：{pages}。',
    looksOtherwise: '标记区域之外也有内容看起来不同。请与原文件对照。页码：{pages}。',
    filesRemoved: '因包含涂黑的文本而移除的附件数：{count}。',
    notRedacted: '无法彻底移除标记的内容，因此未涂黑任何内容。',
    where: '请检查：{places}。',
    places: {
      page: '第 {name} 页',
      field: '表单域“{name}”',
      property: '文档属性“{name}”',
      bookmark: '书签 {name}',
      attachment: '附件“{name}”',
    },
  },
  en: {
    stillSeen: 'The redacted text is still visible in other places. Pages: {pages}.',
    stillUnseen:
      'The redacted text is still in the file as text that cannot be seen. Pages: {pages}.',
    unreadable: 'Some letters cannot be read and may be the redacted text. Pages: {pages}.',
    looksOtherwise:
      'Something outside the marked areas looks different. Compare it with the original. Pages: {pages}.',
    filesRemoved: 'Attached files removed because they contained the redacted text: {count}.',
    notRedacted: 'The marked content cannot be removed completely, so nothing was redacted.',
    where: 'Check: {places}.',
    places: {
      page: 'page {name}',
      field: 'form field “{name}”',
      property: 'document property “{name}”',
      bookmark: 'bookmark {name}',
      attachment: 'attached file “{name}”',
    },
  },
  vi: {
    stillSeen: 'Nội dung đã che vẫn hiển thị ở những chỗ khác. Trang: {pages}.',
    stillUnseen:
      'Nội dung đã che vẫn còn trong tệp dưới dạng văn bản không nhìn thấy được. Trang: {pages}.',
    unreadable: 'Một số chữ không đọc được và có thể là nội dung đã che. Trang: {pages}.',
    looksOtherwise:
      'Có nội dung bên ngoài các vùng đánh dấu trông khác đi. Hãy so sánh với bản gốc. Trang: {pages}.',
    filesRemoved: 'Số tệp đính kèm đã xóa vì chứa nội dung đã che: {count}.',
    notRedacted: 'Không thể xóa hoàn toàn nội dung được đánh dấu nên chưa che nội dung nào.',
    where: 'Hãy kiểm tra: {places}.',
    places: {
      page: 'trang {name}',
      field: 'trường biểu mẫu “{name}”',
      property: 'thuộc tính tài liệu “{name}”',
      bookmark: 'dấu trang {name}',
      attachment: 'tệp đính kèm “{name}”',
    },
  },
  ja: {
    stillSeen: '墨消しした文字列がほかの場所にまだ表示されています。ページ: {pages}。',
    stillUnseen:
      '墨消しした文字列が、見えないテキストとしてファイルに残っています。ページ: {pages}。',
    unreadable:
      '読み取れない文字があり、墨消しした文字列が含まれている可能性があります。ページ: {pages}。',
    looksOtherwise:
      'マークした領域の外にも見た目が変わった箇所があります。元のファイルと比べてください。ページ: {pages}。',
    filesRemoved: '墨消しした文字列を含んでいたため削除した添付ファイルの数: {count}。',
    notRedacted: 'マークした内容を完全には削除できないため、墨消しは行われませんでした。',
    where: '確認する場所: {places}。',
    places: {
      page: '{name} ページ',
      field: 'フォームフィールド「{name}」',
      property: '文書のプロパティ「{name}」',
      bookmark: 'しおり {name}',
      attachment: '添付ファイル「{name}」',
    },
  },
  ko: {
    stillSeen: '마스킹한 글이 다른 곳에 아직 보입니다. 페이지: {pages}.',
    stillUnseen: '마스킹한 글이 보이지 않는 텍스트로 파일에 남아 있습니다. 페이지: {pages}.',
    unreadable: '읽을 수 없는 글자가 있어 마스킹한 글이 들어 있을 수 있습니다. 페이지: {pages}.',
    looksOtherwise:
      '표시한 영역 밖에도 모양이 달라진 곳이 있습니다. 원본과 비교해 보세요. 페이지: {pages}.',
    filesRemoved: '마스킹한 글이 들어 있어 제거한 첨부 파일 수: {count}.',
    notRedacted: '표시한 내용을 완전히 제거할 수 없어 아무것도 마스킹하지 않았습니다.',
    where: '확인할 곳: {places}.',
    places: {
      page: '{name}페이지',
      field: '양식 필드 “{name}”',
      property: '문서 속성 “{name}”',
      bookmark: '책갈피 {name}',
      attachment: '첨부 파일 “{name}”',
    },
  },
  fr: {
    stillSeen: 'Le texte caviardé est encore visible à d’autres endroits. Pages : {pages}.',
    stillUnseen:
      'Le texte caviardé reste dans le fichier sous forme de texte invisible. Pages : {pages}.',
    unreadable:
      'Certaines lettres sont illisibles et peuvent correspondre au texte caviardé. Pages : {pages}.',
    looksOtherwise:
      'Un élément en dehors des zones marquées a changé d’aspect. Comparez avec l’original. Pages : {pages}.',
    filesRemoved: 'Pièces jointes supprimées car elles contenaient le texte caviardé : {count}.',
    notRedacted:
      'Le contenu marqué ne peut pas être entièrement supprimé ; rien n’a donc été caviardé.',
    where: 'À vérifier : {places}.',
    places: {
      page: 'page {name}',
      field: 'champ de formulaire « {name} »',
      property: 'propriété du document « {name} »',
      bookmark: 'signet {name}',
      attachment: 'pièce jointe « {name} »',
    },
  },
  de: {
    stillSeen: 'Der geschwärzte Text ist an anderen Stellen noch sichtbar. Seiten: {pages}.',
    stillUnseen:
      'Der geschwärzte Text steht noch als unsichtbarer Text in der Datei. Seiten: {pages}.',
    unreadable:
      'Einige Buchstaben sind nicht lesbar und können der geschwärzte Text sein. Seiten: {pages}.',
    looksOtherwise:
      'Außerhalb der markierten Bereiche sieht etwas anders aus. Bitte mit dem Original vergleichen. Seiten: {pages}.',
    filesRemoved: 'Entfernte Anlagen, die den geschwärzten Text enthielten: {count}.',
    notRedacted:
      'Der markierte Inhalt lässt sich nicht vollständig entfernen. Es wurde nichts geschwärzt.',
    where: 'Bitte prüfen: {places}.',
    places: {
      page: 'Seite {name}',
      field: 'Formularfeld „{name}“',
      property: 'Dokumenteigenschaft „{name}“',
      bookmark: 'Lesezeichen {name}',
      attachment: 'Anlage „{name}“',
    },
  },
  es: {
    stillSeen: 'El texto censurado aún se ve en otros lugares. Páginas: {pages}.',
    stillUnseen: 'El texto censurado sigue en el archivo como texto invisible. Páginas: {pages}.',
    unreadable:
      'Algunas letras no se pueden leer y podrían ser el texto censurado. Páginas: {pages}.',
    looksOtherwise:
      'Algo fuera de las áreas marcadas se ve distinto. Compáralo con el original. Páginas: {pages}.',
    filesRemoved: 'Adjuntos eliminados porque contenían el texto censurado: {count}.',
    notRedacted:
      'El contenido marcado no se puede eliminar por completo, así que no se ha censurado nada.',
    where: 'Revisa: {places}.',
    places: {
      page: 'página {name}',
      field: 'campo de formulario «{name}»',
      property: 'propiedad del documento «{name}»',
      bookmark: 'marcador {name}',
      attachment: 'adjunto «{name}»',
    },
  },
  th: {
    stillSeen: 'ข้อความที่ปิดทับยังมองเห็นได้ในที่อื่น หน้า: {pages}',
    stillUnseen: 'ข้อความที่ปิดทับยังอยู่ในไฟล์เป็นข้อความที่มองไม่เห็น หน้า: {pages}',
    unreadable: 'มีตัวอักษรที่อ่านไม่ได้ซึ่งอาจเป็นข้อความที่ปิดทับ หน้า: {pages}',
    looksOtherwise:
      'มีบางอย่างนอกพื้นที่ที่ทำเครื่องหมายดูเปลี่ยนไป โปรดเทียบกับต้นฉบับ หน้า: {pages}',
    filesRemoved: 'จำนวนไฟล์แนบที่ลบออกเพราะมีข้อความที่ปิดทับ: {count}',
    notRedacted: 'ไม่สามารถลบเนื้อหาที่ทำเครื่องหมายไว้ได้ทั้งหมด จึงยังไม่ได้ปิดทับสิ่งใด',
    where: 'โปรดตรวจสอบ: {places}',
    places: {
      page: 'หน้า {name}',
      field: 'ช่องฟอร์ม “{name}”',
      property: 'คุณสมบัติเอกสาร “{name}”',
      bookmark: 'ที่คั่น {name}',
      attachment: 'ไฟล์แนบ “{name}”',
    },
  },
  id: {
    stillSeen: 'Teks yang diredaksi masih terlihat di tempat lain. Halaman: {pages}.',
    stillUnseen:
      'Teks yang diredaksi masih ada di file sebagai teks yang tidak terlihat. Halaman: {pages}.',
    unreadable:
      'Beberapa huruf tidak dapat dibaca dan mungkin merupakan teks yang diredaksi. Halaman: {pages}.',
    looksOtherwise:
      'Ada yang tampak berbeda di luar area yang ditandai. Bandingkan dengan aslinya. Halaman: {pages}.',
    filesRemoved: 'Lampiran yang dihapus karena memuat teks yang diredaksi: {count}.',
    notRedacted:
      'Konten yang ditandai tidak dapat dihapus sepenuhnya, jadi tidak ada yang diredaksi.',
    where: 'Periksa: {places}.',
    places: {
      page: 'halaman {name}',
      field: 'bidang formulir “{name}”',
      property: 'properti dokumen “{name}”',
      bookmark: 'penanda {name}',
      attachment: 'lampiran “{name}”',
    },
  },
  ru: {
    stillSeen: 'Затемнённый текст всё ещё виден в других местах. Страницы: {pages}.',
    stillUnseen: 'Затемнённый текст остался в файле как невидимый текст. Страницы: {pages}.',
    unreadable:
      'Некоторые буквы не удаётся прочитать, среди них может быть затемнённый текст. Страницы: {pages}.',
    looksOtherwise:
      'За пределами отмеченных областей что-то выглядит иначе. Сравните с оригиналом. Страницы: {pages}.',
    filesRemoved: 'Удалено вложений, содержавших затемнённый текст: {count}.',
    notRedacted: 'Отмеченное содержимое нельзя удалить полностью, поэтому ничего не затемнено.',
    where: 'Проверьте: {places}.',
    places: {
      page: 'страница {name}',
      field: 'поле формы «{name}»',
      property: 'свойство документа «{name}»',
      bookmark: 'закладка {name}',
      attachment: 'вложение «{name}»',
    },
  },
  ar: {
    stillSeen: 'لا يزال النص المنقّح ظاهرًا في أماكن أخرى. الصفحات: {pages}.',
    stillUnseen: 'لا يزال النص المنقّح في الملف كنص غير مرئي. الصفحات: {pages}.',
    unreadable: 'تتعذر قراءة بعض الحروف وقد تكون من النص المنقّح. الصفحات: {pages}.',
    looksOtherwise: 'يبدو شيء خارج المناطق المحددة مختلفًا. قارنه بالملف الأصلي. الصفحات: {pages}.',
    filesRemoved: 'عدد المرفقات المحذوفة لاحتوائها على النص المنقّح: {count}.',
    notRedacted: 'تتعذر إزالة المحتوى المحدد بالكامل، لذلك لم يُنقّح أي شيء.',
    where: 'تحقق من: {places}.',
    places: {
      page: 'الصفحة {name}',
      field: 'حقل النموذج «{name}»',
      property: 'خاصية المستند «{name}»',
      bookmark: 'الإشارة المرجعية {name}',
      attachment: 'المرفق «{name}»',
    },
  },
  pt: {
    stillSeen: 'O texto censurado ainda está visível em outros lugares. Páginas: {pages}.',
    stillUnseen: 'O texto censurado continua no arquivo como texto invisível. Páginas: {pages}.',
    unreadable:
      'Algumas letras não podem ser lidas e podem ser o texto censurado. Páginas: {pages}.',
    looksOtherwise:
      'Algo fora das áreas marcadas parece diferente. Compare com o original. Páginas: {pages}.',
    filesRemoved: 'Anexos removidos porque continham o texto censurado: {count}.',
    notRedacted:
      'O conteúdo marcado não pode ser removido por completo, por isso nada foi censurado.',
    where: 'Verifique: {places}.',
    places: {
      page: 'página {name}',
      field: 'campo de formulário “{name}”',
      property: 'propriedade do documento “{name}”',
      bookmark: 'marcador {name}',
      attachment: 'anexo “{name}”',
    },
  },
  it: {
    stillSeen: 'Il testo oscurato è ancora visibile in altri punti. Pagine: {pages}.',
    stillUnseen: 'Il testo oscurato è ancora nel file come testo invisibile. Pagine: {pages}.',
    unreadable:
      'Alcune lettere non sono leggibili e potrebbero essere il testo oscurato. Pagine: {pages}.',
    looksOtherwise:
      'Qualcosa fuori dalle aree contrassegnate appare diverso. Confronta con l’originale. Pagine: {pages}.',
    filesRemoved: 'Allegati rimossi perché contenevano il testo oscurato: {count}.',
    notRedacted:
      'Il contenuto contrassegnato non può essere rimosso del tutto, quindi non è stato oscurato nulla.',
    where: 'Controlla: {places}.',
    places: {
      page: 'pagina {name}',
      field: 'campo modulo “{name}”',
      property: 'proprietà del documento “{name}”',
      bookmark: 'segnalibro {name}',
      attachment: 'allegato “{name}”',
    },
  },
  pl: {
    stillSeen: 'Zaczerniony tekst jest nadal widoczny w innych miejscach. Strony: {pages}.',
    stillUnseen: 'Zaczerniony tekst pozostał w pliku jako niewidoczny tekst. Strony: {pages}.',
    unreadable:
      'Niektórych liter nie można odczytać i mogą być zaczernionym tekstem. Strony: {pages}.',
    looksOtherwise:
      'Coś poza oznaczonymi obszarami wygląda inaczej. Porównaj z oryginałem. Strony: {pages}.',
    filesRemoved: 'Liczba załączników usuniętych, ponieważ zawierały zaczerniony tekst: {count}.',
    notRedacted: 'Oznaczonej treści nie można całkowicie usunąć, więc niczego nie zaczerniono.',
    where: 'Sprawdź: {places}.',
    places: {
      page: 'strona {name}',
      field: 'pole formularza „{name}”',
      property: 'właściwość dokumentu „{name}”',
      bookmark: 'zakładka {name}',
      attachment: 'załącznik „{name}”',
    },
  },
  cs: {
    stillSeen: 'Začerněný text je stále vidět na jiných místech. Stránky: {pages}.',
    stillUnseen: 'Začerněný text zůstal v souboru jako neviditelný text. Stránky: {pages}.',
    unreadable: 'Některá písmena nelze přečíst a může jít o začerněný text. Stránky: {pages}.',
    looksOtherwise:
      'Něco mimo označené oblasti vypadá jinak. Porovnejte s originálem. Stránky: {pages}.',
    filesRemoved: 'Počet příloh odstraněných, protože obsahovaly začerněný text: {count}.',
    notRedacted: 'Označený obsah nelze úplně odstranit, proto nebylo nic začerněno.',
    where: 'Zkontrolujte: {places}.',
    places: {
      page: 'stránka {name}',
      field: 'pole formuláře „{name}“',
      property: 'vlastnost dokumentu „{name}“',
      bookmark: 'záložka {name}',
      attachment: 'příloha „{name}“',
    },
  },
  nl: {
    stillSeen: 'De zwart gemaakte tekst is op andere plaatsen nog zichtbaar. Pagina’s: {pages}.',
    stillUnseen:
      'De zwart gemaakte tekst staat nog als onzichtbare tekst in het bestand. Pagina’s: {pages}.',
    unreadable:
      'Sommige letters zijn niet te lezen en kunnen de zwart gemaakte tekst zijn. Pagina’s: {pages}.',
    looksOtherwise:
      'Buiten de gemarkeerde gebieden ziet iets er anders uit. Vergelijk met het origineel. Pagina’s: {pages}.',
    filesRemoved: 'Verwijderde bijlagen die de zwart gemaakte tekst bevatten: {count}.',
    notRedacted:
      'De gemarkeerde inhoud kan niet volledig worden verwijderd, dus er is niets zwart gemaakt.',
    where: 'Controleer: {places}.',
    places: {
      page: 'pagina {name}',
      field: 'formulierveld ‘{name}’',
      property: 'documenteigenschap ‘{name}’',
      bookmark: 'bladwijzer {name}',
      attachment: 'bijlage ‘{name}’',
    },
  },
  ms: {
    stillSeen: 'Teks yang diredaksi masih kelihatan di tempat lain. Halaman: {pages}.',
    stillUnseen:
      'Teks yang diredaksi masih ada dalam fail sebagai teks yang tidak kelihatan. Halaman: {pages}.',
    unreadable:
      'Sesetengah huruf tidak dapat dibaca dan mungkin teks yang diredaksi. Halaman: {pages}.',
    looksOtherwise:
      'Ada sesuatu di luar kawasan bertanda yang kelihatan berbeza. Bandingkan dengan fail asal. Halaman: {pages}.',
    filesRemoved: 'Lampiran yang dibuang kerana mengandungi teks yang diredaksi: {count}.',
    notRedacted:
      'Kandungan bertanda tidak dapat dibuang sepenuhnya, jadi tiada apa-apa yang diredaksi.',
    where: 'Semak: {places}.',
    places: {
      page: 'halaman {name}',
      field: 'medan borang “{name}”',
      property: 'sifat dokumen “{name}”',
      bookmark: 'penanda buku {name}',
      attachment: 'lampiran “{name}”',
    },
  },
  he: {
    stillSeen: 'הטקסט שהושחר עדיין גלוי במקומות אחרים. עמודים: {pages}.',
    stillUnseen: 'הטקסט שהושחר נותר בקובץ כטקסט בלתי נראה. עמודים: {pages}.',
    unreadable: 'יש אותיות שלא ניתן לקרוא, וייתכן שהן הטקסט שהושחר. עמודים: {pages}.',
    looksOtherwise: 'משהו מחוץ לאזורים המסומנים נראה שונה. יש להשוות למקור. עמודים: {pages}.',
    filesRemoved: 'מספר הקבצים המצורפים שהוסרו כי הכילו את הטקסט שהושחר: {count}.',
    notRedacted: 'לא ניתן להסיר את התוכן המסומן לגמרי, ולכן לא הושחר דבר.',
    where: 'יש לבדוק: {places}.',
    places: {
      page: 'עמוד {name}',
      field: 'שדה טופס "{name}"',
      property: 'מאפיין מסמך "{name}"',
      bookmark: 'סימנייה {name}',
      attachment: 'קובץ מצורף "{name}"',
    },
  },
  hi: {
    stillSeen: 'काला किया गया टेक्स्ट दूसरी जगहों पर अब भी दिख रहा है। पृष्ठ: {pages}।',
    stillUnseen:
      'काला किया गया टेक्स्ट फ़ाइल में अदृश्य टेक्स्ट के रूप में अब भी मौजूद है। पृष्ठ: {pages}।',
    unreadable:
      'कुछ अक्षर पढ़े नहीं जा सकते और वे काला किया गया टेक्स्ट हो सकते हैं। पृष्ठ: {pages}।',
    looksOtherwise:
      'चिह्नित क्षेत्रों के बाहर कुछ अलग दिख रहा है। मूल फ़ाइल से मिलान करें। पृष्ठ: {pages}।',
    filesRemoved: 'काला किया गया टेक्स्ट होने के कारण हटाए गए अनुलग्नक: {count}।',
    notRedacted: 'चिह्नित सामग्री पूरी तरह हटाई नहीं जा सकती, इसलिए कुछ भी काला नहीं किया गया।',
    where: 'यहाँ जाँचें: {places}।',
    places: {
      page: 'पृष्ठ {name}',
      field: 'फ़ॉर्म फ़ील्ड “{name}”',
      property: 'दस्तावेज़ गुण “{name}”',
      bookmark: 'बुकमार्क {name}',
      attachment: 'अनुलग्नक “{name}”',
    },
  },
  'zh-TW': {
    stillSeen: '塗黑的文字仍顯示在其他位置。頁碼：{pages}。',
    stillUnseen: '塗黑的文字仍以看不見的文字留在檔案中。頁碼：{pages}。',
    unreadable: '部分文字無法讀取，其中可能包含塗黑的文字。頁碼：{pages}。',
    looksOtherwise: '標記區域之外也有內容看起來不同。請與原始檔案對照。頁碼：{pages}。',
    filesRemoved: '因包含塗黑的文字而移除的附件數：{count}。',
    notRedacted: '無法徹底移除標記的內容，因此未塗黑任何內容。',
    where: '請檢查：{places}。',
    places: {
      page: '第 {name} 頁',
      field: '表單欄位「{name}」',
      property: '文件屬性「{name}」',
      bookmark: '書籤 {name}',
      attachment: '附件「{name}」',
    },
  },
  tr: {
    stillSeen: 'Karartılan metin başka yerlerde hâlâ görünüyor. Sayfalar: {pages}.',
    stillUnseen: 'Karartılan metin dosyada görünmez metin olarak duruyor. Sayfalar: {pages}.',
    unreadable: 'Bazı harfler okunamıyor ve karartılan metin olabilir. Sayfalar: {pages}.',
    looksOtherwise:
      'İşaretli alanların dışında bir şey farklı görünüyor. Aslıyla karşılaştırın. Sayfalar: {pages}.',
    filesRemoved: 'Karartılan metni içerdiği için kaldırılan ek sayısı: {count}.',
    notRedacted: 'İşaretli içerik tamamen kaldırılamadığı için hiçbir şey karartılmadı.',
    where: 'Kontrol edin: {places}.',
    places: {
      page: 'sayfa {name}',
      field: 'form alanı “{name}”',
      property: 'belge özelliği “{name}”',
      bookmark: 'yer imi {name}',
      attachment: 'ek “{name}”',
    },
  },
  hu: {
    stillSeen: 'A kitakart szöveg máshol még látható. Oldalak: {pages}.',
    stillUnseen: 'A kitakart szöveg láthatatlan szövegként még a fájlban van. Oldalak: {pages}.',
    unreadable:
      'Néhány betű nem olvasható, és lehet, hogy a kitakart szöveg része. Oldalak: {pages}.',
    looksOtherwise:
      'A megjelölt területeken kívül valami másképp néz ki. Hasonlítsd össze az eredetivel. Oldalak: {pages}.',
    filesRemoved: 'A kitakart szöveg miatt eltávolított mellékletek száma: {count}.',
    notRedacted:
      'A megjelölt tartalom nem távolítható el teljesen, ezért semmi sem lett kitakarva.',
    where: 'Ellenőrizd: {places}.',
    places: {
      page: '{name}. oldal',
      field: '„{name}” űrlapmező',
      property: '„{name}” dokumentumtulajdonság',
      bookmark: '{name}. könyvjelző',
      attachment: '„{name}” melléklet',
    },
  },
}
