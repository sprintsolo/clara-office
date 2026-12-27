import {
  clickNodeOnStage,
  selectSlideAndElement,
  type MenuEntryInfo,
  type SlidesParitySession,
} from './harness.ts'
import type { OutOfScopeReason, SlidesExtraSpec } from './types.ts'

const oos = (bucket: OutOfScopeReason['bucket'], summary: string): OutOfScopeReason => ({
  bucket,
  summary,
})

export const SLIDES_EXTRA_CONTROLS: readonly SlidesExtraSpec[] = [
  {
    id: 'qat:save',
    surface: 'qat',
    label: 'QAT Save button',
    context: 'slide-undo-ready',
    action: 'qat-save',
  },
  {
    id: 'qat:undo',
    surface: 'qat',
    label: 'QAT Undo button',
    context: 'slide-undo-ready',
    action: 'qat-undo',
  },
  {
    id: 'qat:redo',
    surface: 'qat',
    label: 'QAT Redo button',
    context: 'slide-redo-ready',
    action: 'qat-redo',
  },
  {
    id: 'qat:autosave',
    surface: 'qat',
    label: 'QAT AutoSave toggle',
    context: 'slide-canvas',
    action: 'qat-autosave',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'every AutoSave of a standalone page is a download'),
  },

  {
    id: 'ribbon:tab-switch-and-collapse',
    surface: 'ribbon',
    label: 'Ribbon tab switch and collapse toggle',
    context: 'slide-canvas',
    action: 'ribbon-tab-switch',
  },
  {
    id: 'ribbon:home-font-bold-color',
    surface: 'ribbon',
    label: 'Home tab Bold & font size controls',
    context: 'slide-title',
    action: 'ribbon-home-font',
  },
  {
    id: 'ribbon:home-layout-dropdown',
    surface: 'ribbon',
    label: 'Home tab Layout picker',
    context: 'slide-canvas',
    action: 'ribbon-home-layout',
  },
  {
    id: 'ribbon:insert-shape-gallery',
    surface: 'ribbon',
    label: 'Insert tab Shapes gallery',
    context: 'slide-canvas',
    action: 'ribbon-insert-shape',
  },
  {
    id: 'ribbon:draw-pen-tool',
    surface: 'ribbon',
    label: 'Draw tab Pen tool toggle',
    context: 'slide-canvas',
    action: 'ribbon-draw-pen',
  },
  {
    id: 'ribbon:design-theme-gallery',
    surface: 'ribbon',
    label: 'Design tab Theme preset gallery',
    context: 'slide-canvas',
    action: 'ribbon-design-theme',
  },
  {
    id: 'ribbon:transitions-gallery',
    surface: 'ribbon',
    label: 'Transitions tab Transition preset & Apply to All',
    context: 'slide-canvas',
    action: 'ribbon-transitions-apply',
  },
  {
    id: 'ribbon:animations-gallery',
    surface: 'ribbon',
    label: 'Animations tab Entrance effect button',
    context: 'slide-shape',
    action: 'ribbon-animations-add',
  },
  {
    id: 'ribbon:slideshow-tab-controls',
    surface: 'ribbon',
    label: 'Slide Show tab Hide Slide button',
    context: 'slide-canvas',
    action: 'ribbon-slideshow-hide',
  },
  {
    id: 'ribbon:record-tab-controls',
    surface: 'ribbon',
    label: 'Record tab Record from Beginning button',
    context: 'slide-canvas',
    action: 'ribbon-record-start',
  },
  {
    id: 'ribbon:review-ai-proofread',
    surface: 'ribbon',
    label: 'Review tab AI Proofread button',
    context: 'slide-canvas',
    action: 'ribbon-review-ai-proofread',
    expectedAbsent: true,
    outOfScope: oos('built-in-ai', 'built-in AI proofreading is removed in browser'),
  },
  {
    id: 'ribbon:review-comment-btn',
    surface: 'ribbon',
    label: 'Review tab New Comment button',
    context: 'slide-canvas',
    action: 'ribbon-review-comment',
  },
  {
    id: 'ribbon:view-ruler-grid-guides',
    surface: 'ribbon',
    label: 'View tab Ruler checkbox',
    context: 'slide-canvas',
    action: 'ribbon-view-ruler',
  },
  {
    id: 'ribbon:contextual-shape-format',
    surface: 'ribbon',
    label: 'Contextual Shape Format tab control',
    context: 'slide-shape',
    action: 'ribbon-ctx-shape-format',
  },
  {
    id: 'ribbon:contextual-picture-format-compress',
    surface: 'ribbon',
    label: 'Contextual Picture Format tab Compress Pictures dialog',
    context: 'slide-picture',
    action: 'ribbon-ctx-picture-compress',
    dialog: 'compress-pictures',
  },
  {
    id: 'ribbon:contextual-table-design',
    surface: 'ribbon',
    label: 'Contextual Table Design tab style preset',
    context: 'slide-table',
    action: 'ribbon-ctx-table-design',
  },
  {
    id: 'ribbon:contextual-table-layout',
    surface: 'ribbon',
    label: 'Contextual Table Layout tab Insert Below button',
    context: 'slide-table',
    action: 'ribbon-ctx-table-layout',
  },
  {
    id: 'ribbon:contextual-chart-design',
    surface: 'ribbon',
    label: 'Contextual Chart Design tab Edit Data dialog',
    context: 'slide-chart',
    action: 'ribbon-ctx-chart-design',
    dialog: 'chart-data',
  },
  {
    id: 'ribbon:contextual-smartart-design',
    surface: 'ribbon',
    label: 'Contextual SmartArt Design tab Right to Left button',
    context: 'slide-smartart',
    action: 'ribbon-ctx-smartart-design',
  },
  {
    id: 'ribbon:contextual-model3d-format',
    surface: 'ribbon',
    label: 'Contextual 3D Model Format tab view preset',
    context: 'slide-model3d',
    action: 'ribbon-ctx-model3d-format',
  },

  {
    id: 'ctx:thumbnail',
    surface: 'context-menu',
    label: 'Slide thumbnail right-click menu',
    context: 'slide-canvas',
    action: 'ctx-thumb',
  },
  {
    id: 'ctx:thumbnail-gap',
    surface: 'context-menu',
    label: 'Thumbnail list blank gap right-click menu',
    context: 'slide-canvas',
    action: 'ctx-gap',
  },
  {
    id: 'ctx:section-header',
    surface: 'context-menu',
    label: 'Section header right-click menu',
    context: 'slide-section',
    action: 'ctx-section',
  },
  {
    id: 'ctx:canvas',
    surface: 'context-menu',
    label: 'Blank slide canvas right-click menu',
    context: 'slide-canvas',
    action: 'ctx-canvas',
  },
  {
    id: 'ctx:shape',
    surface: 'context-menu',
    label: 'Shape object right-click menu',
    context: 'slide-shape',
    action: 'ctx-shape',
  },
  {
    id: 'ctx:text-editing',
    surface: 'context-menu',
    label: 'Text editing right-click menu',
    context: 'slide-text-editing',
    action: 'ctx-text',
  },
  {
    id: 'ctx:picture',
    surface: 'context-menu',
    label: 'Picture object right-click menu',
    context: 'slide-picture',
    action: 'ctx-picture',
  },
  {
    id: 'ctx:table-cell',
    surface: 'context-menu',
    label: 'Table cell right-click menu',
    context: 'slide-table',
    action: 'ctx-table-cell',
  },
  {
    id: 'ctx:chart',
    surface: 'context-menu',
    label: 'Chart object right-click menu',
    context: 'slide-chart',
    action: 'ctx-chart',
  },
  {
    id: 'ctx:path-point',
    surface: 'context-menu',
    label: 'Motion path Edit Points right-click menu',
    context: 'slide-shape',
    action: 'ctx-path-point',
  },
  {
    id: 'ctx:slide-show',
    surface: 'context-menu',
    label: 'Slide Show right-click menu',
    context: 'slide-canvas',
    action: 'ctx-slide-show',
  },
  {
    id: 'ctx:ai-translate',
    surface: 'context-menu',
    label: 'Context menu Translate… (built-in AI)',
    context: 'slide-shape',
    action: 'ctx-ai-translate',
    expectedAbsent: true,
    outOfScope: oos(
      'built-in-ai',
      'built-in AI Translate context menu entry is removed in browser',
    ),
  },

  {
    id: 'status:slide-counter',
    surface: 'status-bar',
    label: 'Status bar slide counter readout',
    context: 'slide-canvas',
    action: 'status-slide-counter',
  },
  {
    id: 'status:notes-toggle',
    surface: 'status-bar',
    label: 'Status bar Notes pane toggle',
    context: 'slide-canvas',
    action: 'status-notes-toggle',
  },
  {
    id: 'status:play-button',
    surface: 'status-bar',
    label: 'Status bar Slide Show play button',
    context: 'slide-canvas',
    action: 'status-play-button',
  },
  {
    id: 'status:zoom-controls',
    surface: 'status-bar',
    label: 'Status bar zoom in/out controls',
    context: 'slide-canvas',
    action: 'status-zoom-controls',
  },

  {
    id: 'pane:format-shape',
    surface: 'side-pane',
    label: 'Format Shape side pane',
    context: 'slide-shape',
    action: 'pane-format-shape',
  },
  {
    id: 'pane:format-background',
    surface: 'side-pane',
    label: 'Format Background side pane',
    context: 'slide-canvas',
    action: 'pane-format-background',
  },
  {
    id: 'pane:animation',
    surface: 'side-pane',
    label: 'Animation Pane',
    context: 'slide-animated',
    action: 'pane-animation',
  },
  {
    id: 'pane:comments',
    surface: 'side-pane',
    label: 'Comments side pane',
    context: 'slide-canvas',
    action: 'pane-comments',
  },
  {
    id: 'pane:selection',
    surface: 'side-pane',
    label: 'Selection Pane',
    context: 'slide-canvas',
    action: 'pane-selection',
  },
  {
    id: 'pane:reuse-slides',
    surface: 'side-pane',
    label: 'Reuse Slides side pane',
    context: 'slide-canvas',
    action: 'pane-reuse-slides',
    nativeFile: 'pptx-reuse',
  },
  {
    id: 'pane:smartart-text',
    surface: 'side-pane',
    label: 'SmartArt Text side pane',
    context: 'slide-canvas',
    action: 'pane-smartart-text',
  },
  {
    id: 'pane:thesaurus',
    surface: 'side-pane',
    label: 'Thesaurus side pane',
    context: 'slide-text-editing',
    action: 'pane-thesaurus',
  },

  {
    id: 'app-menu:new-presentation',
    surface: 'app-menu',
    label: 'File > New Presentation slot',
    context: 'slide-canvas',
    action: 'app-menu-new-presentation',
  },
  {
    id: 'app-menu:open-recent',
    surface: 'app-menu',
    label: 'File > Open Recent slot',
    context: 'slide-canvas',
    action: 'app-menu-open-recent',
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'standalone browser page cannot reopen arbitrary files from Open Recent',
    ),
  },
  {
    id: 'app-menu:open-new-window',
    surface: 'app-menu',
    label: 'File > Open in New Window slot',
    context: 'slide-canvas',
    action: 'app-menu-open-new-window',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'multi-window co-editing on one disk file is desktop-only'),
  },
  {
    id: 'app-menu:close',
    surface: 'app-menu',
    label: 'File > Close slot',
    context: 'slide-canvas',
    action: 'app-menu-close',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'closing the tab/window is owned by the browser'),
  },
  {
    id: 'app-menu:select-all',
    surface: 'app-menu',
    label: 'Edit > Select All role',
    context: 'slide-canvas',
    action: 'app-menu-select-all',
  },
  {
    id: 'app-menu:settings',
    surface: 'app-menu',
    label: 'Settings menu slot',
    context: 'slide-canvas',
    action: 'app-menu-settings',
    expectedAbsent: true,
    outOfScope: oos(
      'browser-cannot',
      'desktop Settings window is replaced by embedding settings and Help > Forget My Settings',
    ),
  },
  {
    id: 'app-menu:dev-tools',
    surface: 'app-menu',
    label: 'View > Toggle Developer Tools slot',
    context: 'slide-canvas',
    action: 'app-menu-dev-tools',
    expectedAbsent: true,
    outOfScope: oos('browser-cannot', 'developer tools are owned by the browser'),
  },
  {
    id: 'app-menu:window-items',
    surface: 'app-menu',
    label: 'Window menu slot (Minimize / Zoom / Front)',
    context: 'slide-canvas',
    action: 'app-menu-window-items',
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
    context: 'slide-canvas',
    action: 'app-menu-about',
    outOfScope: oos(
      'branding',
      'product branding shows About Clara Office instead of About GenOffice',
    ),
  },
]

export interface SlidesExtraActionResult {
  controlPresent: boolean
  controlEnabled?: boolean
  note?: string
}

async function clickRibbonTab(session: SlidesParitySession, name: RegExp): Promise<boolean> {
  const tab = session.page
    .locator('.ribbon-tab:not(.ribbon-tab-file)')
    .filter({ hasText: name })
    .first()
  if ((await tab.count()) === 0) return false
  const isActive = await tab.evaluate((el) => el.classList.contains('active'))
  const isCollapsed = await session.page.evaluate(() =>
    Boolean(document.querySelector('.ribbon.ribbon-collapsed')),
  )
  if (!isActive || isCollapsed) {
    await tab.click()
    await session.page.waitForTimeout(150)
  }
  return true
}

async function readContextMenuLabels(
  session: SlidesParitySession,
  opts: { includeBuiltInAi?: boolean } = {},
): Promise<string[]> {
  const menu = session.page.locator('.ctx-menu').first()
  const visible = await menu.waitFor({ state: 'visible', timeout: 2500 }).then(
    () => true,
    () => false,
  )
  if (!visible) return []
  const labels = await menu.locator('.ctx-item').evaluateAll((els) =>
    els.map((el) => {
      const text = (el.querySelector('.ctx-label')?.textContent ?? el.textContent ?? '').trim()
      const dis = el.hasAttribute('disabled') || el.classList.contains('disabled')
      return dis ? `${text}[disabled]` : text
    }),
  )
  await session.page.keyboard.press('Escape')
  await session.page.waitForTimeout(100)
  // General ctx:* rows exclude Translate… because that built-in-ai entry is tracked in ctx:ai-translate.
  return opts.includeBuiltInAi ? labels : labels.filter((l) => !/Translate/i.test(l))
}

export async function runSlidesExtraAction(
  session: SlidesParitySession,
  spec: SlidesExtraSpec,
  menuEntries: MenuEntryInfo[],
): Promise<SlidesExtraActionResult> {
  const { page } = session

  switch (spec.action) {
    case 'qat-save': {
      const btn = page.locator('.ribbon button.qa-btn[aria-label*="Save"]').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = !(await btn.isDisabled())
      if (enabled) await btn.click()
      await page.waitForTimeout(300)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-undo': {
      const btn = page.locator('.ribbon button.qa-btn[aria-label*="Undo"]').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = !(await btn.isDisabled())
      if (enabled) await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-redo': {
      const btn = page.locator('.ribbon button.qa-btn[aria-label*="Redo"]').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      const enabled = !(await btn.isDisabled())
      if (enabled) await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: enabled }
    }
    case 'qat-autosave': {
      const toggle = page.locator('label.autosave-toggle').first()
      const visible = (await toggle.count()) > 0 && (await toggle.isVisible())
      return { controlPresent: visible, controlEnabled: visible }
    }
    case 'ribbon-tab-switch': {
      const ok = await clickRibbonTab(session, /^Insert$/i)
      if (!ok) return { controlPresent: false }
      const tab = page
        .locator('.ribbon-tab')
        .filter({ hasText: /^Insert$/i })
        .first()
      await tab.dblclick()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-font': {
      if (!(await clickRibbonTab(session, /^Home$/i))) return { controlPresent: false }
      const bold = page
        .locator('.ribbon-body button[data-tip*="Bold"], .ribbon-body button[aria-label*="Bold"]')
        .first()
      if ((await bold.count()) === 0) return { controlPresent: false }
      await bold.click()
      await page.waitForTimeout(120)
      const grow = page
        .locator(
          '.ribbon-body button[data-tip*="Increase Font Size"], .ribbon-body button[aria-label*="Increase Font Size"]',
        )
        .first()
      if ((await grow.count()) > 0 && !(await grow.isDisabled())) {
        await grow.click()
      }
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-home-layout': {
      if (!(await clickRibbonTab(session, /^Home$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /^Layout$/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const pick = page.locator('.rb-drop button, .layout-card').nth(1)
      if ((await pick.count()) > 0) await pick.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-insert-shape': {
      if (!(await clickRibbonTab(session, /^Insert$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /^Shapes$/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(150)
      const shapeBtn = page.locator('.shape-gallery button, .rb-drop button').first()
      if ((await shapeBtn.count()) > 0) await shapeBtn.click()
      await page.waitForTimeout(150)
      const box = await page.locator('.stage-rel').first().boundingBox()
      if (box) {
        await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4, { steps: 3 })
        await page.mouse.up()
        await page.waitForTimeout(200)
      }
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-draw-pen': {
      if (!(await clickRibbonTab(session, /^Draw$/i))) return { controlPresent: false }
      const pen = page.locator('.ribbon-body .ink-pen-slot').first()
      if ((await pen.count()) === 0) return { controlPresent: false }
      await pen.click()
      await page.waitForTimeout(150)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-design-theme': {
      if (!(await clickRibbonTab(session, /^Design$/i))) return { controlPresent: false }
      const themeBtn = page.locator('.ribbon-body .theme-card, .ribbon-body .theme-thumb').nth(1)
      if ((await themeBtn.count()) === 0) return { controlPresent: false }
      await themeBtn.click()
      await page.waitForTimeout(300)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-transitions-apply': {
      if (!(await clickRibbonTab(session, /^Transitions$/i))) return { controlPresent: false }
      const preset = page
        .locator('.ribbon-body .trans-item, .ribbon-body button')
        .filter({ hasText: /^Push|Fade|Wipe$/i })
        .first()
      if ((await preset.count()) === 0) return { controlPresent: false }
      await preset.click()
      await page.waitForTimeout(150)
      const applyAll = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Apply to All/i })
        .first()
      if ((await applyAll.count()) > 0 && !(await applyAll.isDisabled())) {
        await applyAll.click()
      }
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-animations-add': {
      if (!(await clickRibbonTab(session, /^Animations$/i))) return { controlPresent: false }
      const effect = page
        .locator('.ribbon-body button')
        .filter({ hasText: /^Fade|Fly In|Appear$/i })
        .first()
      if ((await effect.count()) === 0) return { controlPresent: false }
      await effect.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-slideshow-hide': {
      if (!(await clickRibbonTab(session, /^Slide Show$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Hide Slide/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-record-start': {
      if (!(await clickRibbonTab(session, /^Record$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /From Beginning|Record/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(300)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-review-ai-proofread': {
      if (!(await clickRibbonTab(session, /^Review$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Proofread|Spelling|Translate/i })
        .first()
      const visible = (await btn.count()) > 0 && (await btn.isVisible())
      return { controlPresent: visible, controlEnabled: visible }
    }
    case 'ribbon-review-comment': {
      if (!(await clickRibbonTab(session, /^Review$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /New Comment/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-view-ruler': {
      if (!(await clickRibbonTab(session, /^View$/i))) return { controlPresent: false }
      const cb = page
        .locator('.ribbon-body label')
        .filter({ hasText: /^Ruler$/i })
        .locator('input[type="checkbox"]')
        .first()
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /^Ruler$/i })
        .first()
      if ((await cb.count()) > 0) {
        await cb.click()
        await page.waitForTimeout(200)
        return { controlPresent: true, controlEnabled: true }
      }
      if ((await btn.count()) > 0) {
        await btn.click()
        await page.waitForTimeout(200)
        return { controlPresent: true, controlEnabled: true }
      }
      return { controlPresent: false }
    }
    case 'ribbon-ctx-shape-format': {
      if (!(await clickRibbonTab(session, /^Shape Format$/i))) return { controlPresent: false }
      const fillBtn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Shape Fill/i })
        .first()
      if ((await fillBtn.count()) === 0) return { controlPresent: false }
      await fillBtn.click()
      await page.waitForTimeout(150)
      const swatch = page.locator('.gcp-swatch').nth(4)
      if ((await swatch.count()) === 0) return { controlPresent: false }
      await swatch.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-picture-compress': {
      if (!(await clickRibbonTab(session, /^Picture Format$/i))) return { controlPresent: false }
      const qualityBtn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Picture Quality|Compress/i })
        .first()
      if ((await qualityBtn.count()) === 0) return { controlPresent: false }
      await qualityBtn.click()
      await page.waitForTimeout(150)
      const compressBtn = page
        .locator('.rb-drop button')
        .filter({ hasText: /Compress/i })
        .first()
      if ((await compressBtn.count()) > 0) {
        await compressBtn.click()
        await page.waitForTimeout(200)
      }
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-table-design': {
      if (!(await clickRibbonTab(session, /^Table Design$/i))) return { controlPresent: false }
      const preset = page.locator('.ribbon-body .rb-table-style-card').nth(2)
      if ((await preset.count()) === 0) return { controlPresent: false }
      await preset.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-table-layout': {
      if (!(await clickRibbonTab(session, /^Table Layout$/i))) return { controlPresent: false }
      const btn = page.locator('.ribbon-body button[data-tip*="Below"]').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-chart-design': {
      if (!(await clickRibbonTab(session, /^Chart Design$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Edit Data/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-smartart-design': {
      if (!(await clickRibbonTab(session, /^SmartArt Design$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Right to Left/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'ribbon-ctx-model3d-format': {
      if (!(await clickRibbonTab(session, /^3D Model/i))) return { controlPresent: false }
      const preset = page.locator('.ribbon-body button.rb-small').nth(2)
      if ((await preset.count()) === 0) return { controlPresent: false }
      await preset.click()
      for (let i = 0; i < 25; i++) {
        const rotated = await page.evaluate(async () => {
          const api = (
            window as {
              slidesApi?: {
                getRenderSlides(): Promise<
                  Array<{
                    nodes: Array<{ model3d?: { ax: number; ay: number; az: number } }>
                  }>
                >
              }
            }
          ).slidesApi
          const slides = await api?.getRenderSlides()
          const m = slides?.[0]?.nodes.find((n) => n.model3d)?.model3d
          return Boolean(m && (m.ax !== 0 || m.ay !== 0 || m.az !== 0))
        })
        if (rotated) break
        await page.waitForTimeout(150)
      }
      return { controlPresent: true, controlEnabled: true }
    }

    case 'ctx-thumb': {
      const thumb = page.locator('.thumb').first()
      if ((await thumb.count()) === 0) return { controlPresent: false }
      await thumb.click()
      await page.keyboard.press('ControlOrMeta+c')
      await page.waitForTimeout(150)
      await thumb.click({ button: 'right' })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-gap': {
      const firstThumb = page.locator('.thumb').first()
      await firstThumb.click()
      await page.keyboard.press('ControlOrMeta+c')
      await page.waitForTimeout(150)
      const lastThumb = page.locator('.thumb').last()
      const box = await lastThumb.boundingBox()
      if (!box) return { controlPresent: false }
      await page.mouse.click(box.x + 20, box.y + box.height + 50, { button: 'right' })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-section': {
      const sec = page.locator('.section-header, .sec-header').first()
      if ((await sec.count()) === 0) return { controlPresent: false }
      await sec.click({ button: 'right' })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-canvas': {
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await page.waitForTimeout(100)
      await session.sendCommand('copy')
      await page.waitForTimeout(150)
      await selectSlideAndElement(page, 0)
      await page.waitForTimeout(100)
      const stage = page.locator('.stage-rel').first()
      const box = await stage.boundingBox()
      if (!box) return { controlPresent: false }
      await page.mouse.click(box.x + box.width * 0.96, box.y + box.height * 0.96, {
        button: 'right',
      })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-shape': {
      await session.sendCommand('copy')
      await page.waitForTimeout(150)
      await clickNodeOnStage(page, 0, { name: 'Shape Alpha' }, { right: true })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-text': {
      await page.keyboard.press('ControlOrMeta+c')
      await page.waitForTimeout(150)
      const ed = page.locator('.slide-text-editor').first()
      const box = await ed.boundingBox()
      if (!box) return { controlPresent: false }
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-picture': {
      await session.sendCommand('copy')
      await page.waitForTimeout(150)
      await clickNodeOnStage(page, 1, { type: 'picture' }, { right: true })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-table-cell': {
      await session.sendCommand('copy')
      await page.waitForTimeout(150)
      await clickNodeOnStage(page, 1, { type: 'table' }, { right: true })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-chart': {
      await session.sendCommand('copy')
      await page.waitForTimeout(150)
      await clickNodeOnStage(page, 2, { type: 'chart' }, { right: true })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-path-point': {
      if (!(await clickRibbonTab(session, /^Animations$/i))) return { controlPresent: false }
      const pathBtn = page.locator('.ribbon-body button[data-anim-more="path"]').first()
      if ((await pathBtn.count()) === 0) return { controlPresent: false }
      await pathBtn.click()
      await page.waitForTimeout(150)
      const preset = page
        .locator('[data-anim-gallery="path"] button:not([data-anim-path-draw])')
        .first()
      if ((await preset.count()) === 0) return { controlPresent: false }
      await preset.click()
      await page.waitForTimeout(250)
      const effBtn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Effect Options/i })
        .first()
      if ((await effBtn.count()) === 0) return { controlPresent: false }
      await effBtn.click()
      await page.waitForTimeout(150)
      const editPts = page.locator('button[data-anim-path-edit]').first()
      if ((await editPts.count()) === 0) return { controlPresent: false }
      await editPts.click()
      await page.waitForTimeout(200)
      await clickNodeOnStage(page, 0, { name: 'Shape Alpha' }, { right: true })
      const labels = await readContextMenuLabels(session)
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-slide-show': {
      await session.sendCommand('play-from-start')
      const show = page.locator('.slideshow').first()
      const visible = await show.waitFor({ state: 'visible', timeout: 4000 }).then(
        () => true,
        () => false,
      )
      if (!visible) return { controlPresent: false }
      await page.waitForTimeout(250)
      const box = await show.boundingBox()
      if (!box) return { controlPresent: false }
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
      let labels = await readContextMenuLabels(session)
      if (labels.length === 0) {
        await page.waitForTimeout(250)
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
        labels = await readContextMenuLabels(session)
      }
      return {
        controlPresent: labels.length > 0,
        controlEnabled: true,
        note: `items:${labels.join('|')}`,
      }
    }
    case 'ctx-ai-translate': {
      await clickNodeOnStage(page, 0, { name: 'Shape Alpha' }, { right: true })
      const labels = await readContextMenuLabels(session, { includeBuiltInAi: true })
      const found = labels.some((l) => /Translate/i.test(l))
      return {
        controlPresent: found,
        controlEnabled: found,
        note: found ? 'Translate present' : 'Translate absent',
      }
    }

    case 'status-slide-counter': {
      const item = page.locator('.status-bar .status-item').first()
      if ((await item.count()) === 0) return { controlPresent: false }
      const text = (await item.innerText()).trim()
      return { controlPresent: Boolean(text), controlEnabled: true, note: `counter:${text}` }
    }
    case 'status-notes-toggle': {
      const btn = page.locator('.status-notes-btn').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-play-button': {
      const btn = page.locator('.status-play-btn').first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(300)
      return { controlPresent: true, controlEnabled: true }
    }
    case 'status-zoom-controls': {
      await session.sendCommand('zoom-reset')
      await page.waitForTimeout(120)
      const plus = page.locator('.status-bar button.zoom-btn').last()
      if ((await plus.count()) === 0) return { controlPresent: false }
      await plus.click()
      await page.waitForTimeout(200)
      return { controlPresent: true, controlEnabled: true }
    }

    case 'pane-format-shape': {
      if (!(await clickRibbonTab(session, /^Shape Format$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Format Pane/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('aside.format-pane').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-format-background': {
      if (!(await clickRibbonTab(session, /^Design$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Format Background/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent:
          (await page
            .locator('aside.format-pane .ai-panel-title')
            .filter({ hasText: /Background/i })
            .count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-animation': {
      if (!(await clickRibbonTab(session, /^Animations$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Animation Pane/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('.anim-pane, .animation-pane').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-comments': {
      if (!(await clickRibbonTab(session, /^Review$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /New Comment/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('.comments-pane:not(.thesaurus-pane)').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-selection': {
      if (!(await clickRibbonTab(session, /^Home$/i))) return { controlPresent: false }
      const arrBtn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /^Arrange$/i })
        .first()
      if ((await arrBtn.count()) === 0) return { controlPresent: false }
      await arrBtn.click()
      await page.waitForTimeout(150)
      const selItem = page
        .locator('.rb-drop button, .rb-menu button')
        .filter({ hasText: /Selection Pane/i })
        .first()
      if ((await selItem.count()) === 0) return { controlPresent: false }
      await selItem.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('.sel-pane, .selection-pane').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-reuse-slides': {
      if (!(await clickRibbonTab(session, /^Home$/i))) return { controlPresent: false }
      const caret = page
        .locator('.ribbon-body .rb-split')
        .filter({ hasText: /New Slide/i })
        .locator('button')
        .last()
      if ((await caret.count()) > 0) {
        await caret.click()
        await page.waitForTimeout(150)
        const reuseBtn = page
          .locator('.rb-drop button, .rb-menu button')
          .filter({ hasText: /Reuse Slides/i })
          .first()
        if ((await reuseBtn.count()) > 0) {
          await reuseBtn.click()
          await page.waitForTimeout(400)
          return {
            controlPresent: (await page.locator('.reuse-pane, .reuse-slides-pane').count()) > 0,
            controlEnabled: true,
          }
        }
      }
      await session.sendCommand('reuse-slides')
      await page.waitForTimeout(400)
      return {
        controlPresent: (await page.locator('.reuse-pane, .reuse-slides-pane').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-smartart-text': {
      await session.sendCommand('insert-smartart', 'list')
      await page.waitForTimeout(350)
      if (!(await clickRibbonTab(session, /^SmartArt Design$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Text Pane/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('.smartart-pane').count()) > 0,
        controlEnabled: true,
      }
    }
    case 'pane-thesaurus': {
      if (!(await clickRibbonTab(session, /^Review$/i))) return { controlPresent: false }
      const btn = page
        .locator('.ribbon-body button')
        .filter({ hasText: /Thesaurus/i })
        .first()
      if ((await btn.count()) === 0) return { controlPresent: false }
      await btn.click()
      await page.waitForTimeout(250)
      return {
        controlPresent: (await page.locator('.thesaurus-pane').count()) > 0,
        controlEnabled: true,
      }
    }

    case 'app-menu-new-presentation': {
      const hit = menuEntries.find((m) => /File > New Presentation$/i.test(m.label))
      return {
        controlPresent: Boolean(hit),
        controlEnabled: hit?.enabled,
        note: hit ? 'present' : 'absent',
      }
    }
    case 'app-menu-open-recent': {
      const hit = menuEntries.find((m) => /File > Open Recent/i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-open-new-window': {
      const hit = menuEntries.find((m) => /File > Open in New Window/i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-close': {
      const hit = menuEntries.find((m) => /File > Close$/i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-select-all': {
      const hit = menuEntries.find((m) => /Edit > Select All$/i.test(m.label))
      return {
        controlPresent: Boolean(hit),
        controlEnabled: hit?.enabled,
        note: hit ? 'present' : 'absent',
      }
    }
    case 'app-menu-settings': {
      const hit = menuEntries.find((m) => /> Settings…$/i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-dev-tools': {
      const hit = menuEntries.find((m) => /Developer Tools/i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-window-items': {
      const hit = menuEntries.find((m) => /^Window > /i.test(m.label))
      return { controlPresent: Boolean(hit), controlEnabled: hit?.enabled }
    }
    case 'app-menu-about': {
      const hit = menuEntries.find((m) => /About /i.test(m.label))
      return {
        controlPresent: Boolean(hit),
        controlEnabled: hit?.enabled,
        note: hit?.label ?? 'missing',
      }
    }
    default:
      return { controlPresent: false }
  }
}
