/** The texts of GenOffice's shell, which cannot be imported by itself, and three of ours. */
import type { Lang } from '@genoffice/i18n'

interface ConvertLabels {
  busy: string
  failedAsWord: string
  failedAsExcel: string
  failedAsPowerPoint: string
  failedAsText: string
  unsupportedLock: string
  damaged: string
  scanned: string
  scannedDetail: string
  scannedInPowerPoint: string
  scannedInExcel: string
  somePictures: string
  somePicturesDetail: string
  someNotCells: string
  someNotCellsDetail: string
  missingInMarkdown: string
  nothingInMarkdown: string
  missingPagesInMarkdown: string
  recognized: string
  recognizedDetail: string
  convert: string
  tookTooLong: string
  notLoaded: string
}

export const CONVERT_LABELS: Record<Lang, ConvertLabels> = {
  zh: {
    busy: '正在转换中，请等待当前导出完成。',
    failedAsWord: '导出为 Word 失败',
    failedAsExcel: '导出为 Excel 失败',
    failedAsPowerPoint: '导出为 PPT 失败',
    failedAsText: '导出为 Markdown / HTML 失败',
    unsupportedLock: '该文件使用证书加密或不支持的加密方式，无法转换。',
    damaged: '文件已损坏或不是有效的 PDF，无法转换。',
    scanned: '检测到扫描件',
    scannedDetail: '本地转换已按图片保真导出各页，未能识别出可编辑的文本。',
    scannedInPowerPoint: '本地转换已按图片保真导出各页，幻灯片中的文字不可编辑。',
    scannedInExcel: '扫描页无法转换为单元格，对应工作表中已写入提示行。',
    somePictures: '部分页面已按图片导出',
    somePicturesDetail: '第 {pages} 页版面无法可靠重建，已按整页图片保真导出。',
    someNotCells: '部分页面未转换为单元格',
    someNotCellsDetail: '第 {pages} 页无法转换为单元格，对应工作表中已写入提示行。',
    missingInMarkdown: 'Markdown 中缺少部分内容',
    nothingInMarkdown: '未能识别出可编辑的文本，Markdown 文件没有可用内容。',
    missingPagesInMarkdown: '第 {pages} 页无法可靠重建，Markdown 不含图片，该页内容已缺失。',
    recognized: '扫描页已转换为可编辑文本',
    recognizedDetail: '第 {pages} 页为扫描件，已通过本地 OCR 识别为可编辑文字，建议校对识别结果。',
    convert: '转换',
    tookTooLong: '转换耗时过长，已停止。PDF 未受影响。',
    notLoaded: '无法加载转换所需的程序文件。请检查网络连接后重试。',
  },
  en: {
    busy: 'An export is already in progress. Please wait for it to finish.',
    failedAsWord: 'Export as Word failed',
    failedAsExcel: 'Export as Excel failed',
    failedAsPowerPoint: 'Export as PowerPoint failed',
    failedAsText: 'Export as Markdown / HTML failed',
    unsupportedLock:
      'This PDF uses certificate-based or otherwise unsupported encryption and cannot be converted.',
    damaged: 'The file is damaged or not a valid PDF and cannot be converted.',
    scanned: 'Scanned document detected',
    scannedDetail:
      'The pages were exported as images to preserve their appearance; no editable text could be recognized.',
    scannedInPowerPoint:
      'Each page was exported as a full-page image; the text on the slides is not editable.',
    scannedInExcel:
      "Scanned pages cannot be converted to cells; each page's worksheet carries a notice row instead.",
    somePictures: 'Some pages were exported as images',
    somePicturesDetail:
      'Page(s) {pages} could not be reliably reconstructed and were exported as full-page images.',
    someNotCells: 'Some pages were not converted to cells',
    someNotCellsDetail:
      'Pages {pages} could not be converted to cells; their worksheets carry a notice row instead.',
    missingInMarkdown: 'Some content is missing from the Markdown',
    nothingInMarkdown:
      'No editable text could be recognized, so the Markdown file has no usable content.',
    missingPagesInMarkdown:
      'Page(s) {pages} could not be reliably reconstructed; Markdown cannot carry images, so their content is missing.',
    recognized: 'Scanned pages converted to editable text',
    recognizedDetail:
      'Page(s) {pages} were scans; their text was recovered with on-device OCR. Please proofread the result.',
    convert: 'Convert',
    tookTooLong: 'The conversion took too long and was stopped. The PDF is unchanged.',
    notLoaded: 'A part of the converter could not be loaded. Check the connection and try again.',
  },
  vi: {
    busy: 'Một tác vụ xuất đang được tiến hành. Vui lòng đợi tác vụ hoàn tất.',
    failedAsWord: 'Xuất dưới dạng Word thất bại',
    failedAsExcel: 'Xuất dưới dạng Excel thất bại',
    failedAsPowerPoint: 'Xuất dưới dạng PowerPoint thất bại',
    failedAsText: 'Xuất dưới dạng Markdown / HTML thất bại',
    unsupportedLock:
      'Tệp PDF này sử dụng mã hóa dựa trên chứng thư số hoặc mã hóa không được hỗ trợ khác và không thể chuyển đổi.',
    damaged: 'Tệp bị hỏng hoặc không phải là tệp PDF hợp lệ và không thể chuyển đổi.',
    scanned: 'Phát hiện tài liệu quét',
    scannedDetail:
      'Các trang được xuất dưới dạng hình ảnh để bảo toàn giao diện; không nhận dạng được văn bản có thể chỉnh sửa.',
    scannedInPowerPoint:
      'Mỗi trang đã được xuất dưới dạng hình ảnh toàn trang; văn bản trên các trang trình bày không thể chỉnh sửa.',
    scannedInExcel:
      'Các trang quét không thể chuyển đổi thành các ô; thay vào đó, trang tính của mỗi trang có một hàng thông báo.',
    somePictures: 'Một số trang được xuất dưới dạng hình ảnh',
    somePicturesDetail:
      '(Các) trang {pages} không thể tái cấu trúc đáng tin cậy và đã được xuất dưới dạng hình ảnh toàn trang.',
    someNotCells: 'Một số trang không được chuyển đổi thành ô',
    someNotCellsDetail:
      'Các trang {pages} không thể chuyển đổi thành ô; thay vào đó bảng tính của chúng có một hàng thông báo.',
    missingInMarkdown: 'Markdown thiếu một phần nội dung',
    nothingInMarkdown:
      'Không nhận dạng được văn bản có thể chỉnh sửa, tệp Markdown không có nội dung sử dụng được.',
    missingPagesInMarkdown:
      'Trang {pages} không thể tái dựng đáng tin cậy; Markdown không chứa được hình ảnh nên nội dung các trang này bị thiếu.',
    recognized: 'Các trang quét đã được chuyển đổi thành văn bản có thể chỉnh sửa',
    recognizedDetail:
      '(Các) trang {pages} là bản quét; văn bản của chúng đã được phục hồi bằng OCR trên thiết bị. Vui lòng kiểm tra lại kết quả.',
    convert: 'Chuyển đổi',
    tookTooLong: 'Quá trình chuyển đổi mất quá nhiều thời gian và đã bị dừng. PDF không thay đổi.',
    notLoaded: 'Không thể tải một phần của trình chuyển đổi. Hãy kiểm tra kết nối rồi thử lại.',
  },
  tr: {
    busy: 'Zaten bir dışa aktarma işlemi sürüyor. Lütfen bitmesini bekleyin.',
    failedAsWord: 'Word olarak dışa aktarma başarısız oldu',
    failedAsExcel: 'Excel olarak dışa aktarma başarısız oldu',
    failedAsPowerPoint: 'PowerPoint olarak dışa aktarma başarısız oldu',
    failedAsText: 'Markdown / HTML olarak dışa aktarma başarısız oldu',
    unsupportedLock:
      'Bu PDF sertifika tabanlı veya desteklenmeyen başka bir şifreleme kullanıyor ve dönüştürülemez.',
    damaged: 'Dosya bozuk veya geçerli bir PDF değil ve dönüştürülemez.',
    scanned: 'Taranmış belge algılandı',
    scannedDetail:
      'Sayfalar görünümlerini korumak için görüntü olarak dışa aktarıldı; düzenlenebilir metin tanınamadı.',
    scannedInPowerPoint:
      'Her sayfa tam sayfa görüntü olarak dışa aktarıldı; slaytlardaki metin düzenlenemez.',
    scannedInExcel:
      'Taranmış sayfalar hücrelere dönüştürülemez; bunun yerine her sayfanın çalışma sayfasında bir bildirim satırı bulunur.',
    somePictures: 'Bazı sayfalar görüntü olarak dışa aktarıldı',
    somePicturesDetail:
      '{pages} numaralı sayfa(lar) güvenilir biçimde yeniden oluşturulamadı ve tam sayfa görüntü olarak dışa aktarıldı.',
    someNotCells: 'Bazı sayfalar hücrelere dönüştürülmedi',
    someNotCellsDetail:
      '{pages} numaralı sayfalar hücrelere dönüştürülemedi; bunun yerine çalışma sayfalarında bir bildirim satırı bulunur.',
    missingInMarkdown: 'Markdown dosyasında bazı içerikler eksik',
    nothingInMarkdown:
      'Düzenlenebilir metin tanınamadığından Markdown dosyasında kullanılabilir içerik yok.',
    missingPagesInMarkdown:
      '{pages} numaralı sayfa(lar) güvenilir biçimde yeniden oluşturulamadı; Markdown görüntü taşıyamadığından içerikleri eksik.',
    recognized: 'Taranmış sayfalar düzenlenebilir metne dönüştürüldü',
    recognizedDetail:
      '{pages} numaralı sayfa(lar) taramaydı; metinleri cihaz üzerinde OCR ile kurtarıldı. Lütfen sonucu gözden geçirin.',
    convert: 'Dönüştür',
    tookTooLong: 'Dönüştürme çok uzun sürdü ve durduruldu. PDF değişmedi.',
    notLoaded: 'Dönüştürücünün bir parçası yüklenemedi. Bağlantıyı denetleyip yeniden deneyin.',
  },
  hu: {
    busy: 'Már folyamatban van egy exportálás. Várj, amíg befejeződik.',
    failedAsWord: 'Nem sikerült az exportálás Word formátumba',
    failedAsExcel: 'Nem sikerült az exportálás Excel formátumba',
    failedAsPowerPoint: 'Nem sikerült az exportálás PowerPoint formátumba',
    failedAsText: 'Nem sikerült az exportálás Markdown / HTML formátumba',
    unsupportedLock:
      'Ez a PDF tanúsítványalapú vagy más módon nem támogatott titkosítást használ, ezért nem alakítható át.',
    damaged: 'A fájl sérült, vagy nem érvényes PDF, ezért nem alakítható át.',
    scanned: 'Beolvasott dokumentum észlelve',
    scannedDetail:
      'Az oldalakat a megjelenésük megőrzése érdekében képként exportáltuk; szerkeszthető szöveg nem volt felismerhető.',
    scannedInPowerPoint:
      'Minden oldal teljes oldalas képként lett exportálva; a diákon lévő szöveg nem szerkeszthető.',
    scannedInExcel:
      'A beolvasott oldalak nem alakíthatók cellákká; helyettük minden oldal munkalapján egy figyelmeztető sor szerepel.',
    somePictures: 'Néhány oldal képként lett exportálva',
    somePicturesDetail:
      'Ezeket az oldalakat nem sikerült megbízhatóan rekonstruálni: {pages}; teljes oldalas képként lettek exportálva.',
    someNotCells: 'Néhány oldalt nem sikerült cellákká alakítani',
    someNotCellsDetail:
      'Ezeket az oldalakat nem sikerült cellákká alakítani: {pages}; helyettük a munkalapjaikon egy figyelmeztető sor szerepel.',
    missingInMarkdown: 'A Markdownból hiányzik néhány tartalomrész',
    nothingInMarkdown:
      'Nem volt felismerhető szerkeszthető szöveg, ezért a Markdown-fájl nem tartalmaz használható tartalmat.',
    missingPagesInMarkdown:
      'Ezeket az oldalakat nem sikerült megbízhatóan rekonstruálni: {pages}; a Markdown nem tud képeket tárolni, így a tartalmuk hiányzik.',
    recognized: 'Beolvasott oldalak szerkeszthető szöveggé alakítva',
    recognizedDetail:
      'Ezek az oldalak beolvasottak voltak: {pages}; a szövegüket az eszközön végzett OCR-rel sikerült helyreállítani. Ellenőrizd az eredményt.',
    convert: 'Konvertálás',
    tookTooLong: 'A konvertálás túl sokáig tartott, ezért leállt. A PDF nem változott.',
    notLoaded:
      'A konvertáló egy része nem tölthető be. Ellenőrizze a kapcsolatot, és próbálja újra.',
  },
  ja: {
    busy: '変換が進行中です。現在の書き出しが完了するまでお待ちください。',
    failedAsWord: 'Word への書き出しに失敗しました',
    failedAsExcel: 'Excel への書き出しに失敗しました',
    failedAsPowerPoint: 'PowerPoint への書き出しに失敗しました',
    failedAsText: 'Markdown / HTML への書き出しに失敗しました',
    unsupportedLock:
      'このPDFは証明書ベースまたは未対応の暗号化方式を使用しているため、変換できません。',
    damaged: 'ファイルが破損しているか有効なPDFではないため、変換できません。',
    scanned: 'スキャン文書を検出しました',
    scannedDetail:
      '見た目を保つため各ページを画像として書き出しました。編集可能なテキストは認識できませんでした。',
    scannedInPowerPoint:
      '各ページは画像として書き出されたため、スライド内のテキストは編集できません。',
    scannedInExcel:
      'スキャンされたページはセルに変換できないため、各ページのワークシートに通知行を書き込みました。',
    somePictures: '一部のページを画像として書き出しました',
    somePicturesDetail:
      'ページ {pages} はレイアウトを正確に再構築できなかったため、ページ全体を画像として書き出しました。',
    someNotCells: '一部のページはセルに変換されませんでした',
    someNotCellsDetail:
      'ページ {pages} はセルに変換できなかったため、対応するワークシートに通知行を書き込みました。',
    missingInMarkdown: 'Markdown に一部の内容が含まれていません',
    nothingInMarkdown:
      '編集可能なテキストを認識できなかったため、Markdown ファイルに利用できる内容がありません。',
    missingPagesInMarkdown:
      'ページ {pages} はレイアウトを確実に再構築できませんでした。Markdown は画像を保持できないため、これらのページの内容は含まれていません。',
    recognized: 'スキャンページを編集可能なテキストに変換しました',
    recognizedDetail:
      'ページ {pages} はスキャン画像のため、ローカル OCR でテキストを復元しました。内容の確認をおすすめします。',
    convert: '変換',
    tookTooLong: '変換に時間がかかりすぎたため、中止しました。PDF は変わっていません。',
    notLoaded:
      '変換に必要なファイルを読み込めませんでした。接続を確認して、もう一度お試しください。',
  },
  ko: {
    busy: '변환이 진행 중입니다. 현재 내보내기가 완료될 때까지 기다려 주세요.',
    failedAsWord: 'Word로 내보내기 실패',
    failedAsExcel: 'Excel 내보내기 실패',
    failedAsPowerPoint: 'PowerPoint 내보내기 실패',
    failedAsText: 'Markdown / HTML로 내보내기 실패',
    unsupportedLock:
      '이 PDF는 인증서 기반이거나 지원되지 않는 암호화 방식을 사용하므로 변환할 수 없습니다.',
    damaged: '파일이 손상되었거나 유효한 PDF가 아니어서 변환할 수 없습니다.',
    scanned: '스캔 문서가 감지되었습니다',
    scannedDetail:
      '모양을 유지하기 위해 각 페이지를 이미지로 내보냈습니다. 편집 가능한 텍스트를 인식할 수 없었습니다.',
    scannedInPowerPoint: '각 페이지가 이미지로 내보내져 슬라이드의 텍스트를 편집할 수 없습니다.',
    scannedInExcel:
      '스캔된 페이지는 셀로 변환할 수 없어 각 페이지의 워크시트에 알림 행을 기록했습니다.',
    somePictures: '일부 페이지가 이미지로 내보내졌습니다',
    somePicturesDetail:
      '{pages}쪽은 레이아웃을 안정적으로 재구성할 수 없어 전체 페이지 이미지로 내보냈습니다.',
    someNotCells: '일부 페이지가 셀로 변환되지 않았습니다',
    someNotCellsDetail:
      '{pages} 페이지는 셀로 변환할 수 없어 해당 워크시트에 알림 행을 기록했습니다.',
    missingInMarkdown: 'Markdown에 일부 내용이 빠져 있습니다',
    nothingInMarkdown:
      '편집 가능한 텍스트를 인식하지 못해 Markdown 파일에 사용할 수 있는 내용이 없습니다.',
    missingPagesInMarkdown:
      '{pages} 페이지는 레이아웃을 안정적으로 재구성할 수 없었습니다. Markdown은 이미지를 담을 수 없어 해당 페이지의 내용이 빠져 있습니다.',
    recognized: '스캔 페이지를 편집 가능한 텍스트로 변환했습니다',
    recognizedDetail:
      '{pages}페이지는 스캔 이미지로, 로컬 OCR로 텍스트를 복원했습니다. 결과를 검토해 주세요.',
    convert: '변환',
    tookTooLong: '변환이 너무 오래 걸려 중단했습니다. PDF는 그대로입니다.',
    notLoaded: '변환에 필요한 파일을 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.',
  },
  fr: {
    busy: "Une exportation est déjà en cours. Veuillez attendre qu'elle se termine.",
    failedAsWord: "Échec de l'export en Word",
    failedAsExcel: "Échec de l'exportation en Excel",
    failedAsPowerPoint: "Échec de l'exportation en PowerPoint",
    failedAsText: "Échec de l'export en Markdown / HTML",
    unsupportedLock:
      'Ce PDF utilise un chiffrement par certificat ou un chiffrement non pris en charge et ne peut pas être converti.',
    damaged: "Le fichier est endommagé ou n'est pas un PDF valide et ne peut pas être converti.",
    scanned: 'Document numérisé détecté',
    scannedDetail:
      "Les pages ont été exportées sous forme d'images pour préserver leur apparence ; aucun texte modifiable n'a pu être reconnu.",
    scannedInPowerPoint:
      "Chaque page a été exportée sous forme d'image ; le texte des diapositives n'est pas modifiable.",
    scannedInExcel:
      "Les pages numérisées ne peuvent pas être converties en cellules ; la feuille de chaque page contient une ligne d'avertissement.",
    somePictures: 'Certaines pages ont été exportées en images',
    somePicturesDetail:
      "Les pages {pages} n'ont pas pu être reconstruites de manière fiable et ont été exportées en images pleine page.",
    someNotCells: "Certaines pages n'ont pas été converties en cellules",
    someNotCellsDetail:
      "Les pages {pages} n'ont pas pu être converties en cellules ; leurs feuilles contiennent une ligne d'avertissement.",
    missingInMarkdown: 'Une partie du contenu manque dans le Markdown',
    nothingInMarkdown:
      "Aucun texte modifiable n'a pu être reconnu ; le fichier Markdown ne contient aucun contenu exploitable.",
    missingPagesInMarkdown:
      "La ou les pages {pages} n'ont pas pu être reconstruites de façon fiable ; le Markdown ne peut pas contenir d'images, leur contenu est donc absent.",
    recognized: 'Pages numérisées converties en texte modifiable',
    recognizedDetail:
      'Les pages {pages} étaient des numérisations ; leur texte a été restitué par OCR local. Veuillez relire le résultat.',
    convert: 'Convertir',
    tookTooLong: 'La conversion a pris trop de temps et a été arrêtée. Le PDF est inchangé.',
    notLoaded:
      'Une partie du convertisseur n’a pas pu être chargée. Vérifiez la connexion et réessayez.',
  },
  de: {
    busy: 'Ein Export läuft bereits. Bitte warten Sie, bis er abgeschlossen ist.',
    failedAsWord: 'Word-Export fehlgeschlagen',
    failedAsExcel: 'Export als Excel fehlgeschlagen',
    failedAsPowerPoint: 'Export als PowerPoint fehlgeschlagen',
    failedAsText: 'Markdown / HTML-Export fehlgeschlagen',
    unsupportedLock:
      'Diese PDF verwendet eine zertifikatsbasierte oder nicht unterstützte Verschlüsselung und kann nicht konvertiert werden.',
    damaged: 'Die Datei ist beschädigt oder keine gültige PDF und kann nicht konvertiert werden.',
    scanned: 'Gescanntes Dokument erkannt',
    scannedDetail:
      'Die Seiten wurden als Bilder exportiert, um ihr Aussehen zu erhalten. Es konnte kein bearbeitbarer Text erkannt werden.',
    scannedInPowerPoint:
      'Jede Seite wurde als Bild exportiert; der Text auf den Folien ist nicht bearbeitbar.',
    scannedInExcel:
      'Gescannte Seiten können nicht in Zellen umgewandelt werden; das Arbeitsblatt jeder Seite enthält stattdessen eine Hinweiszeile.',
    somePictures: 'Einige Seiten wurden als Bilder exportiert',
    somePicturesDetail:
      'Seite(n) {pages} konnten nicht zuverlässig rekonstruiert werden und wurden als ganzseitige Bilder exportiert.',
    someNotCells: 'Einige Seiten wurden nicht in Zellen umgewandelt',
    someNotCellsDetail:
      'Die Seiten {pages} konnten nicht in Zellen umgewandelt werden; ihre Arbeitsblätter enthalten stattdessen eine Hinweiszeile.',
    missingInMarkdown: 'Im Markdown fehlt ein Teil des Inhalts',
    nothingInMarkdown:
      'Es konnte kein bearbeitbarer Text erkannt werden, die Markdown-Datei enthält keinen verwertbaren Inhalt.',
    missingPagesInMarkdown:
      'Seite(n) {pages} konnten nicht zuverlässig rekonstruiert werden; Markdown kann keine Bilder enthalten, daher fehlt ihr Inhalt.',
    recognized: 'Gescannte Seiten in bearbeitbaren Text umgewandelt',
    recognizedDetail:
      'Seite(n) {pages} waren Scans; der Text wurde per lokaler OCR wiederhergestellt. Bitte prüfen Sie das Ergebnis.',
    convert: 'Konvertieren',
    tookTooLong:
      'Die Konvertierung hat zu lange gedauert und wurde beendet. Die PDF-Datei ist unverändert.',
    notLoaded:
      'Ein Teil des Konverters konnte nicht geladen werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
  },
  es: {
    busy: 'Ya hay una exportación en curso. Espere a que termine.',
    failedAsWord: 'Error al exportar como Word',
    failedAsExcel: 'Error al exportar como Excel',
    failedAsPowerPoint: 'Error al exportar como PowerPoint',
    failedAsText: 'Error al exportar como Markdown / HTML',
    unsupportedLock:
      'Este PDF usa cifrado basado en certificados u otro cifrado no compatible y no se puede convertir.',
    damaged: 'El archivo está dañado o no es un PDF válido y no se puede convertir.',
    scanned: 'Documento escaneado detectado',
    scannedDetail:
      'Las páginas se exportaron como imágenes para conservar su aspecto. No se pudo reconocer texto editable.',
    scannedInPowerPoint:
      'Cada página se exportó como imagen; el texto de las diapositivas no es editable.',
    scannedInExcel:
      'Las páginas escaneadas no se pueden convertir en celdas; la hoja de cada página incluye una fila de aviso.',
    somePictures: 'Algunas páginas se exportaron como imágenes',
    somePicturesDetail:
      'Las páginas {pages} no se pudieron reconstruir de forma fiable y se exportaron como imágenes de página completa.',
    someNotCells: 'Algunas páginas no se convirtieron en celdas',
    someNotCellsDetail:
      'Las páginas {pages} no se pudieron convertir en celdas; sus hojas incluyen una fila de aviso.',
    missingInMarkdown: 'Falta parte del contenido en el Markdown',
    nothingInMarkdown:
      'No se pudo reconocer texto editable, por lo que el archivo Markdown no tiene contenido utilizable.',
    missingPagesInMarkdown:
      'La(s) página(s) {pages} no se pudieron reconstruir de forma fiable; Markdown no admite imágenes, así que su contenido falta.',
    recognized: 'Páginas escaneadas convertidas en texto editable',
    recognizedDetail:
      'Las páginas {pages} eran escaneos; su texto se recuperó con OCR local. Revise el resultado.',
    convert: 'Convertir',
    tookTooLong: 'La conversión tardó demasiado y se detuvo. El PDF no ha cambiado.',
    notLoaded:
      'No se pudo cargar una parte del conversor. Compruebe la conexión e inténtelo de nuevo.',
  },
  th: {
    busy: 'กำลังแปลงอยู่ โปรดรอให้การส่งออกปัจจุบันเสร็จสิ้น',
    failedAsWord: 'ส่งออกเป็น Word ไม่สำเร็จ',
    failedAsExcel: 'การส่งออกเป็น Excel ล้มเหลว',
    failedAsPowerPoint: 'การส่งออกเป็น PowerPoint ล้มเหลว',
    failedAsText: 'ส่งออกเป็น Markdown / HTML ไม่สำเร็จ',
    unsupportedLock:
      'PDF นี้ใช้การเข้ารหัสแบบใบรับรองหรือการเข้ารหัสที่ไม่รองรับ จึงไม่สามารถแปลงได้',
    damaged: 'ไฟล์เสียหายหรือไม่ใช่ PDF ที่ถูกต้อง จึงไม่สามารถแปลงได้',
    scanned: 'ตรวจพบเอกสารสแกน',
    scannedDetail: 'ส่งออกแต่ละหน้าเป็นรูปภาพเพื่อคงรูปลักษณ์เดิม ไม่สามารถจดจำข้อความที่แก้ไขได้',
    scannedInPowerPoint: 'แต่ละหน้าถูกส่งออกเป็นรูปภาพ ข้อความในสไลด์จึงแก้ไขไม่ได้',
    scannedInExcel:
      'หน้าที่สแกนไม่สามารถแปลงเป็นเซลล์ได้ เวิร์กชีตของแต่ละหน้าจึงมีแถวแจ้งเตือนแทน',
    somePictures: 'บางหน้าถูกส่งออกเป็นรูปภาพ',
    somePicturesDetail:
      'หน้า {pages} ไม่สามารถสร้างเลย์เอาต์ใหม่ได้อย่างน่าเชื่อถือ จึงส่งออกเป็นรูปภาพทั้งหน้า',
    someNotCells: 'บางหน้าไม่ได้ถูกแปลงเป็นเซลล์',
    someNotCellsDetail:
      'หน้า {pages} ไม่สามารถแปลงเป็นเซลล์ได้ เวิร์กชีตของหน้าดังกล่าวมีแถวแจ้งเตือนแทน',
    missingInMarkdown: 'เนื้อหาบางส่วนหายไปจาก Markdown',
    nothingInMarkdown: 'ไม่สามารถรู้จำข้อความที่แก้ไขได้ ไฟล์ Markdown จึงไม่มีเนื้อหาที่ใช้งานได้',
    missingPagesInMarkdown:
      'หน้า {pages} ไม่สามารถสร้างเค้าโครงใหม่ได้อย่างน่าเชื่อถือ Markdown ไม่รองรับรูปภาพ เนื้อหาของหน้าเหล่านี้จึงหายไป',
    recognized: 'แปลงหน้าสแกนเป็นข้อความที่แก้ไขได้แล้ว',
    recognizedDetail:
      'หน้า {pages} เป็นภาพสแกน ระบบกู้คืนข้อความด้วย OCR ในเครื่องแล้ว โปรดตรวจทานผลลัพธ์',
    convert: 'แปลง',
    tookTooLong: 'การแปลงใช้เวลานานเกินไปจึงถูกหยุด PDF ไม่มีการเปลี่ยนแปลง',
    notLoaded: 'โหลดส่วนหนึ่งของตัวแปลงไม่ได้ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง',
  },
  id: {
    busy: 'Ekspor sedang berlangsung. Harap tunggu hingga selesai.',
    failedAsWord: 'Gagal mengekspor sebagai Word',
    failedAsExcel: 'Gagal mengekspor sebagai Excel',
    failedAsPowerPoint: 'Gagal mengekspor sebagai PowerPoint',
    failedAsText: 'Gagal mengekspor sebagai Markdown / HTML',
    unsupportedLock:
      'PDF ini menggunakan enkripsi berbasis sertifikat atau enkripsi yang tidak didukung dan tidak dapat dikonversi.',
    damaged: 'File rusak atau bukan PDF yang valid sehingga tidak dapat dikonversi.',
    scanned: 'Dokumen hasil pindaian terdeteksi',
    scannedDetail:
      'Halaman diekspor sebagai gambar untuk mempertahankan tampilannya. Tidak ada teks yang dapat diedit yang berhasil dikenali.',
    scannedInPowerPoint:
      'Setiap halaman diekspor sebagai gambar; teks pada slide tidak dapat diedit.',
    scannedInExcel:
      'Halaman hasil pindaian tidak dapat diubah menjadi sel; lembar kerja setiap halaman berisi baris pemberitahuan.',
    somePictures: 'Beberapa halaman diekspor sebagai gambar',
    somePicturesDetail:
      'Halaman {pages} tidak dapat direkonstruksi dengan andal dan diekspor sebagai gambar satu halaman penuh.',
    someNotCells: 'Beberapa halaman tidak diubah menjadi sel',
    someNotCellsDetail:
      'Halaman {pages} tidak dapat diubah menjadi sel; lembar kerjanya berisi baris pemberitahuan.',
    missingInMarkdown: 'Sebagian konten hilang dari Markdown',
    nothingInMarkdown:
      'Tidak ada teks yang dapat diedit yang dikenali, sehingga file Markdown tidak memiliki konten yang dapat digunakan.',
    missingPagesInMarkdown:
      'Halaman {pages} tidak dapat direkonstruksi dengan andal; Markdown tidak dapat memuat gambar, sehingga kontennya hilang.',
    recognized: 'Halaman pindaian diubah menjadi teks yang dapat diedit',
    recognizedDetail:
      'Halaman {pages} adalah hasil pindaian; teksnya dipulihkan dengan OCR lokal. Harap periksa hasilnya.',
    convert: 'Konversi',
    tookTooLong: 'Konversi terlalu lama dan dihentikan. PDF tidak berubah.',
    notLoaded: 'Sebagian pengonversi tidak dapat dimuat. Periksa koneksi lalu coba lagi.',
  },
  ru: {
    busy: 'Экспорт уже выполняется. Дождитесь его завершения.',
    failedAsWord: 'Не удалось экспортировать в Word',
    failedAsExcel: 'Не удалось экспортировать в Excel',
    failedAsPowerPoint: 'Не удалось экспортировать в PowerPoint',
    failedAsText: 'Не удалось экспортировать в Markdown / HTML',
    unsupportedLock:
      'Этот PDF использует шифрование на основе сертификата или другое неподдерживаемое шифрование и не может быть преобразован.',
    damaged: 'Файл повреждён или не является корректным PDF, преобразование невозможно.',
    scanned: 'Обнаружен отсканированный документ',
    scannedDetail:
      'Страницы экспортированы как изображения, чтобы сохранить их вид. Редактируемый текст распознать не удалось.',
    scannedInPowerPoint:
      'Каждая страница экспортирована как изображение; текст на слайдах нельзя редактировать.',
    scannedInExcel:
      'Отсканированные страницы нельзя преобразовать в ячейки; на листе каждой страницы добавлена строка с уведомлением.',
    somePictures: 'Некоторые страницы экспортированы как изображения',
    somePicturesDetail:
      'Страницы {pages} не удалось надёжно реконструировать; они экспортированы как полностраничные изображения.',
    someNotCells: 'Некоторые страницы не были преобразованы в ячейки',
    someNotCellsDetail:
      'Страницы {pages} не удалось преобразовать в ячейки; на их листах добавлена строка с уведомлением.',
    missingInMarkdown: 'В Markdown отсутствует часть содержимого',
    nothingInMarkdown:
      'Редактируемый текст распознать не удалось, поэтому файл Markdown не содержит полезного содержимого.',
    missingPagesInMarkdown:
      'Страницы {pages} не удалось надёжно восстановить; Markdown не может содержать изображения, поэтому их содержимое отсутствует.',
    recognized: 'Отсканированные страницы преобразованы в редактируемый текст',
    recognizedDetail:
      'Страницы {pages} были сканами; текст восстановлен локальным OCR. Проверьте результат.',
    convert: 'Преобразовать',
    tookTooLong: 'Преобразование заняло слишком много времени и было остановлено. PDF не изменён.',
    notLoaded: 'Не удалось загрузить часть конвертера. Проверьте подключение и повторите попытку.',
  },
  ar: {
    busy: 'هناك عملية تصدير قيد التنفيذ. يرجى الانتظار حتى تكتمل.',
    failedAsWord: 'فشل التصدير كملف Word',
    failedAsExcel: 'فشل التصدير كملف Excel',
    failedAsPowerPoint: 'فشل التصدير كملف PowerPoint',
    failedAsText: 'فشل التصدير كملف Markdown / HTML',
    unsupportedLock:
      'يستخدم ملف PDF هذا تشفيرًا قائمًا على الشهادات أو تشفيرًا غير مدعوم ولا يمكن تحويله.',
    damaged: 'الملف تالف أو ليس ملف PDF صالحًا ولا يمكن تحويله.',
    scanned: 'تم اكتشاف مستند ممسوح ضوئيًا',
    scannedDetail: 'تم تصدير الصفحات كصور للحفاظ على مظهرها. لم يتم التعرف على أي نص قابل للتحرير.',
    scannedInPowerPoint: 'تم تصدير كل صفحة كصورة؛ النص في الشرائح غير قابل للتحرير.',
    scannedInExcel:
      'لا يمكن تحويل الصفحات الممسوحة ضوئيًا إلى خلايا؛ تحتوي ورقة كل صفحة على صف تنبيه بدلاً من ذلك.',
    somePictures: 'تم تصدير بعض الصفحات كصور',
    somePicturesDetail:
      'تعذّرت إعادة بناء الصفحات {pages} بشكل موثوق، وتم تصديرها كصور لكامل الصفحة.',
    someNotCells: 'لم يتم تحويل بعض الصفحات إلى خلايا',
    someNotCellsDetail:
      'تعذر تحويل الصفحات {pages} إلى خلايا؛ تحتوي أوراقها على صف تنبيه بدلاً من ذلك.',
    missingInMarkdown: 'بعض المحتوى مفقود من ملف Markdown',
    nothingInMarkdown:
      'تعذر التعرف على نص قابل للتحرير، لذا لا يحتوي ملف Markdown على محتوى قابل للاستخدام.',
    missingPagesInMarkdown:
      'تعذر إعادة بناء الصفحة (الصفحات) {pages} بشكل موثوق؛ لا يمكن لـ Markdown حمل الصور، لذا محتواها مفقود.',
    recognized: 'تم تحويل الصفحات الممسوحة ضوئيًا إلى نص قابل للتحرير',
    recognizedDetail:
      'الصفحات {pages} كانت صورًا ممسوحة؛ تم استرداد النص عبر OCR المحلي. يُرجى مراجعة النتيجة.',
    convert: 'تحويل',
    tookTooLong: 'استغرق التحويل وقتًا طويلاً جدًا فأُوقف. لم يتغير ملف PDF.',
    notLoaded: 'تعذّر تحميل جزء من المحوِّل. تحقق من الاتصال وحاول مرة أخرى.',
  },
  pt: {
    busy: 'Já há uma exportação em andamento. Aguarde a conclusão.',
    failedAsWord: 'Falha ao exportar como Word',
    failedAsExcel: 'Falha ao exportar como Excel',
    failedAsPowerPoint: 'Falha ao exportar como PowerPoint',
    failedAsText: 'Falha ao exportar como Markdown / HTML',
    unsupportedLock:
      'Este PDF usa criptografia baseada em certificado ou outra criptografia sem suporte e não pode ser convertido.',
    damaged: 'O arquivo está danificado ou não é um PDF válido e não pode ser convertido.',
    scanned: 'Documento digitalizado detectado',
    scannedDetail:
      'As páginas foram exportadas como imagens para preservar a aparência. Não foi possível reconhecer texto editável.',
    scannedInPowerPoint:
      'Cada página foi exportada como imagem; o texto dos slides não é editável.',
    scannedInExcel:
      'Páginas digitalizadas não podem ser convertidas em células; a planilha de cada página contém uma linha de aviso.',
    somePictures: 'Algumas páginas foram exportadas como imagens',
    somePicturesDetail:
      'As páginas {pages} não puderam ser reconstruídas de forma confiável e foram exportadas como imagens de página inteira.',
    someNotCells: 'Algumas páginas não foram convertidas em células',
    someNotCellsDetail:
      'As páginas {pages} não puderam ser convertidas em células; suas planilhas contêm uma linha de aviso.',
    missingInMarkdown: 'Falta parte do conteúdo no Markdown',
    nothingInMarkdown:
      'Nenhum texto editável pôde ser reconhecido, por isso o arquivo Markdown não tem conteúdo utilizável.',
    missingPagesInMarkdown:
      'A(s) página(s) {pages} não puderam ser reconstruídas com confiança; o Markdown não comporta imagens, então o conteúdo delas está ausente.',
    recognized: 'Páginas digitalizadas convertidas em texto editável',
    recognizedDetail:
      'As páginas {pages} eram digitalizações; o texto foi recuperado com OCR local. Revise o resultado.',
    convert: 'Converter',
    tookTooLong: 'A conversão demorou demais e foi interrompida. O PDF não foi alterado.',
    notLoaded:
      'Não foi possível carregar uma parte do conversor. Verifique a conexão e tente novamente.',
  },
  it: {
    busy: "Un'esportazione è già in corso. Attendere che finisca.",
    failedAsWord: 'Esportazione in Word non riuscita',
    failedAsExcel: 'Esportazione come Excel non riuscita',
    failedAsPowerPoint: 'Esportazione come PowerPoint non riuscita',
    failedAsText: 'Esportazione in Markdown / HTML non riuscita',
    unsupportedLock:
      'Questo PDF usa una crittografia basata su certificati o comunque non supportata e non può essere convertito.',
    damaged: 'Il file è danneggiato o non è un PDF valido e non può essere convertito.',
    scanned: 'Rilevato documento scansionato',
    scannedDetail:
      "Le pagine sono state esportate come immagini per preservarne l'aspetto. Non è stato possibile riconoscere testo modificabile.",
    scannedInPowerPoint:
      'Ogni pagina è stata esportata come immagine; il testo delle diapositive non è modificabile.',
    scannedInExcel:
      'Le pagine scansionate non possono essere convertite in celle; il foglio di ogni pagina contiene una riga di avviso.',
    somePictures: 'Alcune pagine sono state esportate come immagini',
    somePicturesDetail:
      'Non è stato possibile ricostruire in modo affidabile le pagine {pages}; sono state esportate come immagini a pagina intera.',
    someNotCells: 'Alcune pagine non sono state convertite in celle',
    someNotCellsDetail:
      'Le pagine {pages} non hanno potuto essere convertite in celle; i loro fogli contengono una riga di avviso.',
    missingInMarkdown: 'Nel Markdown manca parte del contenuto',
    nothingInMarkdown:
      'Non è stato riconosciuto testo modificabile, quindi il file Markdown non ha contenuto utilizzabile.',
    missingPagesInMarkdown:
      'Le pagine {pages} non sono state ricostruite in modo affidabile; il Markdown non può contenere immagini, quindi il loro contenuto manca.',
    recognized: 'Pagine scansionate convertite in testo modificabile',
    recognizedDetail:
      'Le pagine {pages} erano scansioni; il testo è stato recuperato con OCR locale. Si consiglia di rileggere il risultato.',
    convert: 'Converti',
    tookTooLong:
      'La conversione ha richiesto troppo tempo ed è stata interrotta. Il PDF è invariato.',
    notLoaded:
      'Impossibile caricare una parte del convertitore. Controlla la connessione e riprova.',
  },
  pl: {
    busy: 'Eksport już trwa. Poczekaj na jego zakończenie.',
    failedAsWord: 'Eksport do formatu Word nie powiódł się',
    failedAsExcel: 'Eksport jako Excel nie powiódł się',
    failedAsPowerPoint: 'Eksport jako PowerPoint nie powiódł się',
    failedAsText: 'Eksport do formatu Markdown / HTML nie powiódł się',
    unsupportedLock:
      'Ten PDF używa szyfrowania opartego na certyfikatach lub innego nieobsługiwanego szyfrowania i nie można go przekonwertować.',
    damaged:
      'Plik jest uszkodzony lub nie jest prawidłowym plikiem PDF i nie można go przekonwertować.',
    scanned: 'Wykryto zeskanowany dokument',
    scannedDetail:
      'Strony zostały wyeksportowane jako obrazy, aby zachować ich wygląd. Nie udało się rozpoznać edytowalnego tekstu.',
    scannedInPowerPoint:
      'Każda strona została wyeksportowana jako obraz; tekst na slajdach nie jest edytowalny.',
    scannedInExcel:
      'Zeskanowanych stron nie można przekształcić w komórki; arkusz każdej strony zawiera wiersz z informacją.',
    somePictures: 'Niektóre strony wyeksportowano jako obrazy',
    somePicturesDetail:
      'Stron {pages} nie udało się wiarygodnie odtworzyć; wyeksportowano je jako obrazy całych stron.',
    someNotCells: 'Niektóre strony nie zostały przekształcone w komórki',
    someNotCellsDetail:
      'Stron {pages} nie udało się przekształcić w komórki; ich arkusze zawierają wiersz z informacją.',
    missingInMarkdown: 'W pliku Markdown brakuje części treści',
    nothingInMarkdown:
      'Nie rozpoznano edytowalnego tekstu, więc plik Markdown nie zawiera użytecznej treści.',
    missingPagesInMarkdown:
      'Stron {pages} nie udało się wiarygodnie odtworzyć; Markdown nie może zawierać obrazów, więc ich treści brakuje.',
    recognized: 'Zeskanowane strony przekonwertowano na edytowalny tekst',
    recognizedDetail: 'Strony {pages} były skanami; tekst odzyskano lokalnym OCR. Sprawdź wynik.',
    convert: 'Konwertuj',
    tookTooLong: 'Konwersja trwała zbyt długo i została zatrzymana. Plik PDF jest bez zmian.',
    notLoaded: 'Nie udało się wczytać części konwertera. Sprawdź połączenie i spróbuj ponownie.',
  },
  cs: {
    busy: 'Export už probíhá. Počkejte, až se dokončí.',
    failedAsWord: 'Export do Wordu se nezdařil',
    failedAsExcel: 'Export do Excelu se nezdařil',
    failedAsPowerPoint: 'Export do PowerPointu se nezdařil',
    failedAsText: 'Export do Markdown / HTMLu se nezdařil',
    unsupportedLock:
      'Toto PDF používá šifrování založené na certifikátu nebo jiné nepodporované šifrování a nelze ho převést.',
    damaged: 'Soubor je poškozený nebo není platným PDF a nelze ho převést.',
    scanned: 'Zjištěn naskenovaný dokument',
    scannedDetail:
      'Stránky byly exportovány jako obrázky, aby se zachoval jejich vzhled; nepodařilo se rozpoznat žádný upravitelný text.',
    scannedInPowerPoint:
      'Každá stránka byla exportována jako celostránkový obrázek; text na snímcích nelze upravovat.',
    scannedInExcel:
      'Naskenované stránky nelze převést na buňky; list každé stránky místo toho obsahuje řádek s upozorněním.',
    somePictures: 'Některé stránky byly exportovány jako obrázky',
    somePicturesDetail:
      'Stránky {pages} nebylo možné spolehlivě rekonstruovat a byly exportovány jako celostránkové obrázky.',
    someNotCells: 'Některé stránky nebyly převedeny na buňky',
    someNotCellsDetail:
      'Stránky {pages} nebylo možné převést na buňky; jejich listy místo toho obsahují řádek s upozorněním.',
    missingInMarkdown: 'V Markdownu chybí část obsahu',
    nothingInMarkdown:
      'Nepodařilo se rozpoznat upravitelný text, soubor Markdown proto neobsahuje použitelný obsah.',
    missingPagesInMarkdown:
      'Stránky {pages} se nepodařilo spolehlivě rekonstruovat; Markdown nemůže obsahovat obrázky, takže jejich obsah chybí.',
    recognized: 'Naskenované stránky převedeny na upravitelný text',
    recognizedDetail:
      'Stránky {pages} byly skeny; jejich text byl obnoven pomocí OCR v zařízení. Výsledek si prosím zkontrolujte.',
    convert: 'Převést',
    tookTooLong: 'Převod trval příliš dlouho a byl zastaven. PDF zůstal beze změny.',
    notLoaded: 'Část převodníku se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.',
  },
  nl: {
    busy: 'Er is al een export bezig. Wacht tot deze is voltooid.',
    failedAsWord: 'Exporteren als Word mislukt',
    failedAsExcel: 'Exporteren als Excel mislukt',
    failedAsPowerPoint: 'Exporteren als PowerPoint mislukt',
    failedAsText: 'Exporteren als Markdown / HTML mislukt',
    unsupportedLock:
      'Deze PDF gebruikt certificaatgebaseerde of anderszins niet-ondersteunde versleuteling en kan niet worden geconverteerd.',
    damaged: 'Het bestand is beschadigd of geen geldige PDF en kan niet worden geconverteerd.',
    scanned: 'Gescand document gedetecteerd',
    scannedDetail:
      "De pagina's zijn als afbeeldingen geëxporteerd om hun uiterlijk te behouden. Er kon geen bewerkbare tekst worden herkend.",
    scannedInPowerPoint:
      'Elke pagina is als afbeelding geëxporteerd; de tekst op de dia’s is niet bewerkbaar.',
    scannedInExcel:
      "Gescande pagina's kunnen niet naar cellen worden omgezet; het werkblad van elke pagina bevat een meldingsrij.",
    somePictures: "Sommige pagina's zijn als afbeeldingen geëxporteerd",
    somePicturesDetail:
      "Pagina's {pages} konden niet betrouwbaar worden gereconstrueerd en zijn als paginagrote afbeeldingen geëxporteerd.",
    someNotCells: "Sommige pagina's zijn niet naar cellen omgezet",
    someNotCellsDetail:
      "Pagina's {pages} konden niet naar cellen worden omgezet; hun werkbladen bevatten een meldingsrij.",
    missingInMarkdown: 'Een deel van de inhoud ontbreekt in de Markdown',
    nothingInMarkdown:
      'Er is geen bewerkbare tekst herkend, dus het Markdown-bestand bevat geen bruikbare inhoud.',
    missingPagesInMarkdown:
      "Pagina('s) {pages} konden niet betrouwbaar worden gereconstrueerd; Markdown kan geen afbeeldingen bevatten, dus hun inhoud ontbreekt.",
    recognized: 'Gescande pagina’s omgezet naar bewerkbare tekst',
    recognizedDetail:
      'Pagina(’s) {pages} waren scans; de tekst is hersteld met lokale OCR. Controleer het resultaat.',
    convert: 'Converteren',
    tookTooLong: 'De conversie duurde te lang en is gestopt. De pdf is ongewijzigd.',
    notLoaded:
      'Een deel van de converter kan niet worden geladen. Controleer de verbinding en probeer het opnieuw.',
  },
  ms: {
    busy: 'Eksport sedang berjalan. Sila tunggu sehingga selesai.',
    failedAsWord: 'Gagal mengeksport sebagai Word',
    failedAsExcel: 'Eksport sebagai Excel gagal',
    failedAsPowerPoint: 'Eksport sebagai PowerPoint gagal',
    failedAsText: 'Gagal mengeksport sebagai Markdown / HTML',
    unsupportedLock:
      'PDF ini menggunakan penyulitan berasaskan sijil atau penyulitan yang tidak disokong dan tidak boleh ditukar.',
    damaged: 'Fail rosak atau bukan PDF yang sah dan tidak dapat ditukar.',
    scanned: 'Dokumen imbasan dikesan',
    scannedDetail:
      'Halaman dieksport sebagai imej untuk mengekalkan rupanya. Tiada teks boleh edit yang dapat dikenali.',
    scannedInPowerPoint:
      'Setiap halaman dieksport sebagai imej; teks pada slaid tidak boleh diedit.',
    scannedInExcel:
      'Halaman imbasan tidak boleh ditukar kepada sel; helaian setiap halaman mengandungi baris makluman.',
    somePictures: 'Sesetengah halaman dieksport sebagai imej',
    somePicturesDetail:
      'Halaman {pages} tidak dapat dibina semula dengan pasti dan telah dieksport sebagai imej halaman penuh.',
    someNotCells: 'Sesetengah halaman tidak ditukar kepada sel',
    someNotCellsDetail:
      'Halaman {pages} tidak dapat ditukar kepada sel; helaiannya mengandungi baris makluman.',
    missingInMarkdown: 'Sebahagian kandungan tiada dalam Markdown',
    nothingInMarkdown:
      'Tiada teks boleh edit yang dapat dikenal pasti, jadi fail Markdown tidak mempunyai kandungan yang boleh digunakan.',
    missingPagesInMarkdown:
      'Halaman {pages} tidak dapat dibina semula dengan boleh dipercayai; Markdown tidak boleh memuatkan imej, jadi kandungannya tiada.',
    recognized: 'Halaman imbasan ditukar kepada teks boleh edit',
    recognizedDetail:
      'Halaman {pages} ialah imbasan; teksnya dipulihkan dengan OCR setempat. Sila semak hasilnya.',
    convert: 'Tukar',
    tookTooLong: 'Penukaran mengambil masa terlalu lama dan telah dihentikan. PDF tidak berubah.',
    notLoaded: 'Sebahagian penukar tidak dapat dimuatkan. Semak sambungan dan cuba lagi.',
  },
  he: {
    busy: 'ייצוא כבר מתבצע. יש להמתין לסיומו.',
    failedAsWord: 'הייצוא כ-Word נכשל',
    failedAsExcel: 'הייצוא כ-Excel נכשל',
    failedAsPowerPoint: 'הייצוא כ-PowerPoint נכשל',
    failedAsText: 'הייצוא כ-Markdown / HTML נכשל',
    unsupportedLock:
      'קובץ PDF זה משתמש בהצפנה מבוססת אישורים או בהצפנה שאינה נתמכת ולא ניתן להמירו.',
    damaged: 'הקובץ פגום או שאינו PDF תקין ולא ניתן להמירו.',
    scanned: 'זוהה מסמך סרוק',
    scannedDetail: 'העמודים יוצאו כתמונות כדי לשמר את המראה. לא ניתן היה לזהות טקסט הניתן לעריכה.',
    scannedInPowerPoint: 'כל עמוד יוצא כתמונה; הטקסט בשקופיות אינו ניתן לעריכה.',
    scannedInExcel: 'עמודים סרוקים אינם ניתנים להמרה לתאים; בגיליון של כל עמוד נוספה שורת הודעה.',
    somePictures: 'חלק מהעמודים יוצאו כתמונות',
    somePicturesDetail:
      'לא ניתן היה לשחזר באופן אמין את עמודים {pages}, והם יוצאו כתמונות של עמוד מלא.',
    someNotCells: 'חלק מהעמודים לא הומרו לתאים',
    someNotCellsDetail:
      'לא ניתן היה להמיר את העמודים {pages} לתאים; בגיליונות שלהם נוספה שורת הודעה.',
    missingInMarkdown: 'חלק מהתוכן חסר ב-Markdown',
    nothingInMarkdown: 'לא זוהה טקסט הניתן לעריכה, ולכן בקובץ ה-Markdown אין תוכן שימושי.',
    missingPagesInMarkdown:
      'לא ניתן היה לשחזר באופן אמין את עמוד(ים) {pages}; Markdown אינו יכול להכיל תמונות, ולכן תוכנם חסר.',
    recognized: 'עמודים סרוקים הומרו לטקסט הניתן לעריכה',
    recognizedDetail:
      'עמודים {pages} היו סריקות; הטקסט שוחזר באמצעות OCR מקומי. מומלץ להגיה את התוצאה.',
    convert: 'המרה',
    tookTooLong: 'ההמרה נמשכה זמן רב מדי והופסקה. קובץ ה-PDF לא השתנה.',
    notLoaded: 'לא ניתן לטעון חלק מהממיר. יש לבדוק את החיבור ולנסות שוב.',
  },
  hi: {
    busy: 'एक निर्यात पहले से चल रहा है। कृपया उसके पूरा होने की प्रतीक्षा करें।',
    failedAsWord: 'Word के रूप में निर्यात विफल रहा',
    failedAsExcel: 'Excel के रूप में निर्यात विफल रहा',
    failedAsPowerPoint: 'PowerPoint के रूप में निर्यात विफल रहा',
    failedAsText: 'Markdown / HTML के रूप में निर्यात विफल रहा',
    unsupportedLock:
      'यह PDF प्रमाणपत्र-आधारित या असमर्थित एन्क्रिप्शन का उपयोग करता है और इसे परिवर्तित नहीं किया जा सकता।',
    damaged: 'फ़ाइल क्षतिग्रस्त है या मान्य PDF नहीं है, इसलिए रूपांतरण नहीं हो सकता।',
    scanned: 'स्कैन किया गया दस्तावेज़ मिला',
    scannedDetail:
      'पृष्ठों का स्वरूप बनाए रखने के लिए उन्हें छवियों के रूप में निर्यात किया गया। संपादन योग्य टेक्स्ट को पहचाना नहीं जा सका।',
    scannedInPowerPoint:
      'प्रत्येक पृष्ठ छवि के रूप में निर्यात किया गया; स्लाइड का टेक्स्ट संपादन योग्य नहीं है।',
    scannedInExcel:
      'स्कैन किए गए पेज सेल में परिवर्तित नहीं किए जा सकते; प्रत्येक पेज की वर्कशीट में एक सूचना पंक्ति जोड़ी गई है।',
    somePictures: 'कुछ पृष्ठ छवियों के रूप में निर्यात किए गए',
    somePicturesDetail:
      'पृष्ठ {pages} का लेआउट विश्वसनीय रूप से पुनर्निर्मित नहीं हो सका, इसलिए उन्हें पूर्ण-पृष्ठ छवियों के रूप में निर्यात किया गया।',
    someNotCells: 'कुछ पेज सेल में परिवर्तित नहीं हुए',
    someNotCellsDetail:
      'पेज {pages} सेल में परिवर्तित नहीं किए जा सके; उनकी वर्कशीट में एक सूचना पंक्ति जोड़ी गई है।',
    missingInMarkdown: 'Markdown में कुछ सामग्री गायब है',
    nothingInMarkdown:
      'कोई संपादन योग्य पाठ पहचाना नहीं जा सका, इसलिए Markdown फ़ाइल में उपयोगी सामग्री नहीं है।',
    missingPagesInMarkdown:
      'पृष्ठ {pages} को विश्वसनीय रूप से पुनर्निर्मित नहीं किया जा सका; Markdown में छवियाँ नहीं रखी जा सकतीं, इसलिए उनकी सामग्री गायब है।',
    recognized: 'स्कैन किए गए पृष्ठ संपादन योग्य टेक्स्ट में बदले गए',
    recognizedDetail:
      'पृष्ठ {pages} स्कैन थे; स्थानीय OCR से टेक्स्ट पुनर्प्राप्त किया गया। कृपया परिणाम जाँचें।',
    convert: 'बदलें',
    tookTooLong:
      'बदलने में बहुत अधिक समय लगा, इसलिए इसे रोक दिया गया। PDF में कोई बदलाव नहीं हुआ है।',
    notLoaded: 'कन्वर्टर का एक हिस्सा लोड नहीं हो सका। कनेक्शन जाँचें और फिर से कोशिश करें।',
  },
  'zh-TW': {
    busy: '正在轉換中，請等待目前匯出完成。',
    failedAsWord: '匯出為 Word 失敗',
    failedAsExcel: '匯出為 Excel 失敗',
    failedAsPowerPoint: '匯出為 PPT 失敗',
    failedAsText: '匯出為 Markdown / HTML 失敗',
    unsupportedLock: '該檔案使用憑證加密或不支援的加密方式，無法轉換。',
    damaged: '檔案已損壞或不是有效的 PDF，無法轉換。',
    scanned: '偵測到掃描文件',
    scannedDetail: '本機轉換已將各頁以圖片方式保真匯出，未能辨識出可編輯的文字。',
    scannedInPowerPoint: '本機轉換已將各頁以圖片保真匯出，簡報中的文字無法編輯。',
    scannedInExcel: '掃描頁無法轉換為儲存格，對應工作表中已寫入提示列。',
    somePictures: '部分頁面已以圖片匯出',
    somePicturesDetail: '第 {pages} 頁的版面無法可靠重建，已以整頁圖片保真匯出。',
    someNotCells: '部分頁面未轉換為儲存格',
    someNotCellsDetail: '第 {pages} 頁無法轉換為儲存格，對應工作表中已寫入提示列。',
    missingInMarkdown: 'Markdown 中缺少部分內容',
    nothingInMarkdown: '未能辨識出可編輯的文字，Markdown 檔案沒有可用內容。',
    missingPagesInMarkdown: '第 {pages} 頁無法可靠重建，Markdown 不含圖片，該頁內容已缺失。',
    recognized: '掃描頁已轉換為可編輯文字',
    recognizedDetail: '第 {pages} 頁為掃描件，已透過本機 OCR 辨識為可編輯文字，建議校對辨識結果。',
    convert: '轉換',
    tookTooLong: '轉換時間過長，已停止。PDF 未受影響。',
    notLoaded: '無法載入轉換所需的程式檔案。請檢查網路連線後再試一次。',
  },
}
