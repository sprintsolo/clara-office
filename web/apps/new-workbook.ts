/** A new workbook, made the way GenOffice's shell makes one (`newSheetTab`). */
import { getUiLang, type Lang } from '@genoffice/i18n'
import { blankXlsxBuffer } from '@genoffice/xlsx-gateway/gateway/csv-import-xlsx'
import { markSheetsUnsavedNew } from '../../apps/sheets/src/main/sheets-main'
import { makeDirs } from '../runtime/fs-tree'
import { placeFile } from '../runtime/node/fs'

const UNTITLED: Record<Lang, string> = {
  zh: '未命名表格',
  en: 'Untitled Spreadsheet',
  vi: 'Bảng tính chưa có tiêu đề',
  tr: 'Adsız Elektronik Tablo',
  hu: 'Névtelen táblázat',
  ja: '無題のスプレッドシート',
  ko: '제목 없는 스프레드시트',
  fr: 'Feuille de calcul sans titre',
  de: 'Unbenannte Tabelle',
  es: 'Hoja de cálculo sin título',
  th: 'สเปรดชีตไม่มีชื่อ',
  id: 'Spreadsheet tanpa judul',
  ru: 'Таблица без названия',
  ar: 'جدول بيانات بلا عنوان',
  pt: 'Planilha sem título',
  it: 'Foglio di calcolo senza titolo',
  pl: 'Arkusz bez tytułu',
  cs: 'Sešit bez názvu',
  nl: 'Naamloze spreadsheet',
  ms: 'Hamparan tanpa tajuk',
  he: 'גיליון אלקטרוני ללא שם',
  hi: 'शीर्षकहीन स्प्रेडशीट',
  'zh-TW': '未命名試算表',
}

const untitled = () => `${UNTITLED[getUiLang()]}.xlsx`

/** GenOffice opens a workbook without a name again after every AutoSave, and loses what is typed at that moment. */
export async function newWorkbookWithName(folder: string): Promise<string> {
  const path = `${folder}/${untitled()}`
  makeDirs(folder)
  placeFile(path, await blankXlsxBuffer())
  return path
}

/** Writes the blank workbook the engine edits. Its first save asks for a name. */
export async function newWorkbook(saveFolder: string): Promise<string> {
  const folder = `/tmp/genoffice-imports/${crypto.randomUUID()}`
  const name = untitled()
  makeDirs(folder)
  placeFile(`${folder}/${name}`, await blankXlsxBuffer())
  markSheetsUnsavedNew(`${folder}/${name}`, `${saveFolder}/${name}`, folder)
  return `${folder}/${name}`
}
