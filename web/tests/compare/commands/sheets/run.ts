import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { differentParts } from '../../differences.ts'
import { repository } from '../../sides.ts'
import { useOpenSheetsDialog } from './dialogs.ts'
import { runSheetsExtraAction, SHEETS_EXTRA_CONTROLS } from './extras.ts'
import { createSheetsFixtures } from './fixtures.ts'
import {
  captureSheetsSnapshot,
  checkSheetsDesktopBuild,
  launchSheetsBrowserSession,
  launchSheetsDesktopSession,
  prepareSheetsContext,
  readUpstreamCommit,
  selectSheetAndRange,
  startScreencast,
  waitForFormulasSettled,
  type MenuEntryInfo,
  type SheetsParitySession,
} from './harness.ts'
import { diffSheetsUi, judgeSheetsRow, summarizeWorkbookDiff } from './judge.ts'
import { writeSheetsReportFiles } from './report.ts'
import { validateSheetsCommandSpecs } from './specs.ts'
import { runSurgicalSaveChecks } from './surgical.ts'
import type {
  DialogObservation,
  SheetsCommandSpec,
  SheetsExtraSpec,
  SheetsParityReport,
  SheetsParityRow,
  SheetsSideObservation,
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
  session: SheetsParitySession,
  spec: SheetsCommandSpec,
  recordDir?: string,
): Promise<{ obs: SheetsSideObservation; savedBytes?: Buffer }> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG
  let savedBytes: Buffer | undefined

  try {
    await prepareSheetsContext(session, spec.context)

    if (spec.id === 'zoom-reset') {
      await session.runShellCommand('zoom-in')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'view-normal') {
      await session.runShellCommand('view-page-break-preview')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'remove-arrows') {
      await session.runShellCommand('trace-precedents')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'calc-mode:auto') {
      await session.runShellCommand('calc-mode:manual')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'genoffice.command.unhide-selected-rows') {
      await session.runUniverCommand('genoffice.command.hide-selected-rows')
      await session.page.waitForTimeout(150)
      await selectSheetAndRange(session.page, 'Data', 'B1:B3')
    }
    if (spec.id === 'genoffice.command.unhide-selected-cols') {
      await session.runUniverCommand('genoffice.command.hide-selected-cols')
      await session.page.waitForTimeout(150)
      await selectSheetAndRange(session.page, 'Data', 'A2:C2')
    }
    if (spec.id === 'outline-show-detail:rows') {
      await session.runShellCommand('outline-hide-detail:rows')
      await session.page.waitForTimeout(150)
      await selectSheetAndRange(session.page, 'Data', 'A2:D4')
    }
    if (
      spec.id === 'outline-ungroup:cols' ||
      spec.id === 'outline-hide-detail:cols' ||
      spec.id === 'outline-show-detail:cols'
    ) {
      await session.runShellCommand('outline-group:cols')
      await session.page.waitForTimeout(150)
      if (spec.id === 'outline-show-detail:cols') {
        await session.runShellCommand('outline-hide-detail:cols')
        await session.page.waitForTimeout(150)
        await selectSheetAndRange(session.page, 'Data', 'A2:D5')
      }
    }
    if (spec.id === 'scroll-to-active') {
      await session.runShellCommand('page-row:1')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'format-shortcut:Backquote') {
      await session.runShellCommand('format:0.00%')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'format-shortcut:Minus') {
      await session.runShellCommand('border:outer:#000000')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'format-painter:dblclick') {
      await session.runShellCommand('format-painter')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'toggle-ruler') {
      await session.runShellCommand('view-page-layout')
      await session.page.waitForTimeout(600)
    }
    if (spec.id === 'filter-reapply' || spec.id === 'filter-clear') {
      await session.runUniverCommand('genoffice.ctx.filter-by', { by: 'value' })
      await session.page.waitForTimeout(200)
      if (spec.id === 'filter-reapply') {
        await session.page.evaluate(() => {
          const api = (
            window as {
              __genofficeDebug?: {
                univerAPI?: {
                  getActiveWorkbook(): {
                    getActiveSheet(): {
                      getRange(a1: string): { setValue(v: string): void }
                    } | null
                  } | null
                }
              }
            }
          ).__genofficeDebug?.univerAPI
          api?.getActiveWorkbook()?.getActiveSheet()?.getRange('A2').setValue('West')
        })
        await session.page.waitForTimeout(200)
      }
    }
    if (spec.id === 'merge') {
      await selectSheetAndRange(session.page, 'Summary', 'A5:B6')
    }
    if (spec.id === 'fill-series-open') {
      await selectSheetAndRange(session.page, 'Data', 'B2:B5')
    }
    if (spec.id === 'pivot-open') {
      await selectSheetAndRange(session.page, 'Data', 'A1:E5')
    }
    if (spec.id === 'pivot-edit') {
      await selectSheetAndRange(session.page, 'Pivot', 'A4')
      await session.page
        .locator('.pivot-fields-pane button[aria-label*="Close"], .pivot-fields-pane .watch-close')
        .first()
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }

    await session.drainSideEffects()
    const before = await captureSheetsSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    if (spec.nativeFile) await session.queueNativeFile(spec.nativeFile)

    if (spec.expectedAbsent) {
      // Do not invoke expected-absent AI commands; check UI absence only.
    } else if (spec.trigger === 'menu' && spec.menuAction) {
      if (spec.verifySaved && spec.menuAction === 'save') {
        savedBytes = await session.saveWorkbookBytes()
      } else {
        await session.sendMenuAction(spec.menuAction)
      }
    } else if (spec.trigger === 'univer' && spec.univerCommand) {
      await session.runUniverCommand(spec.univerCommand, spec.univerParams)
    } else if (spec.trigger === 'shortcut' && spec.shortcut) {
      const canvas = session.page.locator('canvas[id^=univer-sheet-main-canvas]').first()
      await canvas.focus().catch(() => {})
      await session.page.keyboard.press(spec.shortcut)
    } else {
      await session.runShellCommand(spec.wireCommand ?? spec.id)
    }

    await session.page.waitForTimeout(300)

    if (spec.id === 'insert-shape' || spec.id === 'insert-textbox') {
      const box = await session.page.locator('canvas[id^=univer-sheet-main-canvas]').boundingBox()
      if (box) {
        await session.page.mouse.move(box.x + 360, box.y + 200)
        await session.page.mouse.down()
        await session.page.mouse.move(box.x + 480, box.y + 280, { steps: 4 })
        await session.page.mouse.up()
        await session.page.waitForTimeout(200)
      }
    }

    if (recorder) await recorder.shot('mid')

    if (spec.dialog) {
      dialogObs = await useOpenSheetsDialog({
        page: session.page,
        kind: spec.dialog,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(250)
      if (
        spec.id === 'menu:export-csv' &&
        (await session.page.locator('dialog.co-dialog[open]').count()) > 0
      ) {
        dialogObs = await useOpenSheetsDialog({
          page: session.page,
          kind: 'co-save',
          isBrowser: session.side === 'browser',
        })
        await session.page.waitForTimeout(250)
      }
    } else {
      const coDialog = session.page.locator('dialog.co-dialog[open]')
      if ((await coDialog.count()) > 0) {
        dialogObs = await useOpenSheetsDialog({
          page: session.page,
          kind: 'co-save',
          isBrowser: session.side === 'browser',
        })
        await session.page.waitForTimeout(250)
      }
    }

    await waitForFormulasSettled(session.page, 2000)
    const after = await captureSheetsSnapshot(session.page)
    if (recorder) await recorder.shot('after')
    const fx = await session.drainSideEffects()
    errors.push(...fx.consoleErrors)

    if (spec.id === 'copy' || spec.id === 'cut') {
      const clip = await session.page.evaluate(() => navigator.clipboard.readText().catch(() => ''))
      if (clip) fx.sideEffects.push(`clipboard:${clip.trim().slice(0, 40)}`)
    }
    if (savedBytes && !fx.outputFile) {
      fx.outputFile = { name: 'saved.xlsx', ext: '.xlsx', bytes: savedBytes.length }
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
        const isCsvWarning = spec.id === 'menu:export-csv' && /CSV cannot keep/i.test(text)
        if (text && !isCsvWarning) messages.push(text)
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

    const wbDiff = summarizeWorkbookDiff(before.workbookModel, after.workbookModel)
    const uiDiff = diffSheetsUi(before, after)

    return {
      savedBytes,
      obs: {
        side: session.side,
        dialog: dialogObs,
        messages,
        docChanged: wbDiff.changed,
        docDiffSummary: wbDiff.summary,
        normalizedDocAfter: wbDiff.normalizedAfter,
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
  session: SheetsParitySession,
  spec: SheetsExtraSpec,
  menuEntries: MenuEntryInfo[],
  recordDir?: string,
): Promise<SheetsSideObservation> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG

  try {
    await prepareSheetsContext(session, spec.context)
    const before = await captureSheetsSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    if (spec.nativeFile) await session.queueNativeFile(spec.nativeFile)
    const actionRes = await runSheetsExtraAction(session, spec, menuEntries)
    if (recorder) await recorder.shot('mid')

    if (spec.dialog && actionRes.controlPresent) {
      dialogObs = await useOpenSheetsDialog({
        page: session.page,
        kind: spec.dialog,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(200)
    }

    const after = await captureSheetsSnapshot(session.page)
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

    const wbDiff = summarizeWorkbookDiff(before.workbookModel, after.workbookModel)
    const uiDiff = diffSheetsUi(before, after)

    return {
      side: session.side,
      controlPresent: actionRes.controlPresent,
      controlEnabled: actionRes.controlEnabled,
      dialog: dialogObs,
      messages,
      docChanged: wbDiff.changed,
      docDiffSummary: wbDiff.summary,
      normalizedDocAfter: wbDiff.normalizedAfter,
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
      seed: { type: 'string', default: '20260046' },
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
  checkSheetsDesktopBuild(checkout)

  const outDir = values.out
    ? resolve(typedIn, values.out)
    : join(repository, 'web/test-results/compare/commands-sheets')
  const isFullRun =
    !values.filter && !values['only-commands'] && !values['only-extras'] && !values['only-surgical']
  const mdOut = values['markdown-out']
    ? resolve(typedIn, values['markdown-out'])
    : isFullRun
      ? join(repository, 'docs/excel-command-parity.md')
      : join(outDir, 'commands.md')
  const jsonOut = join(outDir, 'commands.json')
  mkdirSync(outDir, { recursive: true })

  const allCommands = validateSheetsCommandSpecs()
  const filterRe = values.filter ? new RegExp(values.filter, 'i') : null
  const commands =
    values['only-extras'] || values['only-surgical']
      ? []
      : allCommands.filter((c) => !filterRe || filterRe.test(c.id) || filterRe.test(c.category))
  const extras =
    values['only-commands'] || values['only-surgical']
      ? []
      : SHEETS_EXTRA_CONTROLS.filter(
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

  const fixtureDir = mkdtempSync(join(tmpdir(), 'parity-sheets-fixtures-'))
  const fixtures = createSheetsFixtures(fixtureDir)

  console.log(
    `Launching desktop (${checkout}) and browser (web/dist) for ${commands.length} Excel commands + ${extras.length} extra controls${runSurgical ? ' + 9 surgical save checks' : ''}...`,
  )
  const RESTART_EVERY = 90
  let [desktopSession, browserSession] = await Promise.all([
    launchSheetsDesktopSession(checkout, fixtures),
    launchSheetsBrowserSession(join(repository, 'web/dist'), fixtures),
  ])

  const maybeRestart = async (done: number) => {
    if (done === 0 || done % RESTART_EVERY !== 0) return
    console.log(`Restarting sessions at ${done}/${totalItems} to bound memory...`)
    await Promise.allSettled([desktopSession.close(), browserSession.close()])
    ;[desktopSession, browserSession] = await Promise.all([
      launchSheetsDesktopSession(checkout, fixtures),
      launchSheetsBrowserSession(join(repository, 'web/dist'), fixtures),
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

    const rows: SheetsParityRow[] = []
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
      const row = judgeSheetsRow(
        { id: spec.id, surface: 'command', category: spec.category, label: spec.id, spec },
        dRes.obs,
        bRes.obs,
      )
      rows.push(row)
      index++
      console.log(
        `[${index}/${totalItems}] ${row.verdict.padEnd(9)} ${row.id} — ${row.reason.slice(0, 100)}`,
      )
      // toggle-right-to-left throws an upstream Univer CommandService error that leaves the desktop layout engine dirty.
      if (spec.id === 'toggle-right-to-left') {
        console.log('Restarting sessions after toggle-right-to-left upstream layout error...')
        await Promise.allSettled([desktopSession.close(), browserSession.close()])
        ;[desktopSession, browserSession] = await Promise.all([
          launchSheetsDesktopSession(checkout, fixtures),
          launchSheetsBrowserSession(join(repository, 'web/dist'), fixtures),
        ])
      }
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
      const row = judgeSheetsRow(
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
      ? await runSurgicalSaveChecks(desktopSession, browserSession, fixtures)
      : []
    for (const s of surgical) {
      console.log(`[surgical:${s.id}] ${s.verdict.padEnd(9)} — ${s.reason}`)
    }

    const counts = {
      same: rows.filter((r) => r.verdict === 'same').length,
      different: rows.filter((r) => r.verdict === 'different').length,
      absent: rows.filter((r) => r.verdict === 'absent').length,
    }
    const report: SheetsParityReport = {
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
    writeSheetsReportFiles(report, jsonOut, mdOut)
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
