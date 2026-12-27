import type { Locator, Page } from '@playwright/test'
import type { DialogObservation } from './types.ts'

export interface UseSlidesDialogOptions {
  page: Page
  kind: string
  isBrowser: boolean
}

async function readModalMeta(modal: Locator): Promise<{ title: string; buttons: string[] }> {
  const title =
    (
      await modal
        .locator('h2, h3, .modal-title, .co-dialog-title')
        .first()
        .textContent()
        .catch(() => '')
    )?.trim() ?? ''
  const buttons = (
    await modal
      .locator('button')
      .allTextContents()
      .catch(() => [] as string[])
  )
    .map((b) => b.trim())
    .filter(Boolean)
  return { title, buttons }
}

async function clickModalButton(modal: Locator, pattern: RegExp): Promise<string | null> {
  const btns = await modal.locator('button').all()
  for (const btn of btns) {
    if (await btn.isDisabled().catch(() => true)) continue
    const txt = (await btn.textContent().catch(() => ''))?.trim() ?? ''
    if (pattern.test(txt)) {
      await btn.click()
      return txt
    }
  }
  return null
}

async function waitClosed(locator: Locator, timeout = 2500): Promise<boolean> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if ((await locator.count()) === 0) return true
    await new Promise((r) => setTimeout(r, 60))
  }
  return (await locator.count()) === 0
}

export async function useOpenSlidesDialog({
  page,
  kind,
  isBrowser,
}: UseSlidesDialogOptions): Promise<DialogObservation> {
  const coDialog = page.locator('dialog.co-dialog[open]').first()
  const appModal = page.locator('.modal').first()

  if (kind === 'co-save' || kind === 'co-template-save') {
    if (!isBrowser) {
      return {
        opened: false,
        kind: 'none',
        title: '',
        buttons: [],
        usedAction: '',
        closedAfterUse: true,
      }
    }
    const visible = await coDialog.waitFor({ state: 'visible', timeout: 2500 }).then(
      () => true,
      () => false,
    )
    if (!visible) {
      return {
        opened: false,
        kind: 'none',
        title: '',
        buttons: [],
        usedAction: 'not opened',
        closedAfterUse: true,
      }
    }
    const meta = await readModalMeta(coDialog)
    const clicked = await clickModalButton(
      coDialog,
      /^(Save|Download|Save to Gallery|Save as File|OK)$/i,
    )
    const closed = await waitClosed(coDialog)
    return {
      opened: true,
      kind: 'modal',
      title: meta.title || 'Save',
      buttons: meta.buttons,
      usedAction: clicked ? `clicked ${clicked}` : 'missing Save button',
      closedAfterUse: closed,
      ...(clicked ? {} : { cancelled: true }),
    }
  }

  if (kind === 'rename-section') {
    const input = page
      .locator('.section-header input, .sec-header input, .thumb-section input')
      .first()
    const visible = await input.waitFor({ state: 'visible', timeout: 2500 }).then(
      () => true,
      () => false,
    )
    if (!visible) {
      return {
        opened: false,
        kind: 'none',
        title: '',
        buttons: [],
        usedAction: 'inline rename input not found',
        closedAfterUse: true,
        cancelled: true,
      }
    }
    await input.fill('Renamed Section')
    await input.press('Enter')
    await page.waitForTimeout(150)
    return {
      opened: false,
      kind: 'none',
      title: '',
      buttons: [],
      usedAction: '',
      closedAfterUse: true,
    }
  }

  const findDialog = page.locator('.find-panel, .find-bar').first()
  if (kind === 'find' || kind === 'replace') {
    const visible = await findDialog.waitFor({ state: 'visible', timeout: 2500 }).then(
      () => true,
      () => false,
    )
    if (!visible) {
      return {
        opened: false,
        kind: 'none',
        title: '',
        buttons: [],
        usedAction: 'not opened',
        closedAfterUse: true,
        cancelled: true,
      }
    }
    const meta = {
      title:
        (
          await findDialog
            .locator('.find-panel-head span')
            .first()
            .textContent()
            .catch(() => '')
        )?.trim() ?? 'Find and Replace',
      buttons: (
        await findDialog
          .locator('button')
          .allTextContents()
          .catch(() => [] as string[])
      )
        .map((b) => b.trim())
        .filter(Boolean),
    }
    const inputs = findDialog.locator('input:not([type="checkbox"])')
    if ((await inputs.count()) > 0) {
      await inputs.nth(0).fill('Quarterly')
      await page.waitForTimeout(100)
    }
    if (kind === 'replace' && (await inputs.count()) > 1) {
      await inputs.nth(1).fill('Annual')
      await page.waitForTimeout(100)
      const clicked =
        (await clickModalButton(findDialog, /^Replace All$/i)) ??
        (await clickModalButton(findDialog, /^Replace$/i))
      await page.waitForTimeout(150)
      await findDialog
        .locator('.find-panel-close')
        .first()
        .click()
        .catch(() => {})
      const closed = await waitClosed(findDialog)
      return {
        opened: true,
        kind: 'modal',
        title: meta.title || 'Find and Replace',
        buttons: meta.buttons,
        usedAction: clicked
          ? `filled Quarterly->Annual & clicked ${clicked}`
          : 'missing Replace button',
        closedAfterUse: closed,
        ...(clicked ? {} : { cancelled: true }),
      }
    }
    const clicked = await clickModalButton(findDialog, /^Find Next$/i)
    await page.waitForTimeout(120)
    await findDialog
      .locator('.find-panel-close')
      .first()
      .click()
      .catch(() => {})
    const closed = await waitClosed(findDialog)
    return {
      opened: true,
      kind: 'modal',
      title: meta.title || 'Find',
      buttons: meta.buttons,
      usedAction: clicked ? `filled Quarterly & clicked ${clicked}` : 'missing Find Next',
      closedAfterUse: closed,
      ...(clicked ? {} : { cancelled: true }),
    }
  }

  const target = kind.startsWith('co-') ? coDialog : appModal
  const visible = await target.waitFor({ state: 'visible', timeout: 3000 }).then(
    () => true,
    () => false,
  )
  if (!visible) {
    return {
      opened: false,
      kind: 'none',
      title: '',
      buttons: [],
      usedAction: 'dialog did not open',
      closedAfterUse: true,
      cancelled: true,
    }
  }

  const meta = await readModalMeta(target)
  let usedAction: string
  let cancelled = false

  switch (kind) {
    case 'page-setup': {
      const widthInput = target.locator('input[type="text"]').first()
      if ((await widthInput.count()) > 0) {
        const cur = await widthInput.inputValue().catch(() => '')
        await widthInput.fill(cur.startsWith('12') ? '10' : '12')
      }
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `changed width & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'print': {
      const btn = await clickModalButton(target, /^Print$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing Print'
      if (!btn) cancelled = true
      break
    }
    case 'properties': {
      const input = target.locator('input[type="text"], input:not([type])').first()
      if ((await input.count()) > 0) {
        await input.fill('Parity Presentation Title')
      }
      const btn = await clickModalButton(target, /^(Save|OK|Apply)$/i)
      usedAction = btn ? `filled title & clicked ${btn}` : 'missing Save/OK'
      if (!btn) cancelled = true
      break
    }
    case 'replace-fonts': {
      const selects = target.locator('select')
      if ((await selects.count()) >= 2) {
        const opts = await selects
          .nth(1)
          .locator('option')
          .evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))
        const pick =
          opts.find((v) => /Arial|Georgia|Verdana|Times/i.test(v)) ?? opts[opts.length - 1]
        if (pick) await selects.nth(1).selectOption(pick)
      }
      const btn = await clickModalButton(target, /^Replace$/i)
      await page.waitForTimeout(200)
      await clickModalButton(target, /^Close$/i)
      usedAction = btn ? `picked font, clicked ${btn} & Close` : 'missing Replace'
      if (!btn) cancelled = true
      break
    }
    case 'theme-colors': {
      const radios = target.locator('input[type="radio"]')
      const count = await radios.count()
      for (let i = 0; i < count; i++) {
        if (!(await radios.nth(i).isChecked())) {
          await radios.nth(i).check()
          break
        }
      }
      const btn = await clickModalButton(target, /^(Save|Apply|OK)$/i)
      usedAction = btn ? `picked color scheme & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'header-footer': {
      const checkboxes = target.locator('input[type="checkbox"]')
      const count = await checkboxes.count()
      for (let i = 0; i < Math.min(count, 2); i++) {
        const cb = checkboxes.nth(i)
        if (!(await cb.isChecked())) await cb.check()
      }
      const textInput = target.locator('input[type="text"]').first()
      if ((await textInput.count()) > 0 && !(await textInput.isDisabled())) {
        await textInput.fill('Parity Footer')
      }
      const btn = await clickModalButton(target, /^(Apply to All|Apply|OK)$/i)
      usedAction = btn ? `checked options & clicked ${btn}` : 'missing Apply'
      if (!btn) cancelled = true
      break
    }
    case 'grid-options': {
      const cb = target.locator('input[type="checkbox"]').first()
      if ((await cb.count()) > 0) await cb.click()
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `toggled option & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'view-zoom': {
      const num = target.locator('input[type="number"]').first()
      if ((await num.count()) > 0) {
        await num.fill('150')
      } else {
        const radio = target.locator('input[type="radio"]').nth(1)
        if ((await radio.count()) > 0) await radio.check()
      }
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `set zoom 150% & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'insert-table': {
      const nums = target.locator('input[type="number"]')
      if ((await nums.count()) >= 2) {
        await nums.nth(0).fill('2')
        await nums.nth(1).fill('3')
      }
      const btn = await clickModalButton(target, /^(Insert|OK)$/i)
      usedAction = btn ? `set 2x3 & clicked ${btn}` : 'missing Insert/OK'
      if (!btn) cancelled = true
      break
    }
    case 'insert-equation': {
      const input = target.locator('textarea, input[type="text"]').first()
      if ((await input.count()) > 0) await input.fill('a^2 + b^2 = c^2')
      const btn = await clickModalButton(target, /^(Insert|OK|Apply)$/i)
      usedAction = btn ? `entered LaTeX & clicked ${btn}` : 'missing Insert'
      if (!btn) cancelled = true
      break
    }
    case 'insert-symbol': {
      const sym = target.locator('button.sym-cell, .symbol-grid button, .sym-btn').first()
      if ((await sym.count()) > 0) await sym.click()
      const btn = await clickModalButton(target, /^(Insert|OK)$/i)
      await page.waitForTimeout(150)
      await clickModalButton(target, /^Close$/i)
      await page.waitForTimeout(100)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(150)
      usedAction = btn ? `picked symbol, clicked ${btn} & Close` : 'missing Insert'
      if (!btn) cancelled = true
      break
    }
    case 'insert-zoom': {
      const item = target.locator('.zoom-dlg-item:not([disabled])').first()
      if ((await item.count()) > 0) {
        const pressed = await item.getAttribute('aria-pressed')
        if (pressed !== 'true') await item.click()
      }
      const btn = await clickModalButton(target, /^(Insert|OK)$/i)
      usedAction = btn ? `picked zoom item & clicked ${btn}` : 'missing Insert'
      if (!btn) cancelled = true
      break
    }
    case 'action-settings': {
      const radio = target.locator('input[type="radio"]').nth(1)
      if ((await radio.count()) > 0) await radio.check()
      const btn = await clickModalButton(target, /^(OK|Apply|Save)$/i)
      usedAction = btn ? `picked action & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'insert-object': {
      const ok = await clickModalButton(target, /^(OK|Insert)$/i)
      usedAction = ok ? `created worksheet object & clicked ${ok}` : 'missing OK'
      if (!ok) cancelled = true
      break
    }
    case 'hyperlink': {
      const input = target.locator('input[type="text"], input[type="url"]').first()
      if ((await input.count()) > 0) await input.fill('https://example.com')
      const btn = await clickModalButton(target, /^(OK|Apply|Save|Insert)$/i)
      usedAction = btn ? `entered URL & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'font-dialog': {
      const cb = target.locator('input[type="checkbox"]:not([disabled])').first()
      if ((await cb.count()) > 0) await cb.click()
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `toggled font effect & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'paragraph-dialog': {
      const sel = target.locator('select').first()
      if ((await sel.count()) > 0) {
        await sel.selectOption('right').catch(() => {})
      }
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `set right align & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'columns-dialog': {
      const num = target.locator('input[type="number"]').first()
      if ((await num.count()) > 0) await num.fill('2')
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `set 2 columns & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'proofing-language': {
      const cb = target.locator('input[name="no-proof"], input[type="checkbox"]').first()
      if ((await cb.count()) > 0) await cb.click()
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `toggled no-proof & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'autocorrect-options': {
      const cbs = await target.locator('input[type="checkbox"]').all()
      for (const cb of cbs) {
        if ((await cb.isVisible()) && !(await cb.isDisabled())) {
          await cb.click()
          break
        }
      }
      const btn = await clickModalButton(target, /^(OK|Close|Save)$/i)
      usedAction = btn ? `toggled autocorrect & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'custom-shows': {
      const newBtn = await clickModalButton(target, /^New/i)
      await page.waitForTimeout(100)
      const cb = target.locator('input[type="checkbox"]').first()
      if ((await cb.count()) > 0 && !(await cb.isChecked())) await cb.check()
      const okBtn = await clickModalButton(target, /^(OK|Save|Close)$/i)
      usedAction =
        newBtn && okBtn
          ? `created show & clicked ${okBtn}`
          : okBtn
            ? `clicked ${okBtn}`
            : 'missing buttons'
      if (!okBtn) cancelled = true
      break
    }
    case 'set-up-show': {
      const cb = target.locator('input[type="checkbox"]').first()
      if ((await cb.count()) > 0) await cb.click()
      const btn = await clickModalButton(target, /^(OK|Apply|Save)$/i)
      usedAction = btn ? `toggled show option & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'table-split-cell': {
      const num = target.locator('input').first()
      if ((await num.count()) > 0) await num.fill('2')
      const btn = await clickModalButton(target, /^(Insert|OK|Split)$/i)
      usedAction = btn ? `set 2 cols & clicked ${btn}` : 'missing Insert'
      if (!btn) cancelled = true
      break
    }
    case 'table-cell-margins': {
      const num = target.locator('input:not([type="checkbox"]):not([type="radio"])').first()
      if ((await num.count()) > 0) await num.fill('0.25 in')
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `set margin & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'paste-special': {
      const radio = target.locator('input[type="radio"]').first()
      if ((await radio.count()) > 0) await radio.check()
      const btn = await clickModalButton(target, /^(OK|Paste)$/i)
      usedAction = btn ? `picked format & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'compress-pictures': {
      const sel = target.locator('select').first()
      if ((await sel.count()) > 0) {
        const opts = await sel.locator('option').evaluateAll((els) =>
          els.map((e) => ({
            value: (e as HTMLOptionElement).value,
            label: (e as HTMLOptionElement).textContent ?? '',
          })),
        )
        const pick = opts.find((o) => /96\s*ppi|Email/i.test(o.label)) ?? opts[0]
        if (pick) await sel.selectOption(pick.value)
      }
      const btn = await clickModalButton(target, /^(OK|Compress|Apply)$/i)
      usedAction = btn ? `selected 96 ppi & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'alt-text': {
      const ta = target.locator('textarea, input[type="text"]').first()
      if ((await ta.count()) > 0) await ta.fill('Updated Picture Alt Text')
      const btn = await clickModalButton(target, /^(Save|OK|Apply)$/i)
      usedAction = btn ? `filled alt text & clicked ${btn}` : 'missing Save/OK'
      if (!btn) cancelled = true
      break
    }
    case 'chart-data': {
      const firstInput = target.locator('.chart-data-grid tbody tr th input, tbody input').first()
      if ((await firstInput.count()) > 0) await firstInput.fill('SurgicalCategory')
      const btn = await clickModalButton(target, /^(Apply|OK|Save)$/i)
      usedAction = btn ? `edited chart cell & clicked ${btn}` : 'missing Apply/OK'
      if (!btn) cancelled = true
      break
    }
    case 'chart-type': {
      const choice = target.locator('.ct-card, .chart-type-card, .ct-option').nth(1)
      if ((await choice.count()) > 0) await choice.click()
      const btn = await clickModalButton(target, /^(OK|Apply)$/i)
      usedAction = btn ? `picked chart type & clicked ${btn}` : 'missing OK'
      if (!btn) cancelled = true
      break
    }
    case 'rename-section': {
      const input = target.locator('input[type="text"], input:not([type])').first()
      if ((await input.count()) > 0) await input.fill('Renamed Section')
      const btn = await clickModalButton(target, /^(Rename|OK|Save)$/i)
      usedAction = btn ? `renamed section & clicked ${btn}` : 'missing Rename'
      if (!btn) cancelled = true
      break
    }
    case 'new-from-template': {
      const browse = target.locator('button.template-browse').first()
      if ((await browse.count()) > 0) {
        await browse.click()
        await page.waitForTimeout(300)
        usedAction = 'clicked From File…'
      } else {
        usedAction = 'missing From File button'
        cancelled = true
      }
      break
    }
    case 'export-video': {
      const resSel = target.locator('select').first()
      if ((await resSel.count()) > 0) await resSel.selectOption('720').catch(() => {})
      const secInput = target.locator('input[type="number"]').first()
      if ((await secInput.count()) > 0) await secInput.fill('1')
      const btn = await clickModalButton(target, /^Create Video|Create|Export$/i)
      usedAction = btn ? `set 720p/1s & clicked ${btn}` : 'missing Create Video'
      if (!btn) cancelled = true
      if (btn) {
        await page.waitForTimeout(400)
        const saveDlg = page.locator('dialog.co-dialog[open]').first()
        if ((await saveDlg.count()) > 0) {
          await clickModalButton(saveDlg, /^(Save|OK|Download)$/i)
        }
        await waitClosed(target, 12000)
      }
      break
    }
    case 'record-audio': {
      const nameInput = target.locator('input[type="text"]').first()
      if ((await nameInput.count()) > 0) await nameInput.fill('Parity Clip')
      const rec = await clickModalButton(target, /^Record$/i)
      if (!rec) {
        usedAction = 'missing Record button'
        cancelled = true
        break
      }
      const stopBtn = target
        .locator('button')
        .filter({ hasText: /^Stop$/i })
        .first()
      const started = await stopBtn.waitFor({ state: 'visible', timeout: 1500 }).then(
        async () => {
          for (let i = 0; i < 15; i++) {
            if (!(await stopBtn.isDisabled().catch(() => true))) return true
            await page.waitForTimeout(100)
          }
          return false
        },
        () => false,
      )
      if (!started) {
        const alert = (
          await target
            .locator('[role="alert"]')
            .textContent()
            .catch(() => '')
        )?.trim()
        usedAction = alert ? `clicked Record (${alert})` : 'Record did not start'
        cancelled = true
        break
      }
      await page.waitForTimeout(450)
      await stopBtn.click()
      const insertBtn = target.locator('button.primary').first()
      let ready = false
      for (let i = 0; i < 20; i++) {
        if (!(await insertBtn.isDisabled().catch(() => true))) {
          ready = true
          break
        }
        await page.waitForTimeout(100)
      }
      if (!ready) {
        usedAction = 'recorded but Insert stayed disabled'
        cancelled = true
        break
      }
      await insertBtn.click()
      usedAction = 'recorded clip, stopped & clicked Insert'
      break
    }
    case 'insert-screenshot': {
      const card = target
        .locator('.screenshot-card, .screen-source-btn, .screenshot-grid button')
        .first()
      if ((await card.count()) > 0) {
        await card.click()
        usedAction = 'picked screenshot source'
      } else {
        usedAction = 'no desktop window list available'
        cancelled = true
      }
      break
    }
    case 'about': {
      const btn = await clickModalButton(target, /^(OK|Close)$/i)
      usedAction = btn ? `clicked ${btn}` : 'no close button'
      if (!btn) cancelled = true
      break
    }
    default: {
      const btn = await clickModalButton(target, /^(OK|Apply|Save|Insert|Create|Close)$/i)
      usedAction = btn ? `clicked ${btn}` : 'missing submit button'
      if (!btn) cancelled = true
      break
    }
  }

  const closedAfterUse = await waitClosed(target)
  return {
    opened: true,
    kind: 'modal',
    title: meta.title,
    buttons: meta.buttons,
    usedAction,
    closedAfterUse,
    ...(cancelled ? { cancelled: true } : {}),
  }
}
