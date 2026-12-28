import type { MenuEntryInfo, SheetsParitySession } from './harness.ts'
import type { OutOfScopeReason, SheetsExtraSpec } from './types.ts'

const oos = (bucket: OutOfScopeReason['bucket'], summary: string): OutOfScopeReason => ({
  bucket,
  summary,
})

export const SHEETS_EXTRA_CONTROLS: readonly SheetsExtraSpec[] = [
  // Quick Access Toolbar (QAT)
  {
    id: 'qat:save',
    surface: 'qat',
    label: 'QAT Save button',
    context: 'undo-ready',
    action: 'qat-save',
  },
  {
    id: 'qat:undo',
    surface: 'qat',
    label: 'QAT Undo button',
    context: 'undo-ready',
    action: 'qat-undo',
  },
  {
    id: 'qat:redo',
    surface: 'qat',
    label: 'QAT Redo button',
    context: 'redo-ready',
    action: 'qat-redo',
  },
  {
    id: 'qat:autosave',
    surface: 'qat',
    label: 'QAT AutoSave toggle',
    context: 'cell-number',
    action: 'qat-autosave',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'every AutoSave of a standalone page is a download'),
  },
  {
    id: 'qat:name-with-ai',
    surface: 'qat',
    label: 'QAT Name file with AI button',
    context: 'cell-number',
    action: 'qat-name-with-ai',
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI file naming is removed in browser'),
  },

  // Ribbon Tabs, Pickers, Dropdowns & Collapse
  {
    id: 'ribbon:tab-switch-and-collapse',
    surface: 'ribbon',
    label: 'Ribbon tab switch and collapse',
    context: 'cell-number',
    action: 'ribbon-tab-switch',
  },
  {
    id: 'ribbon:home-font-pickers',
    surface: 'ribbon',
    label: 'Home font family & size selectors',
    context: 'cell-text',
    action: 'ribbon-home-font',
  },
  {
    id: 'ribbon:home-color-pickers',
    surface: 'ribbon',
    label: 'Home fill & font color dropdowns',
    context: 'cell-text',
    action: 'ribbon-home-colors',
  },
  {
    id: 'ribbon:home-borders-dropdown',
    surface: 'ribbon',
    label: 'Home Borders dropdown',
    context: 'cell-range',
    action: 'ribbon-home-borders',
  },
  {
    id: 'ribbon:home-number-format-dropdown',
    surface: 'ribbon',
    label: 'Home Number Format dropdown',
    context: 'cell-number',
    action: 'ribbon-home-numfmt',
  },
  {
    id: 'ribbon:home-cell-styles-gallery',
    surface: 'ribbon',
    label: 'Home Cell Styles gallery',
    context: 'cell-text',
    action: 'ribbon-home-cell-styles',
  },
  {
    id: 'ribbon:home-clear-dropdown',
    surface: 'ribbon',
    label: 'Home Clear dropdown',
    context: 'cell-number',
    action: 'ribbon-home-clear',
  },
  {
    id: 'ribbon:insert-chart-dropdown',
    surface: 'ribbon',
    label: 'Insert Chart picker',
    context: 'cell-range',
    action: 'ribbon-insert-chart',
  },
  {
    id: 'ribbon:insert-shapes-gallery',
    surface: 'ribbon',
    label: 'Insert Shapes gallery',
    context: 'cell-text',
    action: 'ribbon-insert-shapes',
  },
  {
    id: 'ribbon:page-layout-themes-dropdown',
    surface: 'ribbon',
    label: 'Page Layout Themes & Orientation dropdowns',
    context: 'cell-number',
    action: 'ribbon-page-layout-orientation',
  },
  {
    id: 'ribbon:formulas-autosum-dropdown',
    surface: 'ribbon',
    label: 'Formulas AutoSum dropdown',
    context: 'cell-range',
    action: 'ribbon-formulas-autosum',
  },
  {
    id: 'ribbon:formula-bar-goto-arrow',
    surface: 'ribbon',
    label: 'Formula Bar Name Box Go To arrow',
    context: 'cell-number',
    action: 'formula-bar-goto-arrow',
    dialog: 'goto',
  },
  {
    id: 'ribbon:data-sort-filter-controls',
    surface: 'ribbon',
    label: 'Data Sort & Filter ribbon buttons',
    context: 'cell-range',
    action: 'ribbon-data-filter',
  },
  {
    id: 'ribbon:review-translate-ai',
    surface: 'ribbon',
    label: 'Review Translate with AI dropdown',
    context: 'cell-text',
    action: 'ribbon-review-translate',
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'Translate selection uses built-in AI and is removed'),
  },
  {
    id: 'ribbon:contextual-table-design',
    surface: 'ribbon',
    label: 'Table Design contextual tab & style gallery',
    context: 'cell-table',
    action: 'ribbon-contextual-table',
  },
  {
    id: 'ribbon:contextual-chart-design',
    surface: 'ribbon',
    label: 'Chart Design contextual tab',
    context: 'cell-chart',
    action: 'ribbon-contextual-chart',
  },
  {
    id: 'ribbon:contextual-shape-format',
    surface: 'ribbon',
    label: 'Shape Format contextual tab',
    context: 'cell-shape',
    action: 'ribbon-contextual-shape',
  },
  {
    id: 'ribbon:contextual-picture-format',
    surface: 'ribbon',
    label: 'Picture Format contextual tab',
    context: 'cell-picture',
    action: 'ribbon-contextual-picture',
  },

  // Context Menus (Cell, Row Header, Column Header, Sheet Tab, Visual)
  {
    id: 'ctx:cell-context-menu-items',
    surface: 'context-menu',
    label: 'Cell right-click context menu',
    context: 'cell-text',
    action: 'ctx-cell-menu',
  },
  {
    id: 'ctx:row-header-context-menu',
    surface: 'context-menu',
    label: 'Row header right-click menu',
    context: 'cell-number',
    action: 'ctx-row-header',
  },
  {
    id: 'ctx:col-header-context-menu',
    surface: 'context-menu',
    label: 'Column header right-click menu',
    context: 'cell-number',
    action: 'ctx-col-header',
  },
  {
    id: 'ctx:sheet-tab-insert',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Insert',
    context: 'cell-number',
    action: 'ctx-sheet-tab-insert',
    dialog: 'sheet-tab-insert',
  },
  {
    id: 'ctx:sheet-tab-delete',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Delete',
    context: 'sheet-summary',
    action: 'ctx-sheet-tab-delete',
  },
  {
    id: 'ctx:sheet-tab-rename',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Rename',
    context: 'sheet-summary',
    action: 'ctx-sheet-tab-rename',
  },
  {
    id: 'ctx:sheet-tab-move-copy',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Move or Copy',
    context: 'sheet-summary',
    action: 'ctx-sheet-tab-move-copy',
    dialog: 'sheet-tab-move',
  },
  {
    id: 'ctx:sheet-tab-color',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Tab Color',
    context: 'sheet-summary',
    action: 'ctx-sheet-tab-color',
  },
  {
    id: 'ctx:sheet-tab-hide-unhide',
    surface: 'context-menu',
    label: 'Sheet tab right-click > Hide & Unhide',
    context: 'sheet-summary',
    action: 'ctx-sheet-tab-hide-unhide',
    dialog: 'sheet-tab-unhide',
  },
  {
    id: 'ctx:visual-context-menu',
    surface: 'context-menu',
    label: 'Visual (chart/shape/picture) right-click menu',
    context: 'cell-chart',
    action: 'ctx-visual-menu',
  },

  // Status Bar Controls
  {
    id: 'status:view-mode-buttons',
    surface: 'status-bar',
    label: 'Status bar view switcher (Normal / Page Layout / Page Break Preview)',
    context: 'cell-number',
    action: 'status-view-switch',
  },
  {
    id: 'status:zoom-controls-and-dialog',
    surface: 'status-bar',
    label: 'Status bar Zoom -/+/slider/% dialog',
    context: 'cell-number',
    action: 'status-zoom-dialog',
    dialog: 'zoom',
  },
  {
    id: 'status:selection-stats-menu',
    surface: 'status-bar',
    label: 'Status bar right-click statistics toggle menu',
    context: 'cell-range',
    action: 'status-stats-menu',
  },

  // Side Panes
  {
    id: 'pane:find-replace',
    surface: 'side-pane',
    label: 'Find & Replace side panel',
    context: 'cell-number',
    action: 'pane-find-replace',
  },
  {
    id: 'pane:pivot-fields',
    surface: 'side-pane',
    label: 'PivotTable Fields side pane',
    context: 'cell-number',
    action: 'pane-pivot-fields',
  },
  {
    id: 'pane:chart-format-panel',
    surface: 'side-pane',
    label: 'Format Chart side pane',
    context: 'cell-chart',
    action: 'pane-chart-format',
  },
  {
    id: 'pane:threaded-comments',
    surface: 'side-pane',
    label: 'Threaded Comments side pane',
    context: 'cell-comment',
    action: 'pane-threaded-comments',
  },
  {
    id: 'pane:watch-window',
    surface: 'side-pane',
    label: 'Watch Window panel',
    context: 'cell-formula',
    action: 'pane-watch-window',
  },
  {
    id: 'pane:external-links',
    surface: 'side-pane',
    label: 'External Links panel',
    context: 'external-links',
    action: 'pane-external-links',
  },
  {
    id: 'pane:note-pictures',
    surface: 'side-pane',
    label: 'Note Pictures side pane',
    context: 'cell-note',
    action: 'pane-note-pictures',
  },
  {
    id: 'pane:slicer-panel',
    surface: 'side-pane',
    label: 'Pivot Slicer floating panel',
    context: 'cell-pivot',
    action: 'pane-slicer',
    dialog: 'slicer-picker',
  },
  {
    id: 'pane:timeline-panel',
    surface: 'side-pane',
    label: 'Pivot Timeline floating panel',
    context: 'cell-pivot',
    action: 'pane-timeline',
    dialog: 'timeline-picker',
  },
  {
    id: 'pane:ai-chat-and-popover',
    surface: 'side-pane',
    label: 'Built-in AI Chat sidebar & selection Ask popover',
    context: 'cell-range',
    action: 'pane-ai-chat',
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI sidebar and selection popover are removed'),
  },

  // Application Menu Items
  {
    id: 'app-menu:file-items',
    surface: 'app-menu',
    label: 'File menu items (Open, Save, Save As, Print, Export PDF/CSV)',
    context: 'cell-number',
    action: 'app-menu-file',
  },
  {
    id: 'app-menu:edit-items',
    surface: 'app-menu',
    label: 'Edit menu items (Undo, Redo, Cut, Copy, Paste, Select All)',
    context: 'cell-number',
    action: 'app-menu-edit',
  },
  {
    id: 'app-menu:view-fullscreen',
    surface: 'app-menu',
    label: 'View > Toggle Full Screen',
    context: 'cell-number',
    action: 'app-menu-view-fullscreen',
  },
  {
    id: 'app-menu:close',
    surface: 'app-menu',
    label: 'File > Close',
    context: 'cell-number',
    action: 'app-menu-close',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'closing the tab/window is owned by the browser'),
  },
  {
    id: 'app-menu:settings',
    surface: 'app-menu',
    label: 'Settings menu item',
    context: 'cell-number',
    action: 'app-menu-settings',
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'desktop Settings window is replaced by embedding settings and Help > Forget My Settings',
    ),
  },
  {
    id: 'app-menu:window-minimize',
    surface: 'app-menu',
    label: 'Window > Minimize / Zoom / Front',
    context: 'cell-number',
    action: 'app-menu-window',
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'minimising and arranging OS windows is owned by the browser',
    ),
  },
  {
    id: 'app-menu:about',
    surface: 'app-menu',
    label: 'Help > About',
    context: 'cell-number',
    action: 'app-menu-about',
    outOfScope: oos(
      'branding',
      'product branding shows About Clara Office instead of About GenOffice',
    ),
  },
]

export interface ExtraActionResult {
  controlPresent: boolean
  controlEnabled?: boolean
  note?: string
}

async function clickTab(session: SheetsParitySession, name: string): Promise<boolean> {
  const tab = session.page
    .locator('.ribbon-tabs > button:not(.qa-btn)')
    .filter({ hasText: new RegExp(`^${name}$`, 'i') })
    .first()
  if ((await tab.count()) === 0) return false
  const isActive = await tab.evaluate((el) => el.classList.contains('active'))
  const isCollapsed = await session.page.evaluate(() =>
    Boolean(document.querySelector('header.excel-header')?.className.includes('collapsed')),
  )
  if (!isActive || isCollapsed) {
    await tab.click()
    await session.page.waitForTimeout(150)
  }
  return true
}

async function expandFoldedGroupIfNeeded(
  session: SheetsParitySession,
  tab: string,
  groupId: string,
): Promise<void> {
  const foldBtn = session.page
    .locator(
      `[data-ribbon-body="${tab}"] section[data-group="${groupId}"] button.ribbon-group-fold:visible`,
    )
    .first()
  if ((await foldBtn.count()) > 0) {
    await foldBtn.click()
    await session.page.waitForTimeout(150)
  }
}

async function readContextMenuLabels(session: SheetsParitySession): Promise<string[]> {
  return session.page.evaluate(() => {
    const items = [
      ...document.querySelectorAll<HTMLElement>(
        'section.univer-popup button, .univer-menu button, [role="menu"] [role="menuitem"], [role="menu"] button',
      ),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent?.trim().replace(/\s+/g, ' ') || '')
      .filter(Boolean)
    return [...new Set(items)]
  })
}

export async function runSheetsExtraAction(
  session: SheetsParitySession,
  spec: SheetsExtraSpec,
  menuEntries: MenuEntryInfo[],
): Promise<ExtraActionResult> {
  const { page } = session

  switch (spec.action) {
    case 'qat-save': {
      const btn = page
        .locator(
          '.ribbon-tabs button.qa-btn[aria-label^="Save ("], .ribbon-tabs button.qa-btn[data-tip^="Save ("], .ribbon-tabs button.qa-btn[aria-label="Save"]',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = await btn.isEnabled()
      if (enabled) await btn.click()
      await page.waitForTimeout(450)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-undo': {
      const btn = page
        .locator(
          '.ribbon-tabs button.qa-btn[aria-label*="Undo"], .ribbon-tabs button.qa-btn[data-tip*="Undo"]',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = await btn.isEnabled()
      if (enabled) await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-redo': {
      const btn = page
        .locator(
          '.ribbon-tabs button.qa-btn[aria-label*="Redo"], .ribbon-tabs button.qa-btn[data-tip*="Redo"]',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = await btn.isEnabled()
      if (enabled) await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-autosave': {
      const toggle = page.locator('label.autosave-toggle').first()
      if ((await toggle.count()) === 0 || !(await toggle.isVisible())) {
        return { controlPresent: false }
      }
      await toggle.click()
      await page.waitForTimeout(150)
      const on = await toggle.evaluate((el) => el.classList.contains('on'))
      return { controlPresent: true, controlEnabled: true, note: `AutoSave=${on ? 'on' : 'off'}` }
    }
    case 'qat-name-with-ai': {
      const btn = page.locator('.qa-name-with-ai')
      return { controlPresent: (await btn.count()) > 0 }
    }

    case 'ribbon-tab-switch': {
      const ok = await clickTab(session, 'Insert')
      if (!ok) return { controlPresent: false }
      const tab = page
        .locator('.ribbon-tabs > button:not(.qa-btn)')
        .filter({ hasText: /^Insert$/i })
        .first()
      await tab.dblclick()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-font': {
      await clickTab(session, 'Home')
      const incBtn = page
        .locator('[data-ribbon-body="Home"] button[aria-label="Increase font size"]:visible')
        .first()
      if ((await incBtn.count()) === 0) return { controlPresent: false }
      await incBtn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-colors': {
      await clickTab(session, 'Home')
      const colorBtn = page
        .locator(
          '[data-ribbon-body="Home"] .color-dropdown button:visible, [data-ribbon-body="Home"] button[aria-label*="Fill color" i]:visible, [data-ribbon-body="Home"] button[data-tip*="Fill color" i]:visible',
        )
        .first()
      if ((await colorBtn.count()) === 0) return { controlPresent: false }
      await colorBtn.click()
      await page.waitForTimeout(150)
      const swatch = page.locator('.color-swatch:visible, .color-grid button:visible').first()
      if ((await swatch.count()) > 0) await swatch.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-borders': {
      await clickTab(session, 'Home')
      const btn = page
        .locator(
          '[data-ribbon-body="Home"] button[aria-label*="Border" i]:visible, [data-ribbon-body="Home"] button[data-tip*="Border" i]:visible',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const opt = page
        .locator(
          '[role="menuitem"]:visible, .menu-select-item:visible, .ribbon-menu button:visible, [role="option"]:visible',
        )
        .first()
      if ((await opt.count()) > 0) await opt.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-numfmt': {
      await clickTab(session, 'Home')
      await expandFoldedGroupIfNeeded(session, 'Home', 'appGroupNumber')
      const btn = page
        .locator(
          '[data-ribbon-body="Home"] section[data-group="appGroupNumber"] button[aria-label*="Percent" i]:visible, [data-ribbon-body="Home"] section[data-group="appGroupNumber"] button[data-tip*="Percent" i]:visible',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-cell-styles': {
      await clickTab(session, 'Home')
      await expandFoldedGroupIfNeeded(session, 'Home', 'appGroupStyles')
      const btn = page
        .locator(
          '[data-ribbon-body="Home"] button[aria-label*="Cell Styles" i]:visible, [data-ribbon-body="Home"] button[data-tip*="Cell Styles" i]:visible',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const item = page
        .locator('.cell-style-item:visible, [role="menuitem"]:visible, [role="option"]:visible')
        .first()
      if ((await item.count()) > 0) await item.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-clear': {
      await clickTab(session, 'Home')
      await expandFoldedGroupIfNeeded(session, 'Home', 'appGroupEditing')
      const btn = page
        .locator(
          '[data-ribbon-body="Home"] section[data-group="appGroupEditing"] button[aria-label="Clear"]:visible, [data-ribbon-body="Home"] section[data-group="appGroupEditing"] [data-tip="Clear"] button:visible, [data-ribbon-body="Home"] button[data-tip="Clear"]:visible',
        )
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const item = page
        .locator('[role="menuitem"]:visible, [role="option"]:visible, .ribbon-menu button:visible')
        .filter({ hasText: /Clear Contents/i })
        .first()
      if ((await item.count()) > 0) await item.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-insert-chart': {
      await clickTab(session, 'Insert')
      const cat = page
        .locator('[data-ribbon-body="Insert"] .chart-grid button.chart-cat:visible')
        .first()
      if ((await cat.count()) > 0) {
        await cat.click()
        await page.waitForTimeout(150)
        const opt = page
          .locator(
            '[role="menuitem"]:visible, [role="option"]:visible, .ribbon-menu button:visible, .menu-select-item:visible',
          )
          .first()
        if ((await opt.count()) === 0) return { controlPresent: false }
        await opt.click()
        await page.waitForTimeout(250)
        return { controlPresent: true, controlEnabled: true }
      }
      const btn = page
        .locator('[data-ribbon-body="Insert"] button[aria-label*="Column chart" i]:visible')
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-insert-shapes': {
      await clickTab(session, 'Insert')
      const btn = page
        .locator('[data-ribbon-body="Insert"] button[aria-label="Shapes"]:visible')
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const cell = page.locator('.rb-shape-cell:visible').first()
      if ((await cell.count()) > 0) {
        await cell.click()
        await page.waitForTimeout(100)
        const canvas = page.locator('canvas[id^=univer-sheet-main-canvas]').first()
        const box = await canvas.boundingBox()
        if (box) {
          await page.mouse.move(box.x + 360, box.y + 220)
          await page.mouse.down()
          await page.mouse.move(box.x + 460, box.y + 300, { steps: 4 })
          await page.mouse.up()
          await page.waitForTimeout(200)
        }
      }
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-page-layout-orientation': {
      await clickTab(session, 'Page Layout')
      const btn = page
        .locator('[data-ribbon-body="Page Layout"] button[aria-label="Orientation"]:visible')
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(120)
      const item = page
        .locator('[role="menuitem"]:visible, [role="option"]:visible, .ribbon-menu button:visible')
        .filter({ hasText: /Landscape/i })
        .first()
      if ((await item.count()) > 0) await item.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-formulas-autosum': {
      await clickTab(session, 'Formulas')
      const btn = page
        .locator('[data-ribbon-body="Formulas"] button[aria-label="AutoSum"]:visible')
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(120)
      const item = page
        .locator('[role="menuitem"]:visible, [role="option"]:visible, .ribbon-menu button:visible')
        .filter({ hasText: /^SUM$/i })
        .first()
      if ((await item.count()) > 0) await item.click().catch(() => {})
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'formula-bar-goto-arrow': {
      const btn = page.locator('button.goto-in-bar').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-data-filter': {
      await clickTab(session, 'Data')
      const btn = page
        .locator('[data-ribbon-body="Data"] button[data-tip="Filter"]:visible')
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-review-translate': {
      await clickTab(session, 'Review')
      const el = page.locator(
        '[data-ribbon-body="Review"] [data-tip*="Translate"], [data-ribbon-body="Review"] strong:has-text("Translate")',
      )
      return { controlPresent: (await el.count()) > 0 }
    }
    case 'ribbon-contextual-table': {
      const ok = await clickTab(session, 'Table Design')
      if (!ok) return { controlPresent: false }
      const totalCheck = page
        .locator('[data-ribbon-body="Table Design"] button.check-item:visible')
        .filter({ hasText: /Total Row/i })
        .first()
      if ((await totalCheck.count()) === 0) return { controlPresent: false }
      await totalCheck.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-contextual-chart': {
      const ok = await clickTab(session, 'Chart Design')
      if (!ok) return { controlPresent: false }
      const fmtBtn = page
        .locator('[data-ribbon-body="Chart Design"] button:visible')
        .filter({ hasText: /Format/i })
        .first()
      if ((await fmtBtn.count()) === 0) return { controlPresent: false }
      await fmtBtn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-contextual-shape': {
      const ok = await clickTab(session, 'Shape Format')
      if (!ok) return { controlPresent: false }
      const rotBtn = page
        .locator('[data-ribbon-body="Shape Format"] button[aria-label*="Rotate" i]:visible')
        .first()
      if ((await rotBtn.count()) === 0) return { controlPresent: false }
      await rotBtn.click()
      await page.waitForTimeout(120)
      const opt = page
        .locator('[role="menuitem"]:visible, [role="option"]:visible')
        .filter({ hasText: /Rotate Right/i })
        .first()
      if ((await opt.count()) > 0) await opt.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-contextual-picture': {
      const ok = await clickTab(session, 'Picture Format')
      if (!ok) return { controlPresent: false }
      const rotBtn = page
        .locator('[data-ribbon-body="Picture Format"] button[aria-label*="Rotate" i]:visible')
        .first()
      if ((await rotBtn.count()) === 0) return { controlPresent: false }
      await rotBtn.click()
      await page.waitForTimeout(120)
      const opt = page
        .locator('[role="menuitem"]:visible, [role="option"]:visible')
        .filter({ hasText: /Rotate Right/i })
        .first()
      if ((await opt.count()) > 0) await opt.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }

    case 'ctx-cell-menu': {
      const canvas = page.locator('canvas[id^=univer-sheet-main-canvas]').first()
      await canvas.click({ position: { x: 140, y: 110 }, button: 'right' })
      await page.waitForTimeout(250)
      const items = await readContextMenuLabels(session)
      await page.keyboard.press('Escape')
      return {
        controlPresent: items.length > 0,
        controlEnabled: items.length > 0,
        note: `cell ctx (${items.length}): ${items.join(', ')}`,
      }
    }
    case 'ctx-row-header': {
      const canvas = page.locator('canvas[id^=univer-sheet-main-canvas]').first()
      await canvas.click({ position: { x: 20, y: 110 }, button: 'right' })
      await page.waitForTimeout(250)
      const items = await readContextMenuLabels(session)
      await page.keyboard.press('Escape')
      return {
        controlPresent: items.length > 0,
        controlEnabled: items.length > 0,
        note: `row header ctx (${items.length}): ${items.join(', ')}`,
      }
    }
    case 'ctx-col-header': {
      const canvas = page.locator('canvas[id^=univer-sheet-main-canvas]').first()
      await canvas.click({ position: { x: 140, y: 16 }, button: 'right' })
      await page.waitForTimeout(250)
      const items = await readContextMenuLabels(session)
      await page.keyboard.press('Escape')
      return {
        controlPresent: items.length > 0,
        controlEnabled: items.length > 0,
        note: `col header ctx (${items.length}): ${items.join(', ')}`,
      }
    }
    case 'ctx-sheet-tab-insert':
    case 'ctx-sheet-tab-delete':
    case 'ctx-sheet-tab-rename':
    case 'ctx-sheet-tab-move-copy':
    case 'ctx-sheet-tab-color':
    case 'ctx-sheet-tab-hide-unhide': {
      const tabName =
        spec.action === 'ctx-sheet-tab-insert'
          ? 'Data'
          : spec.action === 'ctx-sheet-tab-delete' || spec.action === 'ctx-sheet-tab-hide-unhide'
            ? 'Pivot'
            : 'Summary'
      const tab = page
        .locator('#univer-container [data-u-comp="slide-tab-item"]')
        .filter({ hasText: new RegExp(`^${tabName}$`) })
        .first()
      if ((await tab.count()) === 0) return { controlPresent: false }
      await tab.click({ button: 'right' })
      await page.waitForTimeout(200)
      const menu = page.locator('.sheet-tab-menu[role="menu"]')
      if ((await menu.count()) === 0) return { controlPresent: false }
      if (spec.action === 'ctx-sheet-tab-insert') {
        await menu.getByRole('menuitem', { name: /^Insert/i }).click()
      } else if (spec.action === 'ctx-sheet-tab-delete') {
        await menu.getByRole('menuitem', { name: /^Delete/i }).click()
      } else if (spec.action === 'ctx-sheet-tab-rename') {
        await menu.getByRole('menuitem', { name: /^Rename/i }).click()
        await page.waitForTimeout(100)
        await page.keyboard.type('SummaryRenamed')
        await page.keyboard.press('Enter')
      } else if (spec.action === 'ctx-sheet-tab-move-copy') {
        await menu.getByRole('menuitem', { name: /Move or Copy/i }).click()
      } else if (spec.action === 'ctx-sheet-tab-color') {
        await menu.getByRole('menuitem', { name: /Tab Color/i }).hover()
        await page.waitForTimeout(100)
        const swatch = menu.locator('.sheet-tab-menu-pop button').nth(2)
        if ((await swatch.count()) > 0) await swatch.click()
      } else if (spec.action === 'ctx-sheet-tab-hide-unhide') {
        await menu.getByRole('menuitem', { name: /^Hide$/i }).click()
        await page.waitForTimeout(200)
        const dataTab = page
          .locator('#univer-container [data-u-comp="slide-tab-item"]')
          .filter({ hasText: /^Data$/ })
          .first()
        await dataTab.click({ button: 'right' })
        await page.waitForTimeout(200)
        await page
          .locator('.sheet-tab-menu[role="menu"]')
          .getByRole('menuitem', { name: /^Unhide/i })
          .click()
      }
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-visual-menu': {
      const chart = page.locator('.chart-svg, .xlsx-chart').first()
      if ((await chart.count()) === 0) return { controlPresent: false }
      await chart.click({ position: { x: 20, y: 20 }, button: 'right' })
      await page.waitForTimeout(200)
      const items = await page.locator('.chart-menu button').allInnerTexts()
      await page.keyboard.press('Escape')
      return {
        controlPresent: items.length > 0,
        controlEnabled: true,
        note: `visual ctx items=${items.length}`,
      }
    }

    // Status Bar
    case 'status-view-switch': {
      const btn = page.locator('footer.status-bar .view-switch button').nth(2)
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-zoom-dialog': {
      const zoomOut = page.locator('footer.status-bar .zoom-control button').first()
      const zoomIn = page.locator('footer.status-bar .zoom-control button').nth(1)
      const btn = page.locator('footer.status-bar button.zoom-value').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      if ((await zoomIn.count()) > 0) {
        await zoomIn.click()
        await page.waitForTimeout(100)
      }
      if ((await zoomOut.count()) > 0) {
        await zoomOut.click()
        await page.waitForTimeout(100)
      }
      await btn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-stats-menu': {
      const bar = page.locator('footer.status-bar').first()
      if ((await bar.count()) === 0) return { controlPresent: false }
      await bar.click({ position: { x: 200, y: 10 }, button: 'right' })
      await page.waitForTimeout(150)
      const menu = page.locator('.status-stats-menu, [role="menu"]').last()
      const visible = (await menu.count()) > 0
      if (visible) {
        const opt = menu.locator('button, label, input').first()
        if ((await opt.count()) > 0) await opt.click().catch(() => {})
        await page.keyboard.press('Escape')
      }
      return { controlPresent: visible, controlEnabled: visible, note: `stats menu=${visible}` }
    }

    // Side Panes
    case 'pane-find-replace': {
      await session.runShellCommand('find')
      await page.waitForTimeout(200)
      const panel = page.locator('.find-replace-panel')
      return { controlPresent: (await panel.count()) > 0, controlEnabled: true }
    }
    case 'pane-pivot-fields': {
      await page.evaluate(() => {
        const api = (
          window as {
            __genofficeDebug?: {
              univerAPI?: {
                getActiveWorkbook(): {
                  getSheetByName(n: string): { getRange(a1: string): { activate(): void } } | null
                  setActiveSheet(s: unknown): void
                } | null
              }
            }
          }
        ).__genofficeDebug?.univerAPI
        const wb = api?.getActiveWorkbook()
        const sh = wb?.getSheetByName('Pivot')
        if (wb && sh) {
          wb.setActiveSheet(sh)
          sh.getRange('A4').activate()
        }
      })
      await page.waitForTimeout(300)
      const pane = page.locator('.pivot-fields-pane')
      if ((await pane.count()) === 0) {
        await session.runShellCommand('pivot-edit')
        await page.waitForTimeout(200)
      }
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-chart-format': {
      await session.runShellCommand('chart-format-pane')
      await page.waitForTimeout(200)
      const pane = page.locator('.chart-format-pane, .chart-panel')
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-threaded-comments': {
      await session.runShellCommand('comments-pane-toggle')
      await page.waitForTimeout(200)
      const pane = page.locator('.threaded-comments-pane, .comments-pane')
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-watch-window': {
      await session.runShellCommand('watch-window')
      await page.waitForTimeout(200)
      const pane = page.locator('.watch-window, .tool-window').filter({ hasText: /Watch/i })
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-external-links': {
      await session.runShellCommand('external-links-panel')
      await page.waitForTimeout(200)
      const pane = page.locator('.watch-window, .tool-window').filter({ hasText: /Link/i })
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-note-pictures': {
      await session.runShellCommand('note-pictures-pane-toggle')
      await page.waitForTimeout(200)
      const pane = page.locator('.note-pictures-pane')
      return { controlPresent: (await pane.count()) > 0, controlEnabled: true }
    }
    case 'pane-slicer': {
      await session.runShellCommand('slicer-open')
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-timeline': {
      await session.runShellCommand('timeline-open')
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-ai-chat': {
      const dock = page.locator('.copilot-dock, .ai-chat-panel, .ai-selection-ask')
      return { controlPresent: (await dock.count()) > 0 }
    }

    // App Menu Items
    case 'app-menu-file': {
      const fileItems = menuEntries
        .filter((e) => /^File > /i.test(e.label) && !/Close|Settings|Name with AI/i.test(e.label))
        .map((e) => e.label)
      return {
        controlPresent: fileItems.length >= 6,
        controlEnabled: true,
        note: `File entries (${fileItems.length}): ${fileItems.join(', ')}`,
      }
    }
    case 'app-menu-edit': {
      const editItems = menuEntries.filter((e) => /^Edit > /i.test(e.label)).map((e) => e.label)
      return {
        controlPresent: editItems.length >= 6,
        controlEnabled: true,
        note: `Edit entries (${editItems.length}): ${editItems.join(', ')}`,
      }
    }
    case 'app-menu-view-fullscreen': {
      const entry = menuEntries.find((e) => /Full ?Screen/i.test(e.label))
      return {
        controlPresent: Boolean(entry),
        controlEnabled: entry?.enabled,
        note: entry ? `menu label: ${entry.label}` : 'missing',
      }
    }
    case 'app-menu-close': {
      const entry = menuEntries.find((e) => /^File > Close$/i.test(e.label))
      return { controlPresent: Boolean(entry) }
    }
    case 'app-menu-settings': {
      const entry = menuEntries.find((e) => /> Settings…$/i.test(e.label))
      return { controlPresent: Boolean(entry) }
    }
    case 'app-menu-window': {
      const entry = menuEntries.find((e) => /^Window > /i.test(e.label))
      return { controlPresent: Boolean(entry) }
    }
    case 'app-menu-about': {
      const entry = menuEntries.find((e) => /About/i.test(e.label))
      return {
        controlPresent: Boolean(entry),
        controlEnabled: entry?.enabled,
        note: entry ? `menu label: ${entry.label}` : 'missing',
      }
    }
    default:
      return { controlPresent: false }
  }
}
