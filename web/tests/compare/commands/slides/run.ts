import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { differentParts } from '../../differences.ts'
import { repository } from '../../sides.ts'
import { useOpenSlidesDialog } from './dialogs.ts'
import { runSlidesExtraAction, SLIDES_EXTRA_CONTROLS } from './extras.ts'
import { createSlidesFixtures } from './fixtures.ts'
import {
  captureSlidesSnapshot,
  checkSlidesDesktopBuild,
  ensureRibbonTab,
  launchSlidesBrowserSession,
  launchSlidesDesktopSession,
  prepareSlidesContext,
  readUpstreamCommit,
  selectSlideAndElement,
  startScreencast,
  type MenuEntryInfo,
  type SlidesParitySession,
} from './harness.ts'
import { diffSlidesUi, judgeSlidesRow, summarizeDeckDiff } from './judge.ts'
import { writeSlidesReportFiles } from './report.ts'
import { validateSlidesCommandSpecs } from './specs.ts'
import { runSlidesSurgicalSaveChecks } from './surgical.ts'
import type {
  DialogObservation,
  SlidesCommandSpec,
  SlidesExtraSpec,
  SlidesParityReport,
  SlidesParityRow,
  SlidesSideObservation,
} from './types.ts'

const NO_DIALOG: DialogObservation = {
  opened: false,
  kind: 'none',
  title: '',
  buttons: [],
  usedAction: '',
  closedAfterUse: true,
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function pickSampleIndices(total: number, count: number, seed: number): Set<number> {
  const indices = Array.from({ length: total }, (_, i) => i)
  const rand = mulberry32(seed)
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[indices[i], indices[j]] = [indices[j]!, indices[i]!]
  }
  return new Set(indices.slice(0, Math.min(count, total)))
}

async function runCommandOnSide(
  session: SlidesParitySession,
  spec: SlidesCommandSpec,
  recordDir?: string,
): Promise<{ obs: SlidesSideObservation; savedBytes?: Buffer }> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG
  let savedBytes: Buffer | undefined

  try {
    await prepareSlidesContext(session, spec.context)

    if (spec.id === 'view-normal') {
      await session.sendCommand('view-sorter')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'zoom-fit' || spec.id === 'zoom-reset') {
      await session.sendCommand('zoom-in')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'expand-sections') {
      await session.sendCommand('collapse-sections')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'align-selected-objects') {
      await session.sendCommand('align-to-slide')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'smartart-promote') {
      await session.sendCommand('smartart-demote')
      await session.page.waitForTimeout(200)
    }
    if (spec.id === 'smartart-move-before') {
      await session.sendCommand('smartart-move-after')
      await session.page.waitForTimeout(200)
    }
    if (spec.id === 'smartart-reset') {
      await ensureRibbonTab(session.page, /^Home$/i)
      await session.page
        .locator('.ribbon-body button[data-tip*="Bold"], .ribbon-body button[aria-label*="Bold"]')
        .first()
        .click()
      await session.page.waitForTimeout(250)
    }
    if (spec.id === 'smartart-text-pane') {
      // prepareSlidesContext opened SmartArtTextPane; close it so command toggles it open.
      await session.sendCommand('smartart-text-pane')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'table-merge-cells') {
      await session.sendCommand('table-select', 'rows')
      await session.page.waitForTimeout(150)
    }
    if (
      spec.id === 'table-select:table' ||
      spec.id === 'table-select:rows' ||
      spec.id === 'table-select:cols' ||
      spec.id === 'table-view-gridlines'
    ) {
      await ensureRibbonTab(session.page, /^Table Layout$/i)
    }
    if (spec.id === 'reset-slide') {
      await session.sendCommand('rotate-right')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'preview-transition') {
      await selectSlideAndElement(session.page, 1)
      await session.page.waitForTimeout(150)
    }
    if (
      spec.commandId === 'insert-text-box' ||
      spec.commandId === 'insert-shape' ||
      spec.commandId === 'insert-action-button'
    ) {
      await session.sendCommand('zoom-reset')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'add-guide:v' || spec.id === 'add-guide:h') {
      const cur = await captureSlidesSnapshot(session.page)
      if (cur.showGuides) {
        await session.sendCommand('toggle-guides')
        await session.page.waitForTimeout(100)
      }
    }
    if (spec.id === 'align-center') {
      await session.sendCommand('align-left')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'hide-ink') {
      await ensureRibbonTab(session.page, /^Review$/i)
    }
    if (spec.id === 'smartart-convert:shapes' || spec.id === 'smartart-convert:text') {
      // Close SmartArtTextPane before converting so smartArtPaneOpen never leaks across resets.
      if ((await session.page.locator('.smartart-pane').count()) > 0) {
        await session.sendCommand('smartart-text-pane')
        await session.page.waitForTimeout(150)
      }
    }

    const before = await captureSlidesSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    if (spec.nativeFile) await session.queueNativeFile(spec.nativeFile)

    if (spec.expectedAbsent) {
      // Expected-absent commands are checked via menu/UI absence only.
    } else if (spec.verifySaved && spec.commandId === 'save') {
      savedBytes = await session.saveDeckBytes()
    } else if (spec.trigger === 'shortcut' && spec.shortcut) {
      await session.page.keyboard.press(spec.shortcut)
    } else {
      await session.sendCommand(spec.commandId, spec.payload)
    }

    if (spec.id === 'preview-transition') {
      await session.page.waitForTimeout(80)
      const playing = await session.page.evaluate(() =>
        Boolean(document.querySelector('.stage-transition, .ss-transition, canvas.ss-transition')),
      )
      if (playing) {
        // Record the transient transition canvas observation before it finishes.
        await session.page.evaluate(() => {
          const evs = ((window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents ??=
            [])
          evs.push('transition-previewed')
        })
      }
    }
    await session.page.waitForTimeout(spec.id === 'insert-video' ? 1500 : 300)

    if (
      spec.commandId === 'insert-text-box' ||
      spec.commandId === 'insert-shape' ||
      spec.commandId === 'insert-action-button'
    ) {
      const box = await session.page.locator('.stage-rel').first().boundingBox()
      if (box) {
        await session.page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25)
        await session.page.mouse.down()
        await session.page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45, {
          steps: 4,
        })
        await session.page.mouse.up()
        await session.page.waitForTimeout(250)
      }
    }

    if (recorder) await recorder.shot('mid')

    if (spec.dialog && !spec.expectedAbsent) {
      dialogObs = await useOpenSlidesDialog({
        page: session.page,
        kind: spec.dialog,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(250)
    } else {
      const coDialog = session.page.locator('dialog.co-dialog[open]')
      if ((await coDialog.count()) > 0) {
        dialogObs = await useOpenSlidesDialog({
          page: session.page,
          kind: 'co-save',
          isBrowser: session.side === 'browser',
        })
        await session.page.waitForTimeout(250)
      }
    }

    const after = await captureSlidesSnapshot(session.page)
    if (recorder) await recorder.shot('after')
    const fx = await session.drainSideEffects()
    errors.push(...fx.consoleErrors)

    if (savedBytes && !fx.outputFile) {
      fx.outputFile = { name: 'saved.pptx', ext: '.pptx', bytes: savedBytes.length }
    }

    const messages: string[] = []
    if (after.statusMessage && after.statusMessage !== before.statusMessage) {
      messages.push(after.statusMessage)
    }
    for (const toast of after.toastMessages) {
      if (!before.toastMessages.includes(toast)) messages.push(toast)
    }
    messages.push(...fx.browserAlerts)
    for (const ev of fx.nativeEvents) {
      if (ev.kind === 'native-message' || ev.kind === 'native-error') {
        const text = [ev.message, ev.detail].filter(Boolean).join(': ')
        if (text) messages.push(text)
      }
      if (!dialogObs.opened && (ev.kind === 'native-open' || ev.kind === 'native-save')) {
        dialogObs = {
          opened: true,
          kind: ev.kind,
          title: ev.title || ev.kind,
          buttons: ['OK'],
          usedAction: ev.returned ? `selected ${ev.returned.split('/').at(-1)}` : 'canceled',
          closedAfterUse: true,
        }
      }
    }

    const deckDiff = summarizeDeckDiff(before.deckModel, after.deckModel)
    const uiDiff = diffSlidesUi(before, after)
    if (
      spec.id === 'toggle-smart-guides' ||
      spec.id === 'align-to-slide' ||
      spec.id === 'align-selected-objects'
    ) {
      const labelRe =
        spec.id === 'toggle-smart-guides'
          ? /Smart Guides$/i
          : spec.id === 'align-to-slide'
            ? /Align to Slide$/i
            : /Align Selected Objects$/i
      const entries = await session.readMenuEntries()
      const hit = entries.find((e) => labelRe.test(e.label))
      if (hit && hit.checked !== undefined) {
        uiDiff.menuChecked = { before: !hit.checked, after: hit.checked }
      }
    }
    if (spec.id === 'hide-ink') {
      const inkDropBtn = session.page
        .locator('.ribbon-body button')
        .filter({ hasText: /Hide Ink/i })
        .first()
      if ((await inkDropBtn.count()) > 0) {
        await inkDropBtn.click()
        await session.page.waitForTimeout(120)
        const checked = await session.page
          .locator('.rb-menu button[role="menuitemcheckbox"]')
          .first()
          .getAttribute('aria-checked')
          .catch(() => null)
        await session.page.keyboard.press('Escape').catch(() => {})
        if (checked !== null) {
          uiDiff.inkHidden = { before: false, after: checked === 'true' }
        }
      }
    }
    if (spec.id === 'preview-transition') {
      const hasPreview = await session.page.evaluate(() => {
        const evs = (window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents ?? []
        const idx = evs.indexOf('transition-previewed')
        if (idx >= 0) {
          evs.splice(idx, 1)
          return true
        }
        return false
      })
      if (hasPreview) fx.sideEffects.push('transition-previewed')
    }

    return {
      savedBytes,
      obs: {
        side: session.side,
        dialog: dialogObs,
        messages,
        docChanged: deckDiff.changed,
        docDiffSummary: deckDiff.summary,
        normalizedDocAfter: deckDiff.normalizedAfter,
        uiDiff,
        sideEffects: fx.sideEffects,
        outputFile: fx.outputFile,
        errors,
        durationMs: Date.now() - started,
      },
    }
  } catch (err) {
    return {
      obs: {
        side: session.side,
        dialog: dialogObs,
        messages: [],
        docChanged: false,
        docDiffSummary: 'error',
        uiDiff: {},
        sideEffects: [],
        errors: [...errors, (err as Error).message],
        durationMs: Date.now() - started,
      },
    }
  } finally {
    if (recorder) await recorder.stop()
  }
}

async function runExtraOnSide(
  session: SlidesParitySession,
  spec: SlidesExtraSpec,
  menuEntries: MenuEntryInfo[],
  recordDir?: string,
): Promise<SlidesSideObservation> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG

  try {
    await prepareSlidesContext(session, spec.context)
    const before = await captureSlidesSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    if (spec.nativeFile) await session.queueNativeFile(spec.nativeFile)
    const actionRes = await runSlidesExtraAction(session, spec, menuEntries)
    if (recorder) await recorder.shot('mid')

    if (spec.dialog && actionRes.controlPresent) {
      dialogObs = await useOpenSlidesDialog({
        page: session.page,
        kind: spec.dialog,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(250)
    }

    const after = await captureSlidesSnapshot(session.page)
    if (recorder) await recorder.shot('after')
    const fx = await session.drainSideEffects()
    errors.push(...fx.consoleErrors)

    const messages: string[] = []
    if (after.statusMessage && after.statusMessage !== before.statusMessage) {
      messages.push(after.statusMessage)
    }
    if (actionRes.note) messages.push(actionRes.note)
    messages.push(...fx.browserAlerts)
    for (const ev of fx.nativeEvents) {
      if (ev.kind === 'native-message' || ev.kind === 'native-error') {
        const text = [ev.message, ev.detail].filter(Boolean).join(': ')
        if (text) messages.push(text)
      }
      if (!dialogObs.opened && (ev.kind === 'native-open' || ev.kind === 'native-save')) {
        dialogObs = {
          opened: true,
          kind: ev.kind,
          title: ev.title || ev.kind,
          buttons: ['OK'],
          usedAction: ev.returned ? `selected ${ev.returned.split('/').at(-1)}` : 'canceled',
          closedAfterUse: true,
        }
      }
    }

    const deckDiff = summarizeDeckDiff(before.deckModel, after.deckModel)
    const uiDiff = diffSlidesUi(before, after)
    if (
      spec.id === 'toggle-smart-guides' ||
      spec.id === 'align-to-slide' ||
      spec.id === 'align-selected-objects'
    ) {
      const labelRe =
        spec.id === 'toggle-smart-guides'
          ? /Smart Guides$/i
          : spec.id === 'align-to-slide'
            ? /Align to Slide$/i
            : /Align Selected Objects$/i
      const entries = await session.readMenuEntries()
      const hit = entries.find((e) => labelRe.test(e.label))
      if (hit && hit.checked !== undefined) {
        uiDiff.menuChecked = { before: !hit.checked, after: hit.checked }
      }
    }
    if (spec.id === 'hide-ink') {
      const inkDropBtn = session.page
        .locator('.ribbon-body button')
        .filter({ hasText: /Hide Ink/i })
        .first()
      if ((await inkDropBtn.count()) > 0) {
        await inkDropBtn.click()
        await session.page.waitForTimeout(120)
        const checked = await session.page
          .locator('.rb-menu button[role="menuitemcheckbox"]')
          .first()
          .getAttribute('aria-checked')
          .catch(() => null)
        await session.page.keyboard.press('Escape').catch(() => {})
        if (checked !== null) {
          uiDiff.inkHidden = { before: false, after: checked === 'true' }
        }
      }
    }
    if (spec.id === 'preview-transition') {
      const hasPreview = await session.page.evaluate(() => {
        const evs = (window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents ?? []
        const idx = evs.indexOf('transition-previewed')
        if (idx >= 0) {
          evs.splice(idx, 1)
          return true
        }
        return false
      })
      if (hasPreview) fx.sideEffects.push('transition-previewed')
    }

    return {
      side: session.side,
      controlPresent: actionRes.controlPresent,
      controlEnabled: actionRes.controlEnabled,
      dialog: dialogObs,
      messages,
      docChanged: deckDiff.changed,
      docDiffSummary: deckDiff.summary,
      normalizedDocAfter: deckDiff.normalizedAfter,
      uiDiff,
      sideEffects: fx.sideEffects,
      outputFile: fx.outputFile,
      errors,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    return {
      side: session.side,
      controlPresent: false,
      dialog: dialogObs,
      messages: [],
      docChanged: false,
      docDiffSummary: 'error',
      uiDiff: {},
      sideEffects: [],
      errors: [...errors, (err as Error).message],
      durationMs: Date.now() - started,
    }
  } finally {
    if (recorder) await recorder.stop()
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      desktop: { type: 'string' },
      filter: { type: 'string' },
      out: { type: 'string' },
      'markdown-out': { type: 'string' },
      'record-sample': { type: 'string' },
      seed: { type: 'string', default: '20260047' },
      'only-commands': { type: 'boolean', default: false },
      'only-extras': { type: 'boolean', default: false },
      'only-surgical': { type: 'boolean', default: false },
      'skip-surgical': { type: 'boolean', default: false },
    },
  })

  const typedIn = process.env.INIT_CWD ?? process.cwd()
  const checkout =
    (values.desktop && resolve(typedIn, values.desktop)) ||
    (process.env.GENOFFICE_DESKTOP && resolve(typedIn, process.env.GENOFFICE_DESKTOP))
  if (!checkout) {
    throw new Error('Set GENOFFICE_DESKTOP or pass --desktop <path> to a built GenOffice checkout')
  }
  checkSlidesDesktopBuild(checkout)

  const outDir = values.out
    ? resolve(typedIn, values.out)
    : join(repository, 'web/test-results/compare/commands-slides')
  const isFullRun =
    !values.filter && !values['only-commands'] && !values['only-extras'] && !values['only-surgical']
  const mdOut = values['markdown-out']
    ? resolve(typedIn, values['markdown-out'])
    : isFullRun
      ? join(repository, 'docs/slides-command-parity.md')
      : join(outDir, 'commands.md')
  const jsonOut = join(outDir, 'commands.json')
  mkdirSync(outDir, { recursive: true })

  const allCommands = validateSlidesCommandSpecs()
  const filterRe = values.filter ? new RegExp(values.filter, 'i') : null
  const commands =
    values['only-extras'] || values['only-surgical']
      ? []
      : allCommands.filter((c) => !filterRe || filterRe.test(c.id) || filterRe.test(c.category))
  const extras =
    values['only-commands'] || values['only-surgical']
      ? []
      : SLIDES_EXTRA_CONTROLS.filter(
          (e) => !filterRe || filterRe.test(e.id) || filterRe.test(e.label),
        )
  const runSurgical = values['only-surgical'] || (!values['skip-surgical'] && isFullRun)

  const totalItems = commands.length + extras.length
  const sampleCount = values['record-sample'] ? Number(values['record-sample']) : 0
  const seed = Number(values.seed)
  const sampled =
    sampleCount > 0 ? pickSampleIndices(totalItems, sampleCount, seed) : new Set<number>()
  const recordingsDir = join(outDir, 'recordings')
  if (sampleCount > 0) {
    mkdirSync(recordingsDir, { recursive: true })
    writeFileSync(
      join(recordingsDir, 'sample-manifest.json'),
      JSON.stringify(
        {
          seed,
          count: sampled.size,
          selected: [...sampled]
            .sort((a, b) => a - b)
            .map((idx) =>
              idx < commands.length
                ? { index: idx, id: commands[idx]!.id, surface: 'command' }
                : {
                    index: idx,
                    id: extras[idx - commands.length]!.id,
                    surface: extras[idx - commands.length]!.surface,
                  },
            ),
        },
        null,
        2,
      ),
    )
  }

  const fixtureDir = mkdtempSync(join(tmpdir(), 'parity-slides-fixtures-'))
  const fixtures = createSlidesFixtures(fixtureDir)

  console.log(
    `Launching desktop (${checkout}) and browser (web/dist) for ${commands.length} PowerPoint commands + ${extras.length} extra controls${runSurgical ? ' + 10 surgical save checks' : ''}...`,
  )
  const RESTART_EVERY = 90
  let [desktopSession, browserSession] = await Promise.all([
    launchSlidesDesktopSession(checkout, fixtures),
    launchSlidesBrowserSession(join(repository, 'web/dist'), fixtures),
  ])

  const maybeRestart = async (done: number) => {
    if (done === 0 || done % RESTART_EVERY !== 0) return
    console.log(`Restarting sessions at ${done}/${totalItems} to bound memory...`)
    await Promise.allSettled([desktopSession.close(), browserSession.close()])
    ;[desktopSession, browserSession] = await Promise.all([
      launchSlidesDesktopSession(checkout, fixtures),
      launchSlidesBrowserSession(join(repository, 'web/dist'), fixtures),
    ])
  }

  try {
    const [desktopMenu, browserMenu] = await Promise.all([
      desktopSession.readMenuEntries(),
      browserSession.readMenuEntries(),
    ])
    console.log(
      `Menus read: desktop=${desktopMenu.length} entries, browser=${browserMenu.length} entries`,
    )

    const rows: SlidesParityRow[] = []
    let index = 0

    for (const spec of commands) {
      await maybeRestart(index)
      const recDir = sampled.has(index)
        ? join(
            recordingsDir,
            `${String(index + 1).padStart(3, '0')}-${spec.id.replace(/[^a-z0-9_-]/gi, '_')}`,
          )
        : undefined
      const dRes = await runCommandOnSide(desktopSession, spec, recDir)
      const bRes = await runCommandOnSide(browserSession, spec, recDir)
      if (dRes.savedBytes && bRes.savedBytes) {
        const partDiffs = differentParts(dRes.savedBytes, bRes.savedBytes).map(
          (d) => `${d.part}: ${d.at}`,
        )
        if (partDiffs.length > 0) dRes.obs.savedPartsDiff = partDiffs
      }
      const row = judgeSlidesRow(
        { id: spec.id, surface: 'command', category: spec.category, label: spec.id, spec },
        dRes.obs,
        bRes.obs,
      )
      rows.push(row)
      index++
      console.log(
        `[${index}/${totalItems}] ${row.verdict.padEnd(9)} ${row.id} — ${row.reason.slice(0, 100)}`,
      )
    }

    for (const spec of extras) {
      await maybeRestart(index)
      const recDir = sampled.has(index)
        ? join(
            recordingsDir,
            `${String(index + 1).padStart(3, '0')}-${spec.id.replace(/[^a-z0-9_-]/gi, '_')}`,
          )
        : undefined
      const dObs = await runExtraOnSide(desktopSession, spec, desktopMenu, recDir)
      const bObs = await runExtraOnSide(browserSession, spec, browserMenu, recDir)
      const row = judgeSlidesRow(
        { id: spec.id, surface: spec.surface, category: spec.surface, label: spec.label, spec },
        dObs,
        bObs,
      )
      rows.push(row)
      index++
      console.log(
        `[${index}/${totalItems}] ${row.verdict.padEnd(9)} ${row.id} — ${row.reason.slice(0, 100)}`,
      )
    }

    const surgical = runSurgical
      ? await runSlidesSurgicalSaveChecks(desktopSession, browserSession, fixtures)
      : []
    for (const s of surgical) {
      console.log(`[surgical:${s.id}] ${s.verdict.padEnd(9)} — ${s.reason}`)
    }

    const counts = {
      same: rows.filter((r) => r.verdict === 'same').length,
      different: rows.filter((r) => r.verdict === 'different').length,
      absent: rows.filter((r) => r.verdict === 'absent').length,
    }
    const report: SlidesParityReport = {
      generatedAt: new Date().toISOString(),
      genofficeCommit: readUpstreamCommit(),
      desktopVersion: desktopSession.version,
      browserVersion: browserSession.version,
      totalCommands: commands.length,
      totalExtras: extras.length,
      counts,
      surgical,
      rows,
    }
    writeSlidesReportFiles(report, jsonOut, mdOut)
    const unexpectedDifferent = rows.filter(
      (r) => r.verdict === 'different' && !r.outOfScope,
    ).length
    const surgicalFailed = surgical.filter((s) => s.verdict !== 'same').length
    console.log(
      `\nDone: ${rows.length} rows (${counts.same} same, ${counts.different} different [${unexpectedDifferent} unexpected], ${counts.absent} absent), surgical=${surgical.length - surgicalFailed}/${surgical.length}\n` +
        `Table: ${mdOut}\nJSON:  ${jsonOut}`,
    )
    if (unexpectedDifferent > 0 || surgicalFailed > 0) process.exitCode = 1
  } finally {
    await Promise.allSettled([desktopSession.close(), browserSession.close()])
    rmSync(fixtureDir, { recursive: true, force: true })
  }
}

await main()
