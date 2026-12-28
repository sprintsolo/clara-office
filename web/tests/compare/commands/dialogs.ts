import type { Page } from '@playwright/test'
import type { DialogObservation } from './types.ts'

export interface DialogUseContext {
  page: Page
  kind: string
  nativeFilePath?: string
  isBrowser: boolean
}

const DISMISS_BUTTON_RE = /^(Cancel|Close|Dismiss|×|✕)$/i

async function clickPrimaryButton(
  page: Page,
  preferred?: RegExp,
  allowClose = false,
): Promise<string> {
  const modal = page
    .locator('.modal:visible, [role="dialog"]:visible, dialog.co-dialog[open]')
    .last()
  const actions = modal.locator('.modal-actions, footer')
  if (preferred) {
    const inActions = actions.getByRole('button', { name: preferred }).first()
    if ((await inActions.count()) > 0 && (await inActions.isEnabled())) {
      const text = (await inActions.innerText()).trim()
      await inActions.click({ timeout: 2500 }).catch(() => {})
      return text
    }
    const match = modal.getByRole('button', { name: preferred }).first()
    if ((await match.count()) > 0 && (await match.isEnabled())) {
      const text = (await match.innerText()).trim()
      await match.click({ timeout: 2500 }).catch(() => {})
      return text
    }
  }
  const actionPrimary = actions
    .locator('button.btn-primary:visible, button.primary:visible, button[type="submit"]:visible')
    .first()
  if ((await actionPrimary.count()) > 0 && (await actionPrimary.isEnabled())) {
    const text = (await actionPrimary.innerText()).trim()
    await actionPrimary.click({ timeout: 2500 }).catch(() => {})
    return text
  }
  const primary = modal
    .locator('button.btn-primary:visible, button.primary:visible, button[type="submit"]:visible')
    .last()
  if ((await primary.count()) > 0 && (await primary.isEnabled())) {
    const text = (await primary.innerText()).trim()
    await primary.click({ timeout: 2500 }).catch(() => {})
    return text
  }
  const fallbackNames = allowClose
    ? /^(OK|Insert|Apply|Add|Mark|Reduce|Save|Replace|Go To|Yes|Confirm|Create|Close|Done)$/i
    : /^(OK|Insert|Apply|Add|Mark|Reduce|Save|Replace|Go To|Yes|Confirm|Create|Done|Print|Compare|Combine|Rename)$/i
  const fallback = modal.getByRole('button', { name: fallbackNames }).last()
  if ((await fallback.count()) > 0 && (await fallback.isEnabled())) {
    const text = (await fallback.innerText()).trim()
    await fallback.click({ timeout: 2500 }).catch(() => {})
    return text
  }
  if (allowClose) {
    const buttons = await modal.locator('button:visible:not([disabled])').all()
    for (const btn of buttons.reverse()) {
      const text = (await btn.innerText()).trim()
      if (text && !/^Cancel$/i.test(text)) {
        await btn.click({ timeout: 2500 }).catch(() => {})
        return text
      }
    }
  }
  return ''
}

async function waitClosed(
  page: Page,
  selector = '.modal:visible, [role="dialog"]:visible, dialog.co-dialog[open]',
): Promise<boolean> {
  try {
    await page.locator(selector).first().waitFor({ state: 'hidden', timeout: 4000 })
    return true
  } catch {
    return (await page.locator(selector).count()) === 0
  }
}

async function readVisibleDialog(page: Page): Promise<{ title: string; buttons: string[] }> {
  return page.evaluate(() => {
    const modal = [
      ...document.querySelectorAll<HTMLElement>('.modal, [role="dialog"], dialog.co-dialog[open]'),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .at(-1)
    if (!modal) return { title: '', buttons: [] }
    const heading =
      modal.querySelector('h1, h2, h3, .modal-title, .dialog-title')?.textContent?.trim() ||
      modal.getAttribute('aria-label') ||
      ''
    const buttons = [...modal.querySelectorAll<HTMLElement>('button')]
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => b.textContent?.trim() || b.getAttribute('aria-label') || '')
      .filter(Boolean)
    return { title: heading, buttons }
  })
}

export async function useOpenDialog(ctx: DialogUseContext): Promise<DialogObservation> {
  const { page, kind } = ctx

  if (kind === 'print') {
    const printModal = page.locator('.modal.print-dialog:visible').first()
    try {
      await printModal.waitFor({ state: 'visible', timeout: 4000 })
    } catch {
      const preview = page.locator('.pagination-preview:visible')
      if ((await preview.count()) > 0) {
        const printBtn = preview.getByRole('button', { name: /^Print/i }).first()
        if ((await printBtn.count()) > 0) await printBtn.click()
        await printModal.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {})
      }
    }
    if ((await printModal.count()) > 0) {
      const info = await readVisibleDialog(page)
      const primaryBtn = printModal.locator('button.primary').first()
      await primaryBtn.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {})
      await page
        .waitForFunction(
          () => {
            const btn = document.querySelector<HTMLButtonElement>(
              '.modal.print-dialog button.primary',
            )
            return Boolean(btn && !btn.disabled)
          },
          undefined,
          { timeout: 6000 },
        )
        .catch(() => {})
      const canClick = (await primaryBtn.count()) > 0 && (await primaryBtn.isEnabled())
      if (canClick) {
        await primaryBtn.click()
        await page.waitForTimeout(400)
      }
      const closed = await waitClosed(page, '.modal.print-dialog:visible')
      if (!closed) await page.keyboard.press('Escape')
      const preview = page.locator('.pagination-preview:visible')
      if ((await preview.count()) > 0) {
        const closeBtn = preview.getByRole('button', { name: /Close|×/i }).first()
        if ((await closeBtn.count()) > 0) await closeBtn.click().catch(() => {})
      }
      return {
        opened: true,
        kind: 'modal',
        title: info.title || 'Print',
        buttons: info.buttons,
        usedAction: canClick ? 'clicked Print' : 'Print button stayed disabled',
        closedAfterUse: (await printModal.count()) === 0,
        cancelled: !canClick,
      }
    }
  }

  if (kind === 'page-preview') {
    const preview = page.locator('.pagination-preview:visible')
    if ((await preview.count()) > 0) {
      const closeBtn = preview.getByRole('button', { name: /Close|×/i }).first()
      if ((await closeBtn.count()) > 0) await closeBtn.click()
      else await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
      return {
        opened: true,
        kind: 'preview',
        title: 'Print Preview',
        buttons: ['Close'],
        usedAction: 'inspected preview and closed',
        closedAfterUse: (await preview.count()) === 0,
      }
    }
  }

  if (kind === 'find' || kind === 'replace' || kind === 'goto') {
    const panel = page.locator('.find-panel:visible')
    if ((await panel.count()) === 0) {
      return {
        opened: false,
        kind: 'none',
        title: '',
        buttons: [],
        usedAction: '',
        closedAfterUse: true,
      }
    }
    if (kind === 'find') {
      const input = panel.locator('input').first()
      await input.fill('quick')
      await input.press('Enter')
      await page.waitForTimeout(200)
      return {
        opened: true,
        kind: 'pane',
        title: 'Find',
        buttons: ['Find'],
        usedAction: 'searched "quick"',
        closedAfterUse: false,
      }
    }
    if (kind === 'replace') {
      const inputs = panel.locator('input[type="text"], input:not([type])')
      await inputs.nth(0).fill('quick')
      await inputs.nth(1).fill('swift')
      await page.waitForTimeout(150)
      const replaceBtn = panel.getByRole('button', { name: /^Replace$/i }).first()
      if ((await replaceBtn.count()) > 0 && (await replaceBtn.isEnabled())) await replaceBtn.click()
      await page.waitForTimeout(200)
      return {
        opened: true,
        kind: 'pane',
        title: 'Replace',
        buttons: ['Replace', 'Replace All'],
        usedAction: 'replaced "quick" with "swift"',
        closedAfterUse: false,
      }
    }
    const input = panel.locator('input').first()
    if ((await input.count()) > 0) await input.fill('1')
    const goBtn = panel.getByRole('button', { name: /^Go To$/i }).first()
    if ((await goBtn.count()) > 0 && (await goBtn.isEnabled())) await goBtn.click()
    await page.waitForTimeout(200)
    return {
      opened: true,
      kind: 'pane',
      title: 'Go To',
      buttons: ['Go To'],
      usedAction: 'went to page 1',
      closedAfterUse: false,
    }
  }

  if (kind === 'insert-comment' || kind === 'comment-reply') {
    const pane = page.locator('.comments-pane:visible')
    if ((await pane.count()) > 0) {
      const box = pane.locator('textarea:visible, input[type="text"]:visible').last()
      if ((await box.count()) > 0) {
        await box.fill('Parity test comment')
        const submit = pane.getByRole('button', { name: /^(Post|Add|Reply|Save|Comment)$/i }).last()
        if ((await submit.count()) > 0 && (await submit.isEnabled())) {
          await submit.click()
        } else {
          await box.press('ControlOrMeta+Enter')
        }
        await page.waitForTimeout(250)
        return {
          opened: true,
          kind: 'pane',
          title: 'Comments',
          buttons: ['Post'],
          usedAction: 'submitted "Parity test comment"',
          closedAfterUse: false,
        }
      }
    }
  }

  const modalLoc = page
    .locator('.modal:visible, [role="dialog"]:visible, dialog.co-dialog[open]')
    .last()
  try {
    await modalLoc.waitFor({ state: 'visible', timeout: 2500 })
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
  let usedAction = 'submitted default'
  let clickedButton = ''
  let allowDismiss = false

  switch (kind) {
    case 'font-dialog': {
      const boldChk = modalLoc.locator('input[type="checkbox"]:not([disabled])').first()
      if ((await boldChk.count()) > 0) await boldChk.click({ timeout: 2500 }).catch(() => {})
      const sizeInput = modalLoc.locator('input[type="number"]:not([disabled])').first()
      if ((await sizeInput.count()) > 0)
        await sizeInput.fill('16', { timeout: 2500 }).catch(() => {})
      usedAction = 'set font option and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'paragraph-dialog': {
      const num = modalLoc
        .locator('input[type="number"]:not([disabled]), input[type="text"]:not([disabled])')
        .first()
      if ((await num.count()) > 0) await num.fill('0.5', { timeout: 2500 }).catch(() => {})
      usedAction = 'changed indent and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'insert-table': {
      const inputs = modalLoc.locator('input[type="number"]')
      if ((await inputs.count()) >= 2) {
        await inputs.nth(0).fill('2')
        await inputs.nth(1).fill('2')
      }
      usedAction = 'set 2x2 and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert)$/i)
      break
    }
    case 'insert-bookmark': {
      const input = modalLoc.locator('input[type="text"], input:not([type])').first()
      await input.fill('bmParity')
      usedAction = 'entered "bmParity" and clicked Add'
      clickedButton = await clickPrimaryButton(page, /^(Add|OK)$/i)
      await page.waitForTimeout(150)
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        await clickPrimaryButton(page, /^Close$/i, true)
      }
      break
    }
    case 'insert-link': {
      const inputs = modalLoc.locator('input[type="text"], input[type="url"], input:not([type])')
      const count = await inputs.count()
      await inputs.nth(count > 1 ? 1 : 0).fill('https://example.org/parity')
      usedAction = 'entered URL and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert)$/i)
      break
    }
    case 'insert-field-dialog': {
      const input = modalLoc.locator('input[type="text"], input:not([type])').first()
      if ((await input.count()) > 0) await input.fill('DATE')
      usedAction = 'entered "DATE" and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert)$/i)
      break
    }
    case 'add-source': {
      const inputs = modalLoc.locator('input:not([type="checkbox"]):not([type="radio"])')
      if ((await inputs.count()) >= 2) {
        await inputs.nth(0).fill('Doe, Jane')
        await inputs.nth(1).fill('Parity Handbook')
        if ((await inputs.count()) >= 3) await inputs.nth(2).fill('2026')
      }
      usedAction = 'entered source fields and clicked Add'
      clickedButton = await clickPrimaryButton(page, /^(Add|OK)$/i)
      break
    }
    case 'insert-equation': {
      const input = modalLoc.locator('input:not([type="checkbox"])').last()
      if ((await input.count()) > 0) await input.fill('x^2 + 1')
      await page
        .waitForFunction(
          () => {
            const btn = document.querySelector<HTMLButtonElement>(
              '.modal.equation-modal button.btn-primary',
            )
            return Boolean(btn && !btn.disabled)
          },
          undefined,
          { timeout: 3000 },
        )
        .catch(() => {})
      usedAction = 'entered "x^2 + 1" and clicked Insert'
      clickedButton = await clickPrimaryButton(page, /^(Insert|OK)$/i)
      break
    }
    case 'insert-footnote-dialog': {
      usedAction = 'clicked Insert in Footnote and Endnote dialog'
      clickedButton = await clickPrimaryButton(page, /^(Insert|OK)$/i)
      await page.waitForTimeout(250)
      const promptBox = page
        .locator('.modal:visible textarea, .modal:visible input[type="text"]')
        .first()
      if ((await promptBox.count()) > 0) {
        await promptBox.fill('Parity footnote from dialog')
        await clickPrimaryButton(page, /^(OK|Insert|Save)$/i)
        usedAction = 'clicked Insert and entered footnote text'
      }
      break
    }
    case 'prompt-note': {
      const box = modalLoc.locator('textarea, input[type="text"]').first()
      if ((await box.count()) > 0) await box.fill('Parity note text')
      usedAction = 'entered note text and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert|Save)$/i)
      break
    }
    case 'insert-icons': {
      const iconBtn = modalLoc
        .locator('.icon-grid button, .icons-grid button, button.icon-tile, button[data-icon]')
        .first()
      if ((await iconBtn.count()) > 0) await iconBtn.click()
      usedAction = 'picked first icon and clicked Insert'
      clickedButton = await clickPrimaryButton(page, /^(Insert|OK)$/i)
      break
    }
    case 'insert-advanced-symbol': {
      const cell = modalLoc
        .locator('.symbol-cell, .sym-cell, table button, .symbol-grid button')
        .first()
      if ((await cell.count()) > 0) await cell.click()
      usedAction = 'picked first symbol and clicked Insert'
      clickedButton = await clickPrimaryButton(page, /^(Insert|OK)$/i)
      await page.waitForTimeout(100)
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        await clickPrimaryButton(page, /^Close$/i, true)
      }
      break
    }
    case 'insert-watermark': {
      const radioText = modalLoc.getByRole('radio', { name: /Text/i }).first()
      if ((await radioText.count()) > 0) await radioText.check()
      const textInput = modalLoc.locator('input[type="text"]').first()
      if ((await textInput.count()) > 0) await textInput.fill('PARITY')
      usedAction = 'set watermark "PARITY" and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Apply)$/i)
      break
    }
    case 'insert-number': {
      const input = modalLoc.locator('input[type="number"], input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('42')
      usedAction = 'entered 42 and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert)$/i)
      break
    }
    case 'insert-autotext-new': {
      const input = modalLoc.locator('input[type="text"], input:not([type])').first()
      if ((await input.count()) > 0) await input.fill('parityAuto')
      usedAction = 'named "parityAuto" and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Add|Save)$/i)
      break
    }
    case 'insert-autotext': {
      const item = modalLoc.locator('li, .autotext-item, option').first()
      if ((await item.count()) > 0 && (await item.isVisible())) await item.click().catch(() => {})
      usedAction = 'inserted AutoText'
      clickedButton = await clickPrimaryButton(page, /^(Insert|OK)$/i)
      if (!clickedButton) {
        allowDismiss = true
        usedAction = 'inspected AutoText gallery (empty) and closed'
        await clickPrimaryButton(page, /^Close$/i, true)
      }
      break
    }
    case 'zoom-dialog': {
      const num = modalLoc.locator('input[type="number"]').first()
      if ((await num.count()) > 0) await num.fill('125')
      usedAction = 'set zoom 125% and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-columns': {
      const two = modalLoc.locator('button, input[type="radio"]').nth(1)
      if ((await two.count()) > 0) await two.click().catch(() => {})
      const num = modalLoc.locator('input[type="number"]').first()
      if ((await num.count()) > 0) await num.fill('2')
      usedAction = 'selected 2 columns and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-tabs': {
      const num = modalLoc.locator('input[type="text"], input[type="number"]').first()
      if ((await num.count()) > 0) await num.fill('1')
      const setBtn = modalLoc.getByRole('button', { name: /^Set$/i }).first()
      if ((await setBtn.count()) > 0 && (await setBtn.isEnabled())) await setBtn.click()
      usedAction = 'added tab stop and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-drop-cap': {
      const dropped = modalLoc.locator('input[type="radio"][name="dropcap"]').nth(1)
      if ((await dropped.count()) > 0) await dropped.check()
      usedAction = 'selected Dropped and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-borders-shading': {
      const box = modalLoc.getByRole('button', { name: /Box/i }).first()
      if ((await box.count()) > 0) await box.click()
      usedAction = 'selected Box border and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-change-case': {
      const upper = modalLoc.getByRole('radio', { name: /UPPERCASE/i }).first()
      if ((await upper.count()) > 0) await upper.check()
      usedAction = 'selected UPPERCASE and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-text-effects': {
      const preset = modalLoc.locator('.text-fx-preset, input[type="checkbox"]').first()
      if ((await preset.count()) > 0) await preset.click().catch(() => {})
      usedAction = 'toggled text effect and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-text-direction': {
      const radios = modalLoc.locator('input[type="radio"], button.td-opt')
      if ((await radios.count()) > 1)
        await radios
          .nth(1)
          .click()
          .catch(() => {})
      usedAction = 'picked vertical direction and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-phonetic-guide': {
      const inputs = modalLoc.locator('input[type="text"]')
      if ((await inputs.count()) >= 2) await inputs.nth(1).fill('ruby')
      else if ((await inputs.count()) === 1) await inputs.first().fill('ruby')
      usedAction = 'entered ruby reading and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-fit-text': {
      const input = modalLoc.locator('input[type="number"], input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('2')
      usedAction = 'set fit width and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-document': {
      const num = modalLoc.locator('input[type="number"], input[type="text"]').first()
      if ((await num.count()) > 0) await num.fill('1.2')
      usedAction = 'adjusted margin and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'format-bullets-numbering': {
      const card = modalLoc.locator('.list-gallery-card:not(.list-gallery-none)').first()
      if ((await card.count()) > 0) await card.click()
      usedAction = 'selected bullet preset and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'tools-spelling': {
      const changeBtn = modalLoc.getByRole('button', { name: /^(Change|Ignore Once)$/i }).first()
      if ((await changeBtn.count()) > 0 && (await changeBtn.isEnabled())) {
        const label = (await changeBtn.innerText()).trim()
        await changeBtn.click()
        clickedButton = label
        usedAction = `clicked ${label}`
        await page.waitForTimeout(200)
      }
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        const closedBtn = await clickPrimaryButton(page, /^(Close|OK)$/i, true)
        if (!clickedButton) clickedButton = closedBtn
      }
      break
    }
    case 'chart-data': {
      allowDismiss = true
      usedAction = 'closed Chart data'
      clickedButton = await clickPrimaryButton(page, /^Close$/i, true)
      break
    }
    case 'track-changes-options': {
      const chk = modalLoc.locator('input[type="checkbox"]:not([disabled])').last()
      if ((await chk.count()) > 0) await chk.click({ timeout: 2500 }).catch(() => {})
      usedAction = 'toggled option and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'tools-hyphenation':
    case 'tools-highlight-changes':
    case 'format-equation-options':
    case 'layout-line-numbering-options': {
      const chk = modalLoc.locator('input[type="checkbox"]:not([disabled])').first()
      if ((await chk.count()) > 0) await chk.click({ timeout: 2500 }).catch(() => {})
      usedAction = 'toggled option and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'tools-language': {
      const opt = modalLoc.locator('li, button.lang-item, option').nth(1)
      if ((await opt.count()) > 0 && (await opt.isVisible())) await opt.click().catch(() => {})
      usedAction = 'selected language and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'protect-document': {
      const lbl = modalLoc.locator('label.protect-check').first()
      if ((await lbl.count()) > 0) await lbl.click()
      usedAction = 'enabled document protection and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Apply|Protect)$/i)
      break
    }
    case 'file-properties': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('Parity Title')
      usedAction = 'updated Title and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Save)$/i)
      break
    }
    case 'file-reduce-size': {
      allowDismiss = true
      usedAction = 'clicked Reduce and Save'
      clickedButton = await clickPrimaryButton(page, /^Reduce/i)
      await page.waitForTimeout(400)
      if ((await modalLoc.count()) > 0) {
        await clickPrimaryButton(page, /^Close$/i, true)
      }
      break
    }
    case 'file-rename': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('renamed-parity.docx')
      usedAction = 'renamed to renamed-parity.docx'
      clickedButton = await clickPrimaryButton(page, /^(Rename|OK)$/i)
      break
    }
    case 'table-formula': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('=SUM(ABOVE)')
      usedAction = 'entered =SUM(ABOVE) and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'table-properties': {
      const centerRadio = modalLoc.getByRole('radio', { name: /Center/i }).first()
      if ((await centerRadio.count()) > 0) {
        await centerRadio.click().catch(() => {})
      } else {
        const num = modalLoc.locator('input[type="number"], input[type="text"]').first()
        if ((await num.count()) > 0 && (await num.isEnabled())) await num.fill('5')
      }
      usedAction = 'adjusted table property and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'picture-alt-text': {
      const box = modalLoc.locator('textarea, input[type="text"]').first()
      if ((await box.count()) > 0) await box.fill('Parity alt description')
      usedAction = 'updated alt text and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'picture-size-position': {
      const num = modalLoc.locator('input[type="number"], input[type="text"]').first()
      if ((await num.count()) > 0) await num.fill('2')
      usedAction = 'adjusted size and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^OK$/i)
      break
    }
    case 'design-style-set-save': {
      const input = modalLoc.locator('input[type="text"], input:not([type])').first()
      if ((await input.count()) > 0) await input.fill('ParitySet')
      usedAction = 'named "ParitySet" and clicked Save'
      clickedButton = await clickPrimaryButton(page, /^(Save|OK)$/i)
      break
    }
    case 'mark-entry': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0 && !(await input.inputValue()).trim()) {
        await input.fill('ParityEntry')
      }
      usedAction = 'clicked Mark and Close'
      clickedButton = await clickPrimaryButton(page, /^Mark$/i)
      await page.waitForTimeout(150)
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        await clickPrimaryButton(page, /^(Close|Cancel)$/i, true)
      }
      break
    }
    case 'mailings-find-recipient': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('Bob')
      usedAction = 'searched "Bob" and closed'
      clickedButton = await clickPrimaryButton(page, /^(Find Next|Find)$/i)
      await page.waitForTimeout(150)
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        await clickPrimaryButton(page, /^(Close|Cancel)$/i, true)
      }
      break
    }
    case 'mailings-rule': {
      const input = modalLoc.locator('input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('Alice')
      usedAction = 'configured rule and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Insert)$/i)
      break
    }
    case 'mailings-panel': {
      const genBtn = modalLoc
        .getByRole('button', { name: /^(Merge|Create|Generate|Insert|OK)$/i })
        .first()
      if ((await genBtn.count()) > 0 && (await genBtn.isEnabled())) {
        const label = (await genBtn.innerText()).trim()
        await genBtn.click()
        clickedButton = label
        usedAction = `clicked ${label}`
        await page.waitForTimeout(250)
      }
      if ((await modalLoc.count()) > 0) {
        allowDismiss = true
        await clickPrimaryButton(page, /^(Close|Done)$/i, true)
      }
      break
    }
    case 'compare-documents': {
      const pickBtns = modalLoc.getByRole('button', { name: /Browse|Choose|Select/i })
      if ((await pickBtns.count()) > 0) {
        await pickBtns
          .first()
          .click()
          .catch(() => {})
        await page.waitForTimeout(350)
      }
      if ((await pickBtns.count()) > 1) {
        await pickBtns
          .nth(1)
          .click()
          .catch(() => {})
        await page.waitForTimeout(350)
      }
      await page
        .waitForFunction(
          () => {
            const btn = document.querySelector<HTMLButtonElement>(
              '.modal button[type="submit"].primary',
            )
            return Boolean(btn && !btn.disabled)
          },
          undefined,
          { timeout: 3000 },
        )
        .catch(() => {})
      usedAction = 'picked two documents and clicked OK'
      clickedButton = await clickPrimaryButton(page, /^(OK|Compare|Combine)$/i)
      await page.waitForTimeout(700)
      break
    }
    case 'template-gallery': {
      const browse = modalLoc.getByRole('button', { name: /Browse|Open/i }).first()
      if ((await browse.count()) > 0) {
        await browse.click()
        clickedButton = 'Browse'
        usedAction = 'clicked Browse to open template'
      } else {
        clickedButton = await clickPrimaryButton(page, /^(Create|Close)$/i, true)
        usedAction = `clicked ${clickedButton || 'none'}`
      }
      break
    }
    case 'inspect-and-close': {
      allowDismiss = true
      usedAction = 'inspected dialog content and closed'
      clickedButton = await clickPrimaryButton(page, /^(Close|OK|Cancel)$/i, true)
      break
    }
    case 'preferences': {
      allowDismiss = true
      const sel = modalLoc.locator('select').first()
      if ((await sel.count()) > 0) {
        const opts = await sel.locator('option').all()
        if (opts.length > 1) {
          const val = await opts[1]!.getAttribute('value')
          if (val) await sel.selectOption(val)
        }
      }
      usedAction = 'changed preference and closed'
      clickedButton = await clickPrimaryButton(page, /^(Close|OK)$/i, true)
      break
    }
    case 'autocorrect-options': {
      allowDismiss = true
      const chk = modalLoc.locator('input[type="checkbox"]:not([disabled])').first()
      if ((await chk.count()) > 0) await chk.click({ timeout: 2500 }).catch(() => {})
      usedAction = 'toggled AutoCorrect option and closed'
      clickedButton = await clickPrimaryButton(page, /^(Close|OK)$/i, true)
      break
    }
    case 'customize-keyboard': {
      allowDismiss = true
      const cmdItem = modalLoc.locator('li, .ck-cmd, option').first()
      if ((await cmdItem.count()) > 0 && (await cmdItem.isVisible()))
        await cmdItem.click().catch(() => {})
      usedAction = 'selected command in Customize Keyboard and closed'
      clickedButton = await clickPrimaryButton(page, /^(Close|OK|Cancel)$/i, true)
      break
    }
    default: {
      clickedButton = await clickPrimaryButton(page)
      usedAction = clickedButton ? `clicked ${clickedButton}` : 'no submit button enabled'
      break
    }
  }

  await page.waitForTimeout(200)
  let closed = await waitClosed(page)
  let cancelled = !allowDismiss && (!clickedButton || DISMISS_BUTTON_RE.test(clickedButton))
  if (!closed) {
    if (!allowDismiss) cancelled = true
    const dismiss = modalLoc
      .locator('.modal-actions button, footer button')
      .filter({ hasText: /^(Cancel|Close|Done)$/i })
      .first()
    if ((await dismiss.count()) > 0) await dismiss.click({ timeout: 1500 }).catch(() => {})
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    closed = await waitClosed(page)
    if (cancelled) usedAction = `dismissed without submit (${usedAction})`
  }
  return {
    opened: true,
    kind: 'modal',
    title: info.title,
    buttons: info.buttons,
    usedAction,
    closedAfterUse: closed,
    ...(cancelled ? { cancelled: true } : {}),
  }
}
