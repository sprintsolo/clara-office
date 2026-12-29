import type { Page } from '@playwright/test'
import type { DialogObservation } from './types.ts'

export interface SheetsDialogUseContext {
  page: Page
  kind: string
  isBrowser: boolean
}

const MODAL_SELECTOR =
  '.dialog-backdrop:visible [role="dialog"]:not(.tool-window), [role="dialog"]:not(.tool-window):visible, dialog.co-dialog[open], .univer-dialog:visible'

async function readVisibleDialog(page: Page): Promise<{ title: string; buttons: string[] }> {
  return page.evaluate(() => {
    const modals = [
      ...document.querySelectorAll<HTMLElement>(
        '.dialog-backdrop [role="dialog"]:not(.tool-window), [role="dialog"]:not(.tool-window), dialog.co-dialog[open], .univer-dialog',
      ),
    ].filter((el) => el.getClientRects().length > 0)
    const modal = modals.at(-1)
    if (!modal) return { title: '', buttons: [] }
    const heading =
      modal.querySelector('header, h1, h2, h3, .dialog-title, .modal-title')?.textContent?.trim() ||
      modal.getAttribute('aria-label') ||
      ''
    const buttons = [...modal.querySelectorAll<HTMLElement>('button')]
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => b.textContent?.trim() || b.getAttribute('aria-label') || '')
      .filter(Boolean)
    return { title: heading, buttons }
  })
}

async function waitClosed(page: Page, selector = MODAL_SELECTOR): Promise<boolean> {
  try {
    await page.locator(selector).first().waitFor({ state: 'hidden', timeout: 4000 })
    return true
  } catch {
    return (await page.locator(selector).count()) === 0
  }
}

async function clickPrimary(page: Page, preferred?: RegExp, allowClose = false): Promise<string> {
  const modal = page.locator(MODAL_SELECTOR).last()
  if ((await modal.count()) === 0) return ''
  const actions = modal.locator('.dialog-actions, .modal-actions, footer')
  if (preferred) {
    const inActions = actions.getByRole('button', { name: preferred }).first()
    if ((await inActions.count()) > 0 && (await inActions.isEnabled())) {
      const text = (await inActions.innerText()).trim()
      await inActions.click({ timeout: 2500 }).catch(() => {})
      return text
    }
    const inModal = modal.getByRole('button', { name: preferred }).first()
    if ((await inModal.count()) > 0 && (await inModal.isEnabled())) {
      const text = (await inModal.innerText()).trim()
      await inModal.click({ timeout: 2500 }).catch(() => {})
      return text
    }
  }
  const primary = modal
    .locator(
      '.dialog-actions button.primary:visible, .dialog-actions button.primary-action:visible, button.primary:visible, button.primary-action:visible, button.btn-primary:visible, button[type="submit"]:visible',
    )
    .last()
  if ((await primary.count()) > 0 && (await primary.isEnabled())) {
    const text = (await primary.innerText()).trim()
    await primary.click({ timeout: 2500 }).catch(() => {})
    return text
  }
  const re = allowClose
    ? /^(OK|Go|Go To|Apply|Insert|Create|Save|Add|Run|Protect|Unprotect|Print|Replace|Yes|Confirm|Done|Close)$/i
    : /^(OK|Go|Go To|Apply|Insert|Create|Save|Add|Run|Protect|Unprotect|Print|Replace|Yes|Confirm|Done)$/i
  const fallback = modal.getByRole('button', { name: re }).last()
  if ((await fallback.count()) > 0 && (await fallback.isEnabled())) {
    const text = (await fallback.innerText()).trim()
    await fallback.click({ timeout: 2500 }).catch(() => {})
    return text
  }
  return ''
}

export async function useOpenSheetsDialog(ctx: SheetsDialogUseContext): Promise<DialogObservation> {
  const { page, kind } = ctx
  await page.waitForTimeout(200)

  if (kind === 'co-csv') {
    const coDialog = page.locator('dialog.co-dialog[open]')
    if ((await coDialog.count()) > 0) {
      const info = await readVisibleDialog(page)
      // Step 1: formula-loss warning -> click Export/Save as CSV (not Keep .xlsx)
      const csvBtn = coDialog.getByRole('button', { name: /CSV|Continue/i }).first()
      let action = ''
      if ((await csvBtn.count()) > 0 && (await csvBtn.isEnabled())) {
        const text = (await csvBtn.innerText()).trim()
        await csvBtn.click()
        action = `clicked ${text}`
        await page.waitForTimeout(250)
      }
      // Step 2: browser Save As modal
      if ((await coDialog.count()) > 0) {
        const saveBtn = await clickPrimary(page, /^(Save|OK|Export)$/i)
        action = saveBtn ? `${action ? `${action} -> ` : ''}clicked ${saveBtn}` : action
      }
      const closed = await waitClosed(page, 'dialog.co-dialog[open]')
      return {
        opened: true,
        kind: 'modal',
        title: info.title || 'Save as',
        buttons: info.buttons,
        usedAction: action || 'submitted',
        closedAfterUse: closed,
        cancelled: !action,
      }
    }
    return {
      opened: false,
      kind: 'none',
      title: '',
      buttons: [],
      usedAction: '',
      closedAfterUse: true,
    }
  }

  if (kind === 'co-save') {
    const coDialog = page.locator('dialog.co-dialog[open]')
    if ((await coDialog.count()) > 0) {
      const info = await readVisibleDialog(page)
      const btn = await clickPrimary(page, /^(Save|OK|Export)$/i)
      const closed = await waitClosed(page, 'dialog.co-dialog[open]')
      return {
        opened: true,
        kind: 'modal',
        title: info.title || 'Save as',
        buttons: info.buttons,
        usedAction: btn ? `clicked ${btn}` : 'submitted default',
        closedAfterUse: closed,
        cancelled: !btn,
      }
    }
    return {
      opened: false,
      kind: 'none',
      title: '',
      buttons: [],
      usedAction: '',
      closedAfterUse: true,
    }
  }

  if (kind === 'find' || kind === 'replace') {
    const panel = page.locator('.find-replace-panel:visible, [data-find-replace]:visible').first()
    if ((await panel.count()) > 0) {
      const inputs = panel.locator('input[type="text"], input:not([type])')
      if ((await inputs.count()) > 0) {
        await inputs.first().fill('East')
        await inputs.first().press('Enter')
        await page.waitForTimeout(150)
      }
      if (kind === 'replace' && (await inputs.count()) >= 2) {
        await inputs.nth(1).fill('EastSide')
        const repBtn = panel.getByRole('button', { name: /^Replace$/i }).first()
        if ((await repBtn.count()) > 0 && (await repBtn.isEnabled())) {
          await repBtn.click()
          await page.waitForTimeout(150)
        }
      }
      return {
        opened: true,
        kind: 'pane',
        title: kind === 'replace' ? 'Find and Replace' : 'Find',
        buttons: ['Find', 'Replace'],
        usedAction: kind === 'replace' ? 'filled Find/Replace & clicked Replace' : 'searched East',
        closedAfterUse: false,
      }
    }
  }

  if (kind === 'cf-open' || kind === 'dv-open') {
    const side = page
      .locator('.univer-sidebar:visible, [data-u-comp="sidebar"]:visible, aside:visible')
      .last()
    if ((await side.count()) > 0) {
      const title =
        (
          await side
            .locator('header, h2, h3')
            .first()
            .innerText()
            .catch(() => '')
        ).trim() || (kind === 'cf-open' ? 'Conditional Formatting' : 'Data Validation')
      const addIcon = side
        .locator(
          'a:has(svg.univerjs-icon-increase-icon), button:has(svg.univerjs-icon-increase-icon)',
        )
        .first()
      const addTextBtn = side
        .locator('button:visible')
        .filter({ hasText: /Add|New|Rule/i })
        .first()
      const addTarget = (await addIcon.count()) > 0 ? addIcon : addTextBtn
      let action: string
      let cancelled = true
      if ((await addTarget.count()) > 0) {
        await addTarget.click().catch(() => {})
        await page.waitForTimeout(300)
        if (kind === 'cf-open') {
          const valInput = side
            .locator('input:not([type="checkbox"]):not([type="radio"]):visible')
            .last()
          if ((await valInput.count()) > 0) {
            await valInput.fill('100').catch(() => {})
            await page.waitForTimeout(100)
          }
        }
        const confirmBtn = side
          .locator('button:visible')
          .filter({ hasText: /^(Submit|Confirm|OK|Save|Done)$/i })
          .last()
        if ((await confirmBtn.count()) > 0 && (await confirmBtn.isEnabled())) {
          await confirmBtn.click().catch(() => {})
          await page.waitForTimeout(200)
          action = 'added rule & confirmed'
          cancelled = false
        } else {
          action = 'clicked Add Rule without Confirm'
        }
      } else {
        action = 'missing Add Rule button'
      }
      return {
        opened: true,
        kind: 'pane',
        title,
        buttons: [],
        usedAction: action,
        closedAfterUse: false,
        ...(cancelled ? { cancelled: true } : {}),
      }
    }
  }

  const modal = page.locator(MODAL_SELECTOR).last()
  try {
    await modal.waitFor({ state: 'visible', timeout: 3000 })
  } catch {
    return {
      opened: false,
      kind: 'none',
      title: '',
      buttons: [],
      usedAction: '',
      closedAfterUse: true,
    }
  }

  const info = await readVisibleDialog(page)
  let usedAction: string
  let cancelled = false

  switch (kind) {
    case 'format-cells': {
      // Pick Number format or toggle Bold in Font tab, then OK
      const fontTab = modal.getByRole('tab', { name: /Font/i }).first()
      if ((await fontTab.count()) > 0) {
        await fontTab.click().catch(() => {})
        await page.waitForTimeout(80)
        const boldOpt = modal.getByRole('option', { name: /^Bold$/i }).first()
        if ((await boldOpt.count()) > 0) await boldOpt.click().catch(() => {})
      } else {
        const numberOpt = modal.getByRole('option', { name: /Number|Currency/i }).first()
        if ((await numberOpt.count()) > 0) await numberOpt.click().catch(() => {})
      }
      const btn = await clickPrimary(page, /^(OK|Apply)$/i)
      usedAction = btn ? `selected Bold & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'row-height':
    case 'col-width': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) {
        await input.fill(kind === 'row-height' ? '36' : '22')
      }
      const btn = await clickPrimary(page, /^(OK|Apply)$/i)
      usedAction = btn
        ? `entered ${kind === 'row-height' ? '36' : '22'} & clicked ${btn}`
        : 'missing OK'
      cancelled = !btn
      break
    }

    case 'link': {
      const inputs = modal.locator('input[type="text"], input[type="url"], input:not([type])')
      if ((await inputs.count()) > 0) {
        await inputs.first().fill('https://example.com')
      }
      const btn = await clickPrimary(page, /^(OK|Insert|Apply|Save)$/i)
      usedAction = btn ? `entered URL & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'fill-series': {
      const stepInput = modal.locator('input[type="number"], input[type="text"]').first()
      if ((await stepInput.count()) > 0) await stepInput.fill('5').catch(() => {})
      const btn = await clickPrimary(page, /^(OK|Apply)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'advanced-filter': {
      const textInput = modal.locator('input[type="text"], input:not([type])').first()
      if ((await textInput.count()) > 0) await textInput.fill('East').catch(() => {})
      const btn = await clickPrimary(page, /^(OK|Apply|Filter)$/i)
      usedAction = btn ? `filtered East & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'sort-warning': {
      const btn = await clickPrimary(page, /^(OK|Sort|Continue|Expand)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'sort-custom': {
      if (/Sort Warning/i.test(info.title)) {
        const warnBtn = await clickPrimary(page, /^(OK|Sort)$/i)
        await page.waitForTimeout(250)
        const sortBtn = await clickPrimary(page, /^(OK|Apply|Sort)$/i)
        usedAction =
          warnBtn && sortBtn
            ? `confirmed warning (${warnBtn}) & clicked ${sortBtn}`
            : sortBtn
              ? `clicked ${sortBtn}`
              : 'missing Sort button'
        cancelled = !sortBtn
        break
      }
      const btn = await clickPrimary(page, /^(OK|Apply|Create|Sort|Insert|Delete|Remove)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing primary button'
      cancelled = !btn
      break
    }

    case 'remove-duplicates':
    case 'table-create':
    case 'insert-cells':
    case 'delete-cells':
    case 'subtotal': {
      const btn = await clickPrimary(page, /^(OK|Apply|Create|Sort|Insert|Delete|Remove)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing primary button'
      cancelled = !btn
      break
    }

    case 'pivot-create': {
      const targetInput = modal.locator('input:not([readonly])').first()
      if ((await targetInput.count()) > 0) {
        await targetInput.fill('H1')
        await page.waitForTimeout(80)
      }
      const btn = await clickPrimary(page, /^(Create|OK|Apply)$/i)
      usedAction = btn ? `set target H1 & clicked ${btn}` : 'missing Create button'
      cancelled = !btn
      break
    }

    case 'table-resize': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) await input.fill('A1:D6')
      const btn = await clickPrimary(page, /^(OK|Resize|Apply)$/i)
      usedAction = btn ? `entered A1:D6 & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'name-manager': {
      const inputs = modal.locator('input')
      if ((await inputs.count()) >= 2) {
        await inputs.nth(0).fill('ParityName')
        await inputs.nth(1).fill('=Data!$B$2')
        await page.waitForTimeout(100)
        const addBtn = modal.getByRole('button', { name: /^(Add|OK|Save|Create)$/i }).first()
        const okBtn =
          (await addBtn.count()) > 0 && (await addBtn.isEnabled())
            ? await (async () => {
                const txt = (await addBtn.innerText()).trim()
                await addBtn.click()
                return txt
              })()
            : ''
        await page.waitForTimeout(150)
        const closeBtn = await clickPrimary(page, /^(Close|Done)$/i, true)
        usedAction = okBtn
          ? `added ParityName (${okBtn}, ${closeBtn || 'closed'})`
          : 'failed to add'
        cancelled = !okBtn
      } else {
        const closeBtn = await clickPrimary(page, /^(Close|OK|Done)$/i, true)
        usedAction = closeBtn ? `clicked ${closeBtn}` : 'missing Close'
        cancelled = !closeBtn
      }
      break
    }

    case 'insert-function': {
      const item = modal
        .locator('button.fn-item, li button, [role="option"]')
        .filter({ hasText: /SUM|ABS|AVERAGE/i })
        .first()
      if ((await item.count()) > 0) await item.click().catch(() => {})
      const okBtn = await clickPrimary(page, /^(OK|Insert|Next)$/i)
      await page.waitForTimeout(150)
      // If Function Arguments card opened, fill first arg and click OK
      const secondModal = page.locator(MODAL_SELECTOR).last()
      if ((await secondModal.count()) > 0) {
        const argInput = secondModal.locator('input').first()
        if ((await argInput.count()) > 0) await argInput.fill('B2:B5').catch(() => {})
        await clickPrimary(page, /^(OK|Insert|Apply)$/i)
      }
      usedAction = okBtn ? `picked function & clicked ${okBtn}` : 'missing OK'
      cancelled = !okBtn
      break
    }

    case 'goal-seek': {
      const inputs = modal.locator('input')
      const count = await inputs.count()
      if (count >= 3) {
        await inputs.nth(0).fill('D2')
        await inputs.nth(1).fill('2000')
        await inputs.nth(2).fill('C2')
      }
      const btn = await clickPrimary(page, /^(Solve|OK|Run|Apply)$/i)
      if (btn) {
        await modal
          .locator('.dialog-note')
          .filter({ hasText: /Found a solution|No solution/i })
          .first()
          .waitFor({ state: 'visible', timeout: 8000 })
          .catch(() => {})
        await page.waitForTimeout(150)
        const closeBtn = await clickPrimary(page, /^(Close|OK|Keep)$/i, true)
        usedAction = closeBtn
          ? `solved D2=2000 by changing C2 (${btn} -> ${closeBtn})`
          : `solved without Close (${btn})`
        cancelled = !closeBtn
      } else {
        usedAction = 'missing Solve'
        cancelled = true
      }
      break
    }

    case 'data-table': {
      const inputs = modal.locator('input')
      if ((await inputs.count()) >= 3) {
        await inputs.nth(2).fill('C2')
      }
      const btn = await clickPrimary(page, /^(OK|Apply|Create)$/i)
      if (btn) {
        await modal
          .locator('button.primary-action:not([disabled])')
          .waitFor({ state: 'visible', timeout: 8000 })
          .catch(() => {})
        await page.waitForTimeout(150)
        const closeBtn = await clickPrimary(page, /^(Close|Done)$/i, true)
        usedAction = closeBtn
          ? `column input C2 (${btn} -> ${closeBtn})`
          : `applied without Close (${btn})`
        cancelled = !closeBtn
      } else {
        usedAction = 'missing OK'
        cancelled = true
      }
      break
    }

    case 'consolidate': {
      const refInput = modal.locator('input[type="text"], input:not([type])').first()
      if ((await refInput.count()) > 0) {
        await refInput.fill('Data!B2:C5').catch(() => {})
        await page.waitForTimeout(80)
      }
      const addBtn = modal.getByRole('button', { name: /^Add$/i }).first()
      if ((await addBtn.count()) > 0 && (await addBtn.isEnabled())) {
        await addBtn.click().catch(() => {})
        await page.waitForTimeout(100)
      }
      const btn = await clickPrimary(page, /^(OK|Consolidate|Apply)$/i)
      usedAction = btn ? `added Data!B2:C5 & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'goto': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) await input.fill('D4')
      const btn = await clickPrimary(page, /^(Go|OK|Go To)$/i)
      usedAction = btn ? `entered D4 & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'header-footer': {
      const inputs = modal.locator('input[type="text"], textarea')
      if ((await inputs.count()) > 0) await inputs.first().fill('Parity Header')
      const btn = await clickPrimary(page, /^(OK|Apply|Save)$/i)
      usedAction = btn ? `set header & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'allow-edit-ranges': {
      const inputs = modal.locator('input[type="text"], input:not([type])')
      if ((await inputs.count()) >= 2) {
        await inputs.nth(0).fill('EditableRange')
        await inputs.nth(1).fill('B2:B5')
        await page.waitForTimeout(80)
        const addBtn = modal.getByRole('button', { name: /^Add$/i }).first()
        if ((await addBtn.count()) > 0 && (await addBtn.isEnabled())) {
          await addBtn.click().catch(() => {})
          await page.waitForTimeout(100)
        }
      }
      const okBtn = await clickPrimary(page, /^(OK|Apply|Save|Done)$/i)
      usedAction = okBtn ? `added range & clicked ${okBtn}` : 'missing OK'
      cancelled = !okBtn
      break
    }

    case 'protect-sheet':
    case 'unprotect-sheet':
    case 'workbook-protect': {
      const btn = await clickPrimary(page, /^(OK|Protect|Unprotect|Lock|Unlock|Apply)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'symbol': {
      const glyph = modal.locator('.symbol-grid button').first()
      if ((await glyph.count()) > 0) {
        await glyph.click()
        await page.waitForTimeout(120)
        const closeBtn = await clickPrimary(page, /^(Close|Done)$/i, true)
        usedAction = closeBtn ? `inserted symbol & clicked ${closeBtn}` : 'inserted symbol'
        cancelled = !closeBtn
      } else {
        usedAction = 'missing symbol glyph'
        cancelled = true
      }
      break
    }

    case 'icons': {
      const iconBtn = modal.locator('.icons-grid button:not([disabled])').first()
      if ((await iconBtn.count()) > 0) {
        await iconBtn.click()
        await page.waitForTimeout(300)
        usedAction = 'picked icon'
      } else {
        usedAction = 'missing icon button'
        cancelled = true
      }
      break
    }

    case 'equation': {
      const preset = modal.locator('.equation-presets button, button.eq-preset').first()
      if ((await preset.count()) > 0) {
        await preset.click().catch(() => {})
      } else {
        const input = modal.locator('textarea, input').first()
        if ((await input.count()) > 0) await input.fill('x^2 + y^2 = r^2')
      }
      const btn = await clickPrimary(page, /^(Insert|OK)$/i)
      usedAction = btn ? `inserted equation (${btn})` : 'missing Insert'
      cancelled = !btn
      break
    }

    case 'recommended-charts': {
      const firstRec = modal.locator('.recommended-charts-grid button').first()
      if ((await firstRec.count()) > 0) {
        await firstRec.click()
        await page.waitForTimeout(200)
        usedAction = 'picked recommended chart'
      } else {
        usedAction = 'missing recommended chart option'
        cancelled = true
      }
      break
    }

    case 'slicer-picker':
    case 'timeline-picker': {
      const fieldBtn = modal
        .locator('button:visible')
        .filter({ hasNotText: /^(Cancel|Close)$/i })
        .first()
      if ((await fieldBtn.count()) > 0) {
        const label = (await fieldBtn.innerText()).trim()
        await fieldBtn.click().catch(() => {})
        usedAction = `picked ${label}`
      } else {
        const btn = await clickPrimary(page, /^(OK|Insert|Add)$/i)
        usedAction = btn ? `clicked ${btn}` : 'no field button'
        cancelled = !btn
      }
      break
    }

    case 'zoom': {
      const radio125 = modal.locator('input[type="radio"][value="125"], label', {
        hasText: /125|200|75/,
      })
      if ((await radio125.count()) > 0) {
        await radio125
          .first()
          .click()
          .catch(() => {})
      } else {
        const customInput = modal.locator('input[type="number"]').first()
        if ((await customInput.count()) > 0) await customInput.fill('125')
      }
      const btn = await clickPrimary(page, /^(OK|Apply)$/i)
      usedAction = btn ? `selected zoom & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'print': {
      const printerSelect = modal.locator('select').first()
      if (!ctx.isBrowser && (await printerSelect.count()) > 0) {
        const hasEmpty = await printerSelect.locator('option[value=""]').count()
        if (hasEmpty > 0) await printerSelect.selectOption('').catch(() => {})
      }
      const printBtn = modal.getByRole('button', { name: /^Print$/i }).first()
      await page.waitForTimeout(300)
      if ((await printBtn.count()) > 0 && (await printBtn.isEnabled())) {
        await printBtn.click()
        await page.waitForTimeout(300)
        usedAction = 'clicked Print'
      } else {
        usedAction = 'Print button disabled'
        cancelled = true
      }
      if ((await page.locator(MODAL_SELECTOR).count()) > 0) {
        await clickPrimary(page, /^(Close|Cancel)$/i, true)
      }
      break
    }

    case 'spelling': {
      await page
        .waitForFunction(
          () => {
            const spell = (window as { nativeSpell?: { isWordMisspelled(w: string): boolean } })
              .nativeSpell
            return Boolean(spell?.isWordMisspelled('mispelled'))
          },
          undefined,
          { timeout: 5000 },
        )
        .catch(() => {})
      let findingRow = modal.locator('.fr-results tbody tr').first()
      if ((await findingRow.count()) === 0) {
        const recheckBtn = modal.getByRole('button', { name: /^Recheck$/i }).first()
        if ((await recheckBtn.count()) > 0) {
          await recheckBtn.click()
          await page.waitForTimeout(250)
        }
        findingRow = modal.locator('.fr-results tbody tr').first()
      }
      if ((await findingRow.count()) > 0) {
        await findingRow.click()
        await page.waitForTimeout(150)
        const suggestionBtn = modal.locator('.spell-suggestions button.spell-suggestion').first()
        if ((await suggestionBtn.count()) > 0) {
          await suggestionBtn.click()
          await page.waitForTimeout(200)
          const closeBtn = await clickPrimary(page, /^Close$/i, true)
          usedAction = closeBtn ? `applied suggestion & clicked ${closeBtn}` : 'applied suggestion'
          cancelled = !closeBtn
        } else {
          const ignoreBtn = modal.locator('.spell-actions button').first()
          if ((await ignoreBtn.count()) > 0) {
            const label = (await ignoreBtn.innerText()).trim()
            await ignoreBtn.click()
            await page.waitForTimeout(150)
            const closeBtn = await clickPrimary(page, /^Close$/i, true)
            usedAction = closeBtn ? `clicked ${label} & ${closeBtn}` : `clicked ${label}`
            cancelled = !closeBtn
          } else {
            usedAction = 'no suggestion or ignore button'
            cancelled = true
          }
        }
      } else {
        usedAction = 'no spelling findings'
        cancelled = true
      }
      break
    }

    case 'redact': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) await input.fill('Private Cell')
      const btn = await clickPrimary(page, /^(Hide|OK|Confirm|Save)$/i)
      usedAction = btn ? `entered label & clicked ${btn}` : 'missing confirm'
      cancelled = !btn
      break
    }

    case 'chart-text': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) await input.fill('Parity Title')
      const btn = await clickPrimary(page, /^(OK|Apply|Save)$/i)
      usedAction = btn ? `entered Parity Title & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'visual-alt-text': {
      const input = modal.locator('textarea, input').first()
      if ((await input.count()) > 0) await input.fill('Updated Alt Text')
      const btn = await clickPrimary(page, /^(OK|Save|Apply)$/i)
      usedAction = btn ? `entered alt text & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'visual-size': {
      const input = modal.locator('input[type="number"], input').first()
      if ((await input.count()) > 0) await input.fill('180')
      const btn = await clickPrimary(page, /^(OK|Save|Apply)$/i)
      usedAction = btn ? `entered 180 & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'visual-hyperlink': {
      const input = modal.locator('input').first()
      if ((await input.count()) > 0) await input.fill('https://example.org')
      const btn = await clickPrimary(page, /^(OK|Save|Apply)$/i)
      usedAction = btn ? `entered URL & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'sheet-tab-move': {
      const copyCheck = modal.locator('input[type="checkbox"]').first()
      if ((await copyCheck.count()) > 0) await copyCheck.click().catch(() => {})
      const btn = await clickPrimary(page, /^(OK|Move|Copy)$/i)
      usedAction = btn ? `checked Copy & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'sheet-tab-insert':
    case 'sheet-tab-unhide': {
      const btn = await clickPrimary(page, /^(OK|Insert|Unhide)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    case 'readonly': {
      const btn = await clickPrimary(page, /^(Close|OK|Done)$/i, true)
      usedAction = btn ? `inspected & clicked ${btn}` : 'inspected'
      break
    }

    case 'paste-special': {
      const valRadio = modal.locator('label', { hasText: /Values/i }).first()
      if ((await valRadio.count()) > 0) await valRadio.click().catch(() => {})
      const btn = await clickPrimary(page, /^(OK|Paste|Apply)$/i)
      usedAction = btn ? `selected Values & clicked ${btn}` : 'missing OK'
      cancelled = !btn
      break
    }

    default: {
      const btn = await clickPrimary(page, undefined, false)
      usedAction = btn ? `clicked ${btn}` : 'no submit button'
      cancelled = !btn
      break
    }
  }

  const closedAfterUse = await waitClosed(page)
  if (!closedAfterUse) {
    await page.keyboard.press('Escape').catch(() => {})
    await page.waitForTimeout(100)
  }

  return {
    opened: true,
    kind: 'modal',
    title: info.title,
    buttons: info.buttons,
    usedAction,
    closedAfterUse,
    ...(cancelled ? { cancelled: true } : {}),
  }
}
