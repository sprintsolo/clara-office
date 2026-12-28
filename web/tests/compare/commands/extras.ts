import type { Page } from '@playwright/test'
import type { ExtraControlSpec, OutOfScopeReason } from './types.ts'
import type { MenuEntryInfo, ParitySession } from './harness.ts'

const OOS = {
  builtInAi: (summary: string): OutOfScopeReason => ({ bucket: 'built-in-ai', summary }),
  browserCannot: (summary: string): OutOfScopeReason => ({ bucket: 'browser-cannot', summary }),
  branding: (summary: string): OutOfScopeReason => ({ bucket: 'branding', summary }),
  browserSpelling: (summary: string): OutOfScopeReason => ({
    bucket: 'browser-spelling',
    summary,
  }),
}

export const EXTRA_CONTROLS: ExtraControlSpec[] = [
  {
    id: 'qat:autosave',
    surface: 'qat',
    label: 'QAT > AutoSave toggle',
    context: 'body-caret',
    action: 'qat-autosave',
    outOfScope: OOS.browserCannot('every AutoSave of a page that stands alone is a download'),
  },

  {
    id: 'ribbon:tab-switch-and-collapse',
    surface: 'ribbon',
    label: 'Ribbon > Tab switching & double-click collapse',
    context: 'body-caret',
    action: 'ribbon-tab-switch',
  },
  {
    id: 'ribbon:comments-mode',
    surface: 'ribbon',
    label: 'Ribbon > Show Comments dropdown (Contextual / List)',
    context: 'comment-doc',
    action: 'ribbon-comments-mode',
  },
  {
    id: 'ribbon:document-mode',
    surface: 'ribbon',
    label: 'Ribbon > Document Mode dropdown (Editing / Reviewing / Viewing)',
    context: 'body-caret',
    action: 'ribbon-document-mode',
  },
  {
    id: 'ribbon:home-format-painter',
    surface: 'ribbon',
    label: 'Home > Format Painter',
    context: 'body-selection',
    action: 'ribbon-format-painter',
  },
  {
    id: 'ribbon:home-borders-dropdown',
    surface: 'ribbon',
    label: 'Home > Paragraph / Cell Borders dropdown',
    context: 'body-caret',
    action: 'ribbon-home-borders',
  },
  {
    id: 'ribbon:insert-builtin-equation',
    surface: 'ribbon',
    label: 'Insert > Equation built-in preset gallery',
    context: 'body-caret',
    action: 'ribbon-insert-equation-preset',
  },
  {
    id: 'ribbon:draw-pen-presets',
    surface: 'ribbon',
    label: 'Draw > Pen presets (select, thickness, color, add/delete)',
    context: 'body-caret',
    action: 'ribbon-draw-pens',
  },
  {
    id: 'ribbon:design-page-border-dialog',
    surface: 'ribbon',
    label: 'Design > Page Borders > Page Border… dialog',
    context: 'body-caret',
    action: 'ribbon-design-page-border',
    dialog: 'default',
  },
  {
    id: 'ribbon:layout-custom-margins',
    surface: 'ribbon',
    label: 'Layout > Margins > Custom Margins… dialog',
    context: 'body-caret',
    action: 'ribbon-layout-custom-margins',
    dialog: 'default',
  },
  {
    id: 'ribbon:layout-more-paper-sizes',
    surface: 'ribbon',
    label: 'Layout > Size > More Paper Sizes… dialog',
    context: 'body-caret',
    action: 'ribbon-layout-paper-size',
    dialog: 'default',
  },
  {
    id: 'ribbon:layout-indent-spacing-inputs',
    surface: 'ribbon',
    label: 'Layout > Indent Left/Right & Spacing Before/After numeric inputs',
    context: 'body-caret',
    action: 'ribbon-layout-indent-spacing',
  },
  {
    id: 'ribbon:layout-align-frame',
    surface: 'ribbon',
    label: 'Layout > Arrange > Align reference frame (Page / Margin / Selected)',
    context: 'picture-floating',
    action: 'ribbon-layout-align-frame',
  },
  {
    id: 'ribbon:references-add-new-source',
    surface: 'ribbon',
    label: 'References > Insert Citation > Add New Source… dialog',
    context: 'body-caret',
    action: 'ribbon-references-add-source',
    dialog: 'add-source',
    dialogReadOnly: true,
  },
  {
    id: 'ribbon:mailings-record-nav-and-range',
    surface: 'ribbon',
    label: 'Mailings > Preview record navigation & Merge Range inputs',
    context: 'mailings-ready',
    action: 'ribbon-mailings-nav',
  },
  {
    id: 'ribbon:view-switch-tabs',
    surface: 'ribbon',
    label: 'View > Window > Switch Tabs',
    context: 'body-caret',
    action: 'ribbon-view-switch-tabs',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('switching between desktop editor tabs/windows'),
  },
  {
    id: 'ribbon:zotero-tab-controls',
    surface: 'ribbon',
    label: 'Zotero tab > Add/Edit Citation, Bibliography, Prefs, Refresh, Unlink',
    context: 'body-caret',
    action: 'ribbon-zotero-tab',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('Zotero connects over local TCP'),
  },
  {
    id: 'ribbon:table-design-shading-borders',
    surface: 'ribbon',
    label: 'Table Design > Cell Shading & Borders split button + style pager',
    context: 'table-caret',
    action: 'ribbon-table-design',
  },
  {
    id: 'ribbon:table-layout-size-margins',
    surface: 'ribbon',
    label: 'Table Layout > Row Height, Column Width & Cell Margins dialog',
    context: 'table-caret',
    action: 'ribbon-table-layout',
    dialog: 'default',
  },
  {
    id: 'ribbon:picture-format-size',
    surface: 'ribbon',
    label: 'Picture Format > Height/Width inputs, Lock aspect ratio & Reset Size',
    context: 'picture-inline',
    action: 'ribbon-picture-size',
  },
  {
    id: 'ribbon:shape-format-styles-text',
    surface: 'ribbon',
    label: 'Shape Format > Shape Fill, Outline, Weight & object text formatting',
    context: 'shape-selected',
    action: 'ribbon-shape-format',
  },
  {
    id: 'ribbon:story-view-bar',
    surface: 'ribbon',
    label: 'Story View bar > StoryFontPicker & Focus paragraph toggle',
    context: 'body-caret',
    action: 'ribbon-story-bar',
  },

  {
    id: 'ctx:spell-language-submenu',
    surface: 'context-menu',
    label: 'Context Menu (misspelling) > Language submenu',
    context: 'misspelled-word',
    action: 'ctx-spell-language',
    outOfScope: OOS.browserSpelling(
      'browser bundles Hunspell WASM en+ko spelling with a Language submenu; headless Electron has no spell marks',
    ),
  },
  {
    id: 'ctx:revision-range-accept-reject',
    surface: 'context-menu',
    label: 'Context Menu (tracked change) > Accept/Reject specific revision',
    context: 'revision-doc',
    action: 'ctx-revision-range',
  },
  {
    id: 'ctx:picture-save-as-and-view',
    surface: 'context-menu',
    label: 'Context Menu (picture) > Save as Picture… & View Image',
    context: 'picture-inline',
    action: 'ctx-picture-view',
  },
  {
    id: 'ctx:hyperlink-open-copy-remove',
    surface: 'context-menu',
    label: 'Context Menu (hyperlink) > Open, Copy & Remove Hyperlink',
    context: 'hyperlink-caret',
    action: 'ctx-hyperlink-remove',
  },
  {
    id: 'ctx:redact-hide-show',
    surface: 'context-menu',
    label: 'Context Menu (selection) > Hide from AI / Show to AI again',
    context: 'body-selection',
    action: 'ctx-redact',
    dialog: 'default',
  },
  {
    id: 'ctx:field-update-toggle-edit',
    surface: 'context-menu',
    label: 'Context Menu (field) > Update Field, Toggle Field Codes & Edit Field…',
    context: 'field-caret',
    action: 'ctx-field-toggle',
  },
  {
    id: 'ctx:list-restart-continue',
    surface: 'context-menu',
    label: 'Context Menu (list) > Restart at 1 / Continue Numbering',
    context: 'list-caret',
    action: 'ctx-list-restart',
  },
  {
    id: 'ctx:ai-synonyms-translate',
    surface: 'context-menu',
    label: 'Context Menu (text) > Synonyms submenu & Translate…',
    context: 'body-selection',
    action: 'ctx-ai-entries',
    expectedAbsent: true,
    outOfScope: OOS.builtInAi('Synonyms and Translate context items use built-in AI'),
  },
  {
    id: 'ctx:nav-pane-menu',
    surface: 'context-menu',
    label: 'NavPane Context Menu > Promote/Demote/New/Delete/Expand/Collapse/Levels',
    context: 'heading-caret',
    action: 'ctx-nav-menu',
  },
  {
    id: 'ctx:styles-pane-menu',
    surface: 'context-menu',
    label: 'StylesPane Context Menu > Modify/Update/Select All/New Style',
    context: 'body-caret',
    action: 'ctx-styles-menu',
  },
  {
    id: 'ctx:native-input-image-menu',
    surface: 'context-menu',
    label: 'Native Electron context menu on text inputs / chrome images',
    context: 'body-caret',
    action: 'ctx-native-input',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('browser uses its own native context menu on text inputs'),
    allowNoOp: true,
  },

  {
    id: 'status:page-indicator',
    surface: 'status-bar',
    label: 'Status Bar > Page indicator (opens Go To)',
    context: 'body-caret',
    action: 'status-page',
  },
  {
    id: 'status:word-count',
    surface: 'status-bar',
    label: 'Status Bar > Word count (opens Word Count dialog)',
    context: 'body-caret',
    action: 'status-word-count',
    dialog: 'inspect-and-close',
    dialogReadOnly: true,
  },
  {
    id: 'status:track-changes',
    surface: 'status-bar',
    label: 'Status Bar > Track Changes toggle',
    context: 'body-caret',
    action: 'status-track-changes',
  },
  {
    id: 'status:view-buttons',
    surface: 'status-bar',
    label: 'Status Bar > View buttons (Print/Web/Outline/Draft/Story/Read)',
    context: 'body-caret',
    action: 'status-views',
  },
  {
    id: 'status:zoom-controls',
    surface: 'status-bar',
    label: 'Status Bar > Zoom Out, Zoom Slider, Zoom In & Zoom % button',
    context: 'body-caret',
    action: 'status-zoom',
  },

  {
    id: 'pane:nav-pane-controls',
    surface: 'side-pane',
    label: 'NavPane > Search input, Headings/Pages/Results tabs, twisty & jump',
    context: 'heading-caret',
    action: 'pane-nav',
  },
  {
    id: 'pane:styles-pane-controls',
    surface: 'side-pane',
    label: 'StylesPane > New/Modify/Select All/Delete/Organizer, search & filter',
    context: 'body-caret',
    action: 'pane-styles',
  },
  {
    id: 'pane:find-panel-controls',
    surface: 'side-pane',
    label: 'FindPanel > Match options, highlight all, scope, Replace All & Go To',
    context: 'body-caret',
    action: 'pane-find',
  },
  {
    id: 'pane:comments-panel-controls',
    surface: 'side-pane',
    label: 'CommentsPanel > Image attach, card anchor jump & resolved toggle',
    context: 'comment-doc',
    action: 'pane-comments',
  },
  {
    id: 'pane:reviewing-pane-controls',
    surface: 'side-pane',
    label: 'ReviewingPane > Revision row click & individual Accept/Reject',
    context: 'revision-doc',
    action: 'pane-reviewing',
  },
  {
    id: 'pane:selection-pane-controls',
    surface: 'side-pane',
    label: 'SelectionPane > Object row click & multi-select',
    context: 'body-caret',
    action: 'pane-selection',
  },
  {
    id: 'pane:citations-pane-controls',
    surface: 'side-pane',
    label: 'CitationsPane > Close & source list',
    context: 'body-caret',
    action: 'pane-citations',
  },
  {
    id: 'pane:zotero-panes',
    surface: 'side-pane',
    label: 'ZoteroLibraryPane & ZoteroQuickCite',
    context: 'body-caret',
    action: 'pane-zotero',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('Zotero connects over local TCP'),
  },
  {
    id: 'pane:ai-panel-and-popover',
    surface: 'side-pane',
    label: 'AiPanel & AiAskPopover',
    context: 'body-selection',
    action: 'pane-ai',
    expectedAbsent: true,
    outOfScope: OOS.builtInAi('built-in AI sidebar and selection popover are removed'),
  },
  {
    id: 'pane:ruler-and-paste-chip',
    surface: 'side-pane',
    label: 'Ruler tab-stop cycle button & PasteOptionsChip',
    context: 'body-caret',
    action: 'pane-ruler',
  },

  {
    id: 'app-menu:open-recent',
    surface: 'app-menu',
    label: 'File > Open Recent slot',
    context: 'body-caret',
    action: 'menu-open-recent',
    outOfScope: OOS.browserCannot(
      'standalone browser page cannot reopen arbitrary files from Open Recent',
    ),
  },
  {
    id: 'app-menu:close',
    surface: 'app-menu',
    label: 'File > Close slot (Cmd/Ctrl+W)',
    context: 'body-caret',
    action: 'menu-close',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('closing the tab/window is owned by the browser'),
  },
  {
    id: 'app-menu:toggle-fullscreen',
    surface: 'app-menu',
    label: 'View > Enter Full Screen role',
    context: 'body-caret',
    action: 'menu-fullscreen',
  },
  {
    id: 'app-menu:window-head-tail',
    surface: 'app-menu',
    label: 'Window > Minimize / Zoom / Bring All to Front / Minimize All / Zoom All',
    context: 'body-caret',
    action: 'menu-window-slots',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('arranging, merging and minimising windows'),
  },
  {
    id: 'app-menu:shell-settings',
    surface: 'app-menu',
    label: 'App/Tools > Shell Settings… slot',
    context: 'body-caret',
    action: 'menu-shell-settings',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot(
      'desktop Settings window is replaced by embedding settings and Help > Forget My Settings',
    ),
  },
  {
    id: 'app-menu:check-for-updates',
    surface: 'app-menu',
    label: 'Help > Check for Updates…',
    context: 'body-caret',
    action: 'menu-updates',
    expectedAbsent: true,
    outOfScope: OOS.builtInAi('auto-updater is disabled in the browser'),
  },
  {
    id: 'app-menu:about',
    surface: 'app-menu',
    label: 'Help > About (About GenOffice vs About Clara Office)',
    context: 'body-caret',
    action: 'menu-about',
    outOfScope: OOS.branding(
      'product branding shows About Clara Office instead of About GenOffice',
    ),
  },
  {
    id: 'app-menu:macos-app-roles',
    surface: 'app-menu',
    label: 'App Menu > macOS system roles (Services, Hide, Hide Others, Show All, Quit)',
    context: 'body-caret',
    action: 'menu-macos-roles',
    expectedAbsent: true,
    outOfScope: OOS.browserCannot('OS application menu roles are owned by the browser'),
  },
]

export interface ExtraActionResult {
  controlPresent: boolean
  controlEnabled?: boolean
  note?: string
}

async function clickTab(page: Page, tab: string): Promise<boolean> {
  const el = page.locator(`.ribbon-tab[data-tab="${tab}"]`).first()
  if ((await el.count()) === 0 || !(await el.isVisible())) return false
  const alreadyActive = await el.evaluate((node) => node.classList.contains('active'))
  if (!alreadyActive) {
    await el.click()
    await page.waitForTimeout(150)
  }
  return true
}

export async function runExtraAction(
  session: ParitySession,
  spec: ExtraControlSpec,
  menuEntries: MenuEntryInfo[],
): Promise<ExtraActionResult> {
  const { page } = session
  const hasMenu = (pattern: RegExp) => menuEntries.some((m) => pattern.test(m.label))

  switch (spec.action) {
    case 'qat-autosave': {
      const toggle = page.locator('.autosave-toggle').first()
      if (!(await toggle.isVisible())) return { controlPresent: false }
      await toggle.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-tab-switch': {
      const ok = await clickTab(page, 'layout')
      if (!ok) return { controlPresent: false }
      await page.locator('.ribbon-tab[data-tab="layout"]').dblclick()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-comments-mode': {
      const caret = page.locator('.ribbon-mode-split .mode-menu-wrap button').first()
      if ((await caret.count()) === 0) return { controlPresent: false }
      await caret.click()
      await page.waitForTimeout(150)
      const listOpt = page.locator('.mode-menu button').filter({ hasText: /List/i }).first()
      if ((await listOpt.count()) > 0) await listOpt.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-document-mode': {
      const modeBtn = page
        .locator('.ribbon-mode-btn')
        .filter({ hasText: /Editing/i })
        .first()
      if ((await modeBtn.count()) === 0) return { controlPresent: false }
      await modeBtn.click()
      await page.waitForTimeout(150)
      const viewing = page
        .locator('.mode-menu button')
        .filter({ hasText: /Viewing/i })
        .first()
      if ((await viewing.count()) > 0) await viewing.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-format-painter': {
      await session.sendMenuCommand('bold')
      await page.waitForTimeout(120)
      await clickTab(page, 'home')
      const painter = page.locator('button[data-tip*="Format Painter"]').first()
      if ((await painter.count()) === 0) return { controlPresent: false }
      await painter.click({ force: true })
      await page.waitForTimeout(150)
      const targetPara = page.locator('.ProseMirror p', { hasText: 'Bravo quick' }).first()
      if ((await targetPara.count()) > 0) await targetPara.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: await painter.isEnabled() }
    }
    case 'ribbon-home-borders': {
      await clickTab(page, 'home')
      const btn = page.locator('button[data-tip*="Borders"], button[aria-label*="Borders"]').last()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click({ force: true })
      await page.waitForTimeout(150)
      const opt = page.locator('.borders-menu button:visible, .spacing-menu button:visible').first()
      if ((await opt.count()) === 0) return { controlPresent: false }
      await opt.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-insert-equation-preset': {
      await clickTab(page, 'insert')
      const btn = page
        .locator('button.rb-big')
        .filter({ hasText: /^Equation$/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      const preset = page.locator('.equation-gallery-item:visible').first()
      if ((await preset.count()) === 0) return { controlPresent: false }
      await preset.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-draw-pens': {
      const ok = await clickTab(page, 'draw')
      if (!ok) return { controlPresent: false }
      const penSlot = page.locator('.ink-pen-slot').first()
      if ((await penSlot.count()) === 0) return { controlPresent: false }
      await penSlot.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-design-page-border': {
      const ok = await clickTab(page, 'design')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /Page Borders/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const item = page
        .locator('.rb-drop button, .layout-menu button')
        .filter({ hasText: /Page Border/i })
        .last()
      if ((await item.count()) > 0) await item.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-layout-custom-margins': {
      const ok = await clickTab(page, 'layout')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /Margins/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const item = page
        .locator('.rb-drop button, .layout-menu button')
        .filter({ hasText: /Custom Margins/i })
        .first()
      if ((await item.count()) > 0) await item.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-layout-paper-size': {
      const ok = await clickTab(page, 'layout')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /^Size$/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const item = page
        .locator('.rb-drop button, .layout-menu button')
        .filter({ hasText: /More Paper Sizes/i })
        .first()
      if ((await item.count()) > 0) await item.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-layout-indent-spacing': {
      const ok = await clickTab(page, 'layout')
      if (!ok) return { controlPresent: false }
      const input = page
        .locator(
          '.ribbon input[type="text"]:visible:not([disabled]), .ribbon input[type="number"]:visible:not([disabled])',
        )
        .first()
      if ((await input.count()) === 0) return { controlPresent: false }
      await input.fill('0.5')
      await input.press('Enter')
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-layout-align-frame': {
      const ok = await clickTab(page, 'layout')
      if (!ok) return { controlPresent: false }
      const alignBtn = page
        .locator('button')
        .filter({ hasText: /^Align$/i })
        .first()
      if ((await alignBtn.count()) === 0) return { controlPresent: false }
      await alignBtn.click()
      await page.waitForTimeout(150)
      const opt = page
        .locator('.layout-menu button, .rb-drop button')
        .filter({ hasText: /Align to Margin/i })
        .first()
      if ((await opt.count()) > 0) await opt.click()
      await page.waitForTimeout(150)
      const rightOpt = page
        .locator('.layout-menu button, .rb-drop button')
        .filter({ hasText: /Align Right/i })
        .first()
      if ((await rightOpt.count()) > 0) await rightOpt.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-references-add-source': {
      const ok = await clickTab(page, 'references')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /Insert Citation/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const addBtn = page
        .locator('.layout-menu button, .rb-drop button')
        .filter({ hasText: /Add New Source/i })
        .first()
      if ((await addBtn.count()) > 0) await addBtn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-mailings-nav': {
      const ok = await clickTab(page, 'mailings')
      if (!ok) return { controlPresent: false }
      await session.sendMenuCommand('mailings-preview-results')
      await page.waitForTimeout(200)
      const recInput = page.locator('.mailings-field input').first()
      const beforeRec = (await recInput.count()) > 0 ? await recInput.inputValue() : ''
      const nextBtn = page.locator('button[aria-label*="Next"], button[data-tip*="Next"]').first()
      if ((await nextBtn.count()) === 0) return { controlPresent: false }
      if (await nextBtn.isEnabled()) await nextBtn.click()
      await page.waitForTimeout(150)
      const afterRec = (await recInput.count()) > 0 ? await recInput.inputValue() : ''
      return {
        controlPresent: true,
        controlEnabled: await nextBtn.isEnabled(),
        ...(beforeRec !== afterRec ? { note: `record ${beforeRec}->${afterRec}` } : {}),
      }
    }
    case 'ribbon-view-switch-tabs': {
      const ok = await clickTab(page, 'view')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /Switch (Tabs|Windows)/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      const count = await page.locator('.layout-menu button').count()
      await page.keyboard.press('Escape')
      return { controlPresent: true, controlEnabled: true, note: `${count} tab entries` }
    }
    case 'ribbon-zotero-tab': {
      const tab = page.locator('.ribbon-tab[data-tab="zotero"]')
      return { controlPresent: (await tab.count()) > 0 }
    }
    case 'ribbon-table-design': {
      const ok = await clickTab(page, 'tableDesign')
      if (!ok) return { controlPresent: false }
      const shading = page
        .locator('button')
        .filter({ hasText: /Shading/i })
        .first()
      if ((await shading.count()) === 0) return { controlPresent: false }
      await shading.click()
      await page.waitForTimeout(150)
      const swatch = page.locator('.gcp-swatch:visible').nth(4)
      if ((await swatch.count()) === 0) return { controlPresent: false }
      await swatch.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-table-layout': {
      const ok = await clickTab(page, 'tableLayout')
      if (!ok) return { controlPresent: false }
      const btn = page
        .locator('button')
        .filter({ hasText: /Cell Margins/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-picture-size': {
      const ok = await clickTab(page, 'pictureFormat')
      if (!ok) return { controlPresent: false }
      const reset = page
        .locator('button')
        .filter({ hasText: /Reset Size/i })
        .first()
      if ((await reset.count()) === 0) return { controlPresent: false }
      const input = page
        .locator(
          '.ribbon input[type="text"]:visible:not([disabled]), .ribbon input[type="number"]:visible:not([disabled])',
        )
        .first()
      if ((await input.count()) > 0) {
        await input.fill('2')
        await input.press('Enter')
        await page.waitForTimeout(150)
      }
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-shape-format': {
      const ok = await clickTab(page, 'shapeFormat')
      if (!ok) return { controlPresent: false }
      const fill = page
        .locator('button')
        .filter({ hasText: /Shape Fill/i })
        .first()
      if ((await fill.count()) === 0) return { controlPresent: false }
      await fill.click({ force: true })
      await page.waitForTimeout(150)
      const swatch = page.locator('.gcp-swatch:visible').nth(4)
      if ((await swatch.count()) === 0) return { controlPresent: false }
      await swatch.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-story-bar': {
      await session.sendMenuCommand('view-mode', 'story')
      await page.waitForTimeout(200)
      const focusBtn = page.locator('button').filter({ hasText: /Focus/i }).first()
      if ((await focusBtn.count()) === 0) return { controlPresent: false }
      await focusBtn.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-spell-language': {
      const rect = await page.evaluate(() => {
        const walker = document.createTreeWalker(
          document.querySelector('.ProseMirror')!,
          NodeFilter.SHOW_TEXT,
        )
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const idx = (n.nodeValue ?? '').indexOf('mispelled')
          if (idx >= 0) {
            const range = document.createRange()
            range.setStart(n, idx)
            range.setEnd(n, idx + 9)
            const r = range.getBoundingClientRect()
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          }
        }
        return null
      })
      if (!rect) return { controlPresent: false }
      await page.mouse.click(rect.x, rect.y, { button: 'right' })
      await page.waitForTimeout(200)
      const lang = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Language/i })
        .first()
      const present = (await lang.count()) > 0
      await page.keyboard.press('Escape')
      return {
        controlPresent: present,
        note: present ? 'Language submenu visible' : 'no spell mark on side',
      }
    }
    case 'ctx-revision-range': {
      const rev = page.locator('.doc-ins, .doc-del, ins[data-rev-id], del[data-rev-id]').first()
      if ((await rev.count()) === 0) return { controlPresent: false }
      await rev.click({ button: 'right' })
      await page.waitForTimeout(200)
      const accept = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Accept/i })
        .first()
      if ((await accept.count()) === 0) return { controlPresent: false }
      await accept.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-picture-view': {
      const img = page.locator('.ProseMirror img:not(.ProseMirror-separator)').first()
      if ((await img.count()) === 0) return { controlPresent: false }
      await img.click({ button: 'right' })
      await page.waitForTimeout(200)
      const view = page
        .locator('.ctx-menu button')
        .filter({ hasText: /View Image/i })
        .first()
      if ((await view.count()) === 0) return { controlPresent: false }
      await view.click()
      await page.waitForTimeout(200)
      const openViewer =
        (await page.locator('.image-viewer, .img-viewer, [role="dialog"]').count()) > 0
      await page.keyboard.press('Escape')
      return {
        controlPresent: true,
        controlEnabled: true,
        note: openViewer ? 'opened image viewer' : 'clicked View Image',
      }
    }
    case 'ctx-hyperlink-remove': {
      const link = page.locator('.ProseMirror a').first()
      if ((await link.count()) === 0) return { controlPresent: false }
      await link.click({ button: 'right' })
      await page.waitForTimeout(200)
      const rem = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Remove Hyperlink/i })
        .first()
      if ((await rem.count()) === 0) return { controlPresent: false }
      await rem.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-redact': {
      const rect = await page.evaluate(() => {
        const sel = window.getSelection()
        if (!sel || sel.rangeCount === 0) return null
        const r = sel.getRangeAt(0).getBoundingClientRect()
        return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
      })
      if (!rect) return { controlPresent: false }
      await page.mouse.click(rect.x, rect.y, { button: 'right' })
      await page.waitForTimeout(200)
      const hide = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Hide.*AI/i })
        .first()
      if ((await hide.count()) === 0 || !(await hide.isEnabled())) return { controlPresent: false }
      await hide.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-field-toggle': {
      const fld = page
        .locator('.ProseMirror .doc-field-text, .ProseMirror [data-instr-field]')
        .first()
      if ((await fld.count()) === 0) return { controlPresent: false }
      await fld.click({ button: 'right' })
      await page.waitForTimeout(200)
      const tog = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Toggle Field Codes/i })
        .first()
      if ((await tog.count()) === 0) return { controlPresent: false }
      await tog.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-list-restart': {
      const li = page
        .locator('.ProseMirror')
        .getByText('Numbered item two', { exact: false })
        .first()
      if ((await li.count()) === 0) return { controlPresent: false }
      await li.click()
      await page.waitForTimeout(150)
      await li.click({ button: 'right' })
      await page.waitForTimeout(200)
      const item = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Restart at 1|Restart Numbering/i })
        .first()
      if ((await item.count()) === 0) return { controlPresent: false }
      await item.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-ai-entries': {
      const p = page.locator('.ProseMirror p', { hasText: 'quick brown' }).first()
      await p.click({ button: 'right' })
      await page.waitForTimeout(200)
      const ai = page.locator('.ctx-menu button').filter({ hasText: /Synonyms|Translate/i })
      const present = (await ai.count()) > 0
      await page.keyboard.press('Escape')
      return { controlPresent: present }
    }
    case 'ctx-nav-menu': {
      await session.sendMenuCommand('toggle-navigation')
      await page.waitForTimeout(200)
      const item = page.locator('.nav-pane .nav-heading, .nav-pane [role="treeitem"]').first()
      if ((await item.count()) === 0) return { controlPresent: false }
      await item.click({ button: 'right' })
      await page.waitForTimeout(200)
      const demote = page
        .locator('.ctx-menu button, .nav-ctx-menu button')
        .filter({ hasText: /Demote/i })
        .first()
      if ((await demote.count()) === 0) return { controlPresent: false }
      await demote.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-styles-menu': {
      await session.sendMenuCommand('styles-pane')
      await page.waitForTimeout(200)
      const row = page
        .locator('.styles-pane .style-row, .styles-pane button')
        .filter({ hasText: /Heading 1/i })
        .first()
      if ((await row.count()) === 0) return { controlPresent: false }
      await row.click({ button: 'right' })
      await page.waitForTimeout(200)
      const selAll = page
        .locator('.ctx-menu button')
        .filter({ hasText: /Select All/i })
        .first()
      if ((await selAll.count()) === 0) return { controlPresent: false }
      await selAll.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ctx-native-input':
      return { controlPresent: session.side === 'desktop' }
    case 'status-page': {
      const el = page.locator('.status-page').first()
      if ((await el.count()) === 0) return { controlPresent: false }
      await el.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-word-count': {
      const el = page.locator('.status-wordcount').first()
      if ((await el.count()) === 0) return { controlPresent: false }
      await el.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-track-changes': {
      const el = page.locator('.status-track').first()
      if ((await el.count()) === 0) return { controlPresent: false }
      await el.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-views': {
      const btns = page.locator('.status-view-btn')
      if ((await btns.count()) < 2) return { controlPresent: false }
      await btns.nth(1).click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-zoom': {
      const plus = page.locator('.zoom-btn').last()
      if ((await plus.count()) === 0) return { controlPresent: false }
      await plus.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-nav': {
      await session.sendMenuCommand('toggle-navigation')
      await page.waitForTimeout(200)
      const search = page.locator('.nav-search-input').first()
      if ((await search.count()) === 0) return { controlPresent: false }
      await search.fill('quick')
      await search.press('Enter')
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-styles': {
      await session.sendMenuCommand('styles-pane')
      await page.waitForTimeout(200)
      const search = page.locator('.styles-pane-search').first()
      if ((await search.count()) === 0) return { controlPresent: false }
      await search.fill('Heading')
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-find': {
      await session.sendMenuCommand('find')
      await page.waitForTimeout(200)
      const input = page.locator('.find-panel input').first()
      if ((await input.count()) === 0) return { controlPresent: false }
      await input.fill('quick')
      const hi = page.locator('.find-panel input[name="find-highlight-all"]').first()
      if ((await hi.count()) > 0) await hi.check().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-comments': {
      await session.sendMenuCommand('show-comments')
      await page.waitForTimeout(200)
      const pane = page.locator('.comments-pane, .comment-card, .margin-comment, [data-comment-id]')
      return { controlPresent: (await pane.count()) > 0 }
    }
    case 'pane-reviewing': {
      await session.sendMenuCommand('review-pane')
      await page.waitForTimeout(200)
      const row = page.locator('.review-pane .review-row').first()
      if ((await row.count()) > 0) await row.hover().catch(() => {})
      const accept = page
        .locator('.review-pane button')
        .filter({ hasText: /Accept|✓/i })
        .first()
      if ((await accept.count()) === 0)
        return { controlPresent: (await page.locator('.review-pane').count()) > 0 }
      await accept.click({ force: true })
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'pane-selection': {
      await session.sendMenuCommand('format-selection-pane')
      await page.waitForTimeout(200)
      const pane = page.locator('.selection-pane:visible')
      const present = (await pane.count()) > 0
      const row = pane.locator('.selection-pane-row').first()
      if (present && (await row.count()) > 0) await row.click().catch(() => {})
      await page.waitForTimeout(150)
      return { controlPresent: present, controlEnabled: present }
    }
    case 'pane-citations': {
      await session.sendMenuCommand('citations-pane')
      await page.waitForTimeout(200)
      return { controlPresent: (await page.locator('.citations-pane').count()) > 0 }
    }
    case 'pane-zotero':
      return {
        controlPresent:
          (await page.locator('.zotero-library-pane, .zotero-quick-cite').count()) > 0,
      }
    case 'pane-ai':
      return { controlPresent: (await page.locator('.ai-dock, .ai-ask-popover').count()) > 0 }
    case 'pane-ruler': {
      if ((await page.locator('.ruler-tab-type').count()) === 0) {
        await session.sendMenuCommand('toggle-ruler')
        await page.waitForTimeout(150)
      }
      const btn = page.locator('.ruler-tab-type').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const before = (await btn.innerText()).trim()
      await btn.click()
      await page.waitForTimeout(150)
      const after = (await btn.innerText()).trim()
      return { controlPresent: true, controlEnabled: true, note: `tab-stop ${before}->${after}` }
    }
    case 'menu-open-recent': {
      const entries = menuEntries.filter((m) => /Open Recent/i.test(m.label))
      const enabledCount = entries.filter((m) => m.enabled).length
      return {
        controlPresent: entries.length > 0,
        controlEnabled: enabledCount > 0,
        note:
          session.side === 'desktop'
            ? `Open Recent submenu (${entries.length} items)`
            : 'Open Recent cannot reopen local files after closing the tab',
      }
    }
    case 'menu-close':
      return { controlPresent: hasMenu(/File > Close$/i) }
    case 'menu-fullscreen': {
      const present = hasMenu(/Full Screen/i)
      return {
        controlPresent: present,
        note: present ? 'Full Screen menu entry present' : 'absent',
      }
    }
    case 'menu-window-slots':
      return { controlPresent: hasMenu(/Window > (Minimize|Zoom|Bring All to Front)/i) }
    case 'menu-shell-settings':
      return { controlPresent: hasMenu(/> Settings…$/i) }
    case 'menu-updates':
      return { controlPresent: hasMenu(/Check for Updates/i) }
    case 'menu-about': {
      const entry = menuEntries.find((m) => /Help > About/i.test(m.label))
      return {
        controlPresent: Boolean(entry),
        note: entry ? `menu label: ${entry.label}` : 'absent',
      }
    }
    case 'menu-macos-roles':
      return {
        controlPresent: hasMenu(
          /> (Hide (?:GenOffice|Clara Office|Others)|Show All|Quit (?:GenOffice|Clara Office)|Services)$/i,
        ),
      }
    default:
      return { controlPresent: false }
  }
}
