import type { Page } from '@playwright/test'
import type { CellValue, SheetSnapshot, WorkbookSnapshot } from './differences.ts'
import type { Outcome } from './layout.ts'

const DEADLINE = 120_000
const IDLE_DEFAULT = 1500
const IDLE_LARGE = 2500

interface RawCell {
  v?: string | number | boolean | null
  t?: number | null
  f?: string | null
  si?: string | null
}

interface RawWorksheet {
  getRowCount(): number
  getColumnCount(): number
  getCell(row: number, column: number): RawCell | null | undefined
  getCellMatrix?(): { getMatrix(): Record<string, Record<string, RawCell | undefined>> }
}

interface RawSheet {
  getSheetName(): string
  getSheet(): RawWorksheet
  getRange(address: string): { activate(): void }
  setZoom?(ratio: number): void
  getZoom?(): number
  scrollToCell?(row: number, column: number): void
}

interface RawWorkbook {
  getId(): string
  getSheets(): RawSheet[]
  getActiveSheet(): RawSheet
  setActiveSheet(sheet: RawSheet): void
}

export interface SheetsWindow {
  __genofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): RawWorkbook | null | undefined
    }
  }
  __comparePreviousWorkbookId?: string
  __compareLongTasks?: [start: number, duration: number][]
}

export function installLongTaskObserver(): void {
  const target = window as unknown as SheetsWindow
  target.__compareLongTasks = []
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      target.__compareLongTasks!.push([entry.startTime, entry.duration])
  }).observe({ type: 'longtask', buffered: true })
}

function columnLetters(column: number): string {
  let letters = ''
  let n = column
  while (n >= 0) {
    letters = String.fromCharCode(65 + (n % 26)) + letters
    n = Math.floor(n / 26) - 1
  }
  return letters
}

async function workbookDigest(page: Page): Promise<{
  status: 'dialog' | 'loading' | 'ready'
  dialog?: string
  cells: number
  digest: string
  now: number
  lastLongTaskEnd: number
}> {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')
    if (dialog) {
      return {
        status: 'dialog' as const,
        dialog: dialog.innerText.replace(/\s+/g, ' ').trim(),
        cells: 0,
        digest: '',
        now: performance.now(),
        lastLongTaskEnd: 0,
      }
    }
    const win = window as unknown as SheetsWindow
    const workbook = win.__genofficeDebug?.univerAPI?.getActiveWorkbook()
    const previous = win.__comparePreviousWorkbookId || 'new-workbook'
    const sheets = workbook?.getSheets() ?? []
    if (!workbook || workbook.getId() === previous || !sheets.length) {
      return {
        status: 'loading' as const,
        cells: 0,
        digest: '',
        now: performance.now(),
        lastLongTaskEnd: 0,
      }
    }
    let hash = 2166136261
    const mix = (text: string) => {
      for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
      }
    }
    let cells = 0
    for (const sheet of sheets) {
      mix(sheet.getSheetName())
      const raw = sheet.getSheet()
      const matrix = raw.getCellMatrix?.().getMatrix()
      if (matrix) {
        const rows = Object.keys(matrix)
          .map(Number)
          .sort((a, b) => a - b)
        for (const r of rows) {
          const row = matrix[r]
          if (!row) continue
          const cols = Object.keys(row)
            .map(Number)
            .sort((a, b) => a - b)
          for (const c of cols) {
            const cell = row[c]
            if (!cell || (cell.v == null && !cell.f && !cell.si)) continue
            cells++
            mix(`${r}:${c}:${cell.v ?? ''}:${cell.t ?? ''}:${cell.f ?? ''}:${cell.si ?? ''};`)
          }
        }
      } else {
        for (let r = 0; r < raw.getRowCount(); r++) {
          for (let c = 0; c < raw.getColumnCount(); c++) {
            const cell = raw.getCell(r, c)
            if (!cell || (cell.v == null && !cell.f && !cell.si)) continue
            cells++
            mix(`${r}:${c}:${cell.v ?? ''}:${cell.t ?? ''}:${cell.f ?? ''}:${cell.si ?? ''};`)
          }
        }
      }
    }
    const longTasks = win.__compareLongTasks ?? []
    const lastLongTaskEnd = longTasks.reduce((max, [s, d]) => Math.max(max, s + d), 0)
    return {
      status: 'ready' as const,
      cells,
      digest: `${sheets.length}:${cells}:${hash >>> 0}`,
      now: performance.now(),
      lastLongTaskEnd,
    }
  })
}

export async function settleWorkbook(
  page: Page,
  since = 0,
  deadlineMs = DEADLINE,
): Promise<Outcome> {
  const deadline = Date.now() + deadlineMs
  let lastDigest = ''
  let stableSince = 0
  while (Date.now() < deadline) {
    const state = await workbookDigest(page)
    if (state.status === 'dialog') return { opened: false, shows: state.dialog! }
    if (state.status === 'ready') {
      const quietNeeded = state.cells > 50_000 ? IDLE_LARGE : IDLE_DEFAULT
      const idleFor = state.now - Math.max(state.lastLongTaskEnd, since)
      if (state.digest !== lastDigest) {
        lastDigest = state.digest
        stableSince = Date.now()
      } else if (idleFor >= quietNeeded && Date.now() - stableSince >= quietNeeded) {
        return { opened: true }
      }
    }
    await page.waitForTimeout(200)
  }
  throw new Error(lastDigest ? 'the workbook kept recalculating' : 'the workbook did not open')
}

export async function readWorkbook(page: Page): Promise<WorkbookSnapshot> {
  const sheets = await page.evaluate(() => {
    const workbook = (
      window as unknown as SheetsWindow
    ).__genofficeDebug?.univerAPI?.getActiveWorkbook()
    if (!workbook) throw new Error('workbook debug API is not available')
    const colName = (column: number) => {
      let letters = ''
      let n = column
      while (n >= 0) {
        letters = String.fromCharCode(65 + (n % 26)) + letters
        n = Math.floor(n / 26) - 1
      }
      return letters
    }
    return workbook.getSheets().map((sheet) => {
      const raw = sheet.getSheet()
      const cells: Record<string, CellValue> = {}
      const matrix = raw.getCellMatrix?.().getMatrix()
      if (matrix) {
        for (const rKey of Object.keys(matrix)) {
          const r = Number(rKey)
          const row = matrix[r]
          if (!row) continue
          for (const cKey of Object.keys(row)) {
            const c = Number(cKey)
            const cell = row[c]
            if (!cell || (cell.v == null && !cell.f && !cell.si)) continue
            cells[`${colName(c)}${r + 1}`] = {
              value: cell.v ?? null,
              type: cell.t ?? null,
              formula: cell.f ?? null,
              sharedId: cell.si ?? null,
            }
          }
        }
      } else {
        for (let r = 0; r < raw.getRowCount(); r++) {
          for (let c = 0; c < raw.getColumnCount(); c++) {
            const cell = raw.getCell(r, c)
            if (!cell || (cell.v == null && !cell.f && !cell.si)) continue
            cells[`${colName(c)}${r + 1}`] = {
              value: cell.v ?? null,
              type: cell.t ?? null,
              formula: cell.f ?? null,
              sharedId: cell.si ?? null,
            }
          }
        }
      }
      return { name: sheet.getSheetName(), cells } satisfies SheetSnapshot
    })
  })
  return { sheets }
}

export function workbookCellCount(snapshot: WorkbookSnapshot): number {
  return snapshot.sheets.reduce((sum, sheet) => sum + Object.keys(sheet.cells).length, 0)
}

export async function workbookPictures(page: Page): Promise<Buffer[]> {
  const cdp = await page.context().newCDPSession(page)
  const count = await page.evaluate(
    () =>
      (window as unknown as SheetsWindow).__genofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        ?.getSheets().length ?? 0,
  )
  const pictures: Buffer[] = []
  for (let index = 0; index < count; index++) {
    await page.evaluate(async (sheetIndex) => {
      const workbook = (
        window as unknown as SheetsWindow
      ).__genofficeDebug!.univerAPI!.getActiveWorkbook()!
      const sheet = workbook.getSheets()[sheetIndex]!
      workbook.setActiveSheet(sheet)
      sheet.setZoom?.(1)
      sheet.scrollToCell?.(0, 0)
      sheet.getRange('A1').activate()
      await new Promise((painted) =>
        requestAnimationFrame(() => requestAnimationFrame(() => painted(0))),
      )
    }, index)
    await page.waitForTimeout(250)
    const clip = await page.evaluate(() => {
      const area = document.querySelector<HTMLElement>('section.workbook-area')!
      const rect = area.getBoundingClientRect()
      return {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      }
    })
    const { data } = await cdp.send('Page.captureScreenshot', { clip: { ...clip, scale: 1 } })
    pictures.push(Buffer.from(data, 'base64'))
  }
  await page.evaluate(() => {
    const workbook = (
      window as unknown as SheetsWindow
    ).__genofficeDebug?.univerAPI?.getActiveWorkbook()
    const first = workbook?.getSheets()[0]
    if (first) {
      workbook!.setActiveSheet(first)
      first.scrollToCell?.(0, 0)
      first.getRange('A1').activate()
    }
  })
  return pictures
}

export function pickWorkbookEdit(snapshot: WorkbookSnapshot): { address: string; text: string } {
  const first = snapshot.sheets[0]
  if (first) {
    const entries = Object.entries(first.cells)
    for (const [address, cell] of entries) {
      if (cell.formula == null && cell.sharedId == null && typeof cell.value === 'number')
        return { address, text: String(cell.value + 1) }
    }
    for (const [address, cell] of entries) {
      if (cell.formula == null && cell.sharedId == null && typeof cell.value === 'string')
        return { address, text: `${cell.value} compared 비교` }
    }
  }
  return { address: `${columnLetters(0)}1`, text: 'compared 비교' }
}

export async function editWorkbook(page: Page, snapshot: WorkbookSnapshot): Promise<void> {
  const { address, text } = pickWorkbookEdit(snapshot)
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 260, y: 160 } })
  await page.evaluate((target) => {
    const workbook = (
      window as unknown as SheetsWindow
    ).__genofficeDebug!.univerAPI!.getActiveWorkbook()!
    const sheet = workbook.getSheets()[0]!
    workbook.setActiveSheet(sheet)
    sheet.getRange(target).activate()
  }, address)
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  const mark = await page.evaluate(() => performance.now())
  await settleWorkbook(page, mark)
}
