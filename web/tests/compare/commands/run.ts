import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { repository } from '../sides.ts'
import { useOpenDialog } from './dialogs.ts'
import { EXTRA_CONTROLS, runExtraAction } from './extras.ts'
import { createFixtures, type ParityFixtures } from './fixtures.ts'
import {
  captureSnapshot,
  checkDesktopBuild,
  launchBrowserSession,
  launchDesktopSession,
  prepareContext,
  readUpstreamCommit,
  startScreencast,
  type MenuEntryInfo,
  type ParitySession,
} from './harness.ts'
import { diffUi, judgeRow, summarizeDocDiff } from './judge.ts'
import { writeReportFiles } from './report.ts'
import { validateCommandSpecs } from './specs.ts'
import type {
  CommandSpec,
  DialogObservation,
  ExtraControlSpec,
  ParityReport,
  ParityRow,
  SideObservation,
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

function findMenuForCommand(
  id: string,
  entries: MenuEntryInfo[],
  desktopLabel?: string,
): MenuEntryInfo | undefined {
  const byId = entries.find((e) => e.id === `docs-cmd:${id}` || e.id === id)
  if (byId) return byId
  if (desktopLabel) {
    const exact = entries.find((e) => e.label === desktopLabel)
    if (exact) return exact
  }
  return undefined
}

async function runCommandOnSide(
  session: ParitySession,
  spec: CommandSpec,
  fixtures: ParityFixtures,
  menuEntries: MenuEntryInfo[],
  desktopMenuLabel?: string,
  recordDir?: string,
): Promise<SideObservation> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG

  try {
    await prepareContext(session, spec.context, fixtures)
    if (spec.id === 'zoom-100') {
      await session.sendMenuCommand('zoom-in')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'page-number-remove') {
      await session.sendMenuCommand('page-number', 'footer,center')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'indent-decrease') {
      await session.sendMenuCommand('indent-increase')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'align-left') {
      await session.sendMenuCommand('align-center')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'direction-ltr') {
      await session.sendMenuCommand('direction-rtl')
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'format-object') {
      await session.page
        .locator('.ribbon-tab[data-tab="home"]')
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'go-back') {
      await session.page
        .locator('.ProseMirror p', { hasText: 'Bravo quick' })
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'table-repeat-header') {
      await session.page
        .locator('.ProseMirror td', { hasText: 'Item' })
        .first()
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'hf-link-previous') {
      await session.page
        .locator('.ProseMirror p', { hasText: 'Second section' })
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(100)
      await session.sendMenuCommand('edit-header-footer', 'header')
      await session.page.waitForTimeout(200)
    }
    if (spec.id === 'table-border-painter' || spec.id === 'table-pen') {
      await session.page
        .locator('.ribbon-tab[data-tab="tableDesign"]')
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'ink-tool') {
      await session.page
        .locator('.ribbon-tab[data-tab="draw"]')
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'mailings-preview-results') {
      await session.page
        .locator('.ribbon-tab[data-tab="mailings"]')
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    if (spec.id === 'table-formula') {
      await session.page
        .locator('.ProseMirror tr')
        .nth(3)
        .locator('td')
        .nth(1)
        .click()
        .catch(() => {})
      await session.page.waitForTimeout(150)
    }
    const before = await captureSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    let nativeFilePath: string | undefined
    if (spec.nativeFile) nativeFilePath = await session.queueNativeFile(spec.nativeFile)

    let payload = spec.payload
    if (spec.id === 'open-path') payload = fixtures.snippetDocx
    if (
      spec.id === 'spell-ignore-once' ||
      spec.id === 'spell-replace' ||
      spec.id === 'spell-autocorrect'
    ) {
      const pos = before.selection?.from ?? 1
      payload =
        spec.id === 'spell-ignore-once'
          ? JSON.stringify({ pos, word: 'mispelled', marked: false, story: false })
          : JSON.stringify({
              pos,
              word: 'mispelled',
              to: 'misspelled',
              marked: false,
              story: false,
            })
    }
    if (spec.id === 'comment-reply' || spec.id === 'comment-edit' || spec.id === 'comment-reopen') {
      const cid = await session.page.evaluate(() => {
        const el =
          document.querySelector('[data-comment-id]') ??
          document.querySelector('.comment-card[data-id]')
        return el?.getAttribute('data-comment-id') ?? el?.getAttribute('data-id') ?? '0'
      })
      payload = cid
    }
    if (spec.id === 'list-style-modify') {
      const styleId = await session.page.evaluate(() => {
        const ed = (
          window as {
            __aidocs?: {
              editor?: {
                storage?: {
                  listNumbering?: {
                    styles?:
                      | Map<string, { styleId: string; custom?: boolean }>
                      | Array<{ styleId: string; custom?: boolean }>
                    defs?: Map<string, { listStyleId?: string }>
                  }
                }
              }
            }
          }
        ).__aidocs?.editor
        const raw = ed?.storage?.listNumbering?.styles
        const list = Array.isArray(raw)
          ? raw
          : raw &&
              typeof (raw as Map<string, { styleId: string; custom?: boolean }>).values ===
                'function'
            ? [...(raw as Map<string, { styleId: string; custom?: boolean }>).values()]
            : []
        const fromStyles = list.find((s) => s.custom)?.styleId ?? list.at(-1)?.styleId
        if (fromStyles) return fromStyles
        const defs = ed?.storage?.listNumbering?.defs
        if (defs && typeof defs.values === 'function') {
          for (const def of defs.values()) {
            if (def.listStyleId) return def.listStyleId
          }
        }
        return ''
      })
      if (styleId) {
        payload = JSON.stringify({
          styleId,
          name: 'ParityListStyleModified',
          levels: [{ numFmt: 'upperRoman', lvlText: '%1)', start: 1 }],
        })
      }
    }
    if (spec.id === 'design-style-set-delete') {
      const savedId = await session.page.evaluate(() => {
        for (const k of Object.keys(localStorage)) {
          if (!/styleSet/i.test(k)) continue
          try {
            const parsed = JSON.parse(localStorage.getItem(k) ?? '[]') as Array<{
              id?: string
              name?: string
            }>
            const hit = parsed.find((s) => s.name === 'ParityTempSet') ?? parsed[0]
            if (hit?.id) return hit.id
          } catch {}
        }
        return ''
      })
      if (savedId) payload = savedId
    }

    if (spec.trigger === 'role' && spec.shortcut) {
      await session.page.keyboard.press(spec.shortcut)
    } else if (spec.trigger !== 'planned') {
      await session.sendMenuCommand(spec.id, payload)
    }

    await session.page.waitForTimeout(300)
    if (spec.id === 'insert-shape' || spec.id === 'insert-vertical-text-box') {
      const box = await session.page.locator('.ProseMirror.doc-page').boundingBox()
      if (box) {
        await session.page.mouse.move(box.x + 120, box.y + 180)
        await session.page.mouse.down()
        await session.page.mouse.move(box.x + 260, box.y + 260, { steps: 4 })
        await session.page.mouse.up()
        await session.page.waitForTimeout(200)
      }
    }
    if (recorder) await recorder.shot('mid')

    if (spec.dialog) {
      dialogObs = await useOpenDialog({
        page: session.page,
        kind: spec.dialog,
        nativeFilePath,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(250)
    } else {
      const coDialog = session.page.locator('dialog.co-dialog[open]')
      if ((await coDialog.count()) > 0) {
        dialogObs = await useOpenDialog({
          page: session.page,
          kind: 'default',
          nativeFilePath,
          isBrowser: session.side === 'browser',
        })
        await session.page.waitForTimeout(250)
      }
    }

    const after = await captureSnapshot(session.page)
    if (recorder) await recorder.shot('after')
    const fx = await session.drainSideEffects()
    errors.push(...fx.consoleErrors)
    if (spec.id === 'copy') {
      const clip = await session.page.evaluate(() => navigator.clipboard.readText().catch(() => ''))
      if (clip) fx.sideEffects.push(`clipboard:${clip.slice(0, 40)}`)
    }

    const messages: string[] = []
    if (after.statusText && after.statusText !== before.statusText) messages.push(after.statusText)
    messages.push(...fx.browserAlerts)
    for (const ev of fx.nativeEvents) {
      if (ev.kind === 'native-message' || ev.kind === 'native-error') {
        const text = [ev.message, ev.detail].filter(Boolean).join(': ')
        const alreadyAlerted = fx.browserAlerts.some((a) => a === `alert: ${text}` || a === text)
        if (!alreadyAlerted) messages.push(text)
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

    const docDiff = summarizeDocDiff(before.docJson, after.docJson)
    const subDiff = summarizeDocDiff(before.subDocJson, after.subDocJson)
    const docChanged = docDiff.changed || subDiff.changed
    const uiDiff = diffUi(before, after)
    const menu = findMenuForCommand(spec.id, menuEntries, desktopMenuLabel)

    return {
      side: session.side,
      ...(menu
        ? { menuPresent: true, menuEnabled: menu.enabled, menuChecked: menu.checked }
        : { menuPresent: false }),
      dialog: dialogObs,
      messages,
      docChanged,
      docDiffSummary: docDiff.changed
        ? docDiff.summary
        : subDiff.changed
          ? `sub-editor ${subDiff.summary}`
          : 'unchanged',
      normalizedDocAfter: docDiff.normalizedAfter,
      normalizedSubDocAfter: subDiff.normalizedAfter,
      uiDiff,
      sideEffects: fx.sideEffects,
      outputFile: fx.outputFile,
      errors,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    return {
      side: session.side,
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

async function runExtraOnSide(
  session: ParitySession,
  spec: ExtraControlSpec,
  fixtures: ParityFixtures,
  menuEntries: MenuEntryInfo[],
  recordDir?: string,
): Promise<SideObservation> {
  const started = Date.now()
  const recorder = recordDir ? await startScreencast(session.page, recordDir, session.side) : null
  const errors: string[] = []
  let dialogObs: DialogObservation = NO_DIALOG

  try {
    await prepareContext(session, spec.context, fixtures)
    const before = await captureSnapshot(session.page)
    if (recorder) await recorder.shot('before')

    const nativeFilePath = spec.nativeFile
      ? await session.queueNativeFile(spec.nativeFile)
      : undefined
    const actionRes = await runExtraAction(session, spec, menuEntries)
    if (recorder) await recorder.shot('mid')

    if (spec.dialog && actionRes.controlPresent) {
      dialogObs = await useOpenDialog({
        page: session.page,
        kind: spec.dialog,
        nativeFilePath,
        isBrowser: session.side === 'browser',
      })
      await session.page.waitForTimeout(200)
    }

    const after = await captureSnapshot(session.page)
    if (recorder) await recorder.shot('after')
    const fx = await session.drainSideEffects()
    errors.push(...fx.consoleErrors)

    const messages: string[] = []
    if (after.statusText && after.statusText !== before.statusText) messages.push(after.statusText)
    if (actionRes.note) messages.push(actionRes.note)
    messages.push(...fx.browserAlerts)

    const docDiff = summarizeDocDiff(before.docJson, after.docJson)
    const uiDiff = diffUi(before, after)

    return {
      side: session.side,
      controlPresent: actionRes.controlPresent,
      controlEnabled: actionRes.controlEnabled,
      dialog: dialogObs,
      messages,
      docChanged: docDiff.changed,
      docDiffSummary: docDiff.summary,
      normalizedDocAfter: docDiff.normalizedAfter,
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
      seed: { type: 'string', default: '20260026' },
      'only-commands': { type: 'boolean', default: false },
      'only-extras': { type: 'boolean', default: false },
    },
  })

  const typedIn = process.env.INIT_CWD ?? process.cwd()
  const checkout =
    (values.desktop && resolve(typedIn, values.desktop)) ||
    (process.env.GENOFFICE_DESKTOP && resolve(typedIn, process.env.GENOFFICE_DESKTOP))
  if (!checkout) {
    throw new Error('Set GENOFFICE_DESKTOP or pass --desktop <path> to a built GenOffice checkout')
  }
  checkDesktopBuild(checkout)

  const outDir = values.out
    ? resolve(typedIn, values.out)
    : join(repository, 'web/test-results/compare/commands')
  const isFullRun = !values.filter && !values['only-commands'] && !values['only-extras']
  const mdOut = values['markdown-out']
    ? resolve(typedIn, values['markdown-out'])
    : isFullRun
      ? join(repository, 'docs/word-command-parity.md')
      : join(outDir, 'commands.md')
  const jsonOut = join(outDir, 'commands.json')
  mkdirSync(outDir, { recursive: true })

  const allCommands = validateCommandSpecs()
  const filterRe = values.filter ? new RegExp(values.filter, 'i') : null
  const commands = values['only-extras']
    ? []
    : allCommands.filter((c) => !filterRe || filterRe.test(c.id) || filterRe.test(c.category))
  const extras = values['only-commands']
    ? []
    : EXTRA_CONTROLS.filter((e) => !filterRe || filterRe.test(e.id) || filterRe.test(e.label))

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

  const fixtureDir = mkdtempSync(join(tmpdir(), 'parity-fixtures-'))
  const fixtures = createFixtures(fixtureDir)

  console.log(
    `Launching desktop (${checkout}) and browser (web/dist) for ${commands.length} commands + ${extras.length} extra controls...`,
  )
  const RESTART_EVERY = 120
  let [desktopSession, browserSession] = await Promise.all([
    launchDesktopSession(checkout, fixtures),
    launchBrowserSession(join(repository, 'web/dist'), fixtures),
  ])
  const maybeRestart = async (done: number) => {
    if (done === 0 || done % RESTART_EVERY !== 0) return
    console.log(`Restarting sessions at ${done}/${totalItems} to bound memory...`)
    await Promise.allSettled([desktopSession.close(), browserSession.close()])
    ;[desktopSession, browserSession] = await Promise.all([
      launchDesktopSession(checkout, fixtures),
      launchBrowserSession(join(repository, 'web/dist'), fixtures),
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

    const rows: ParityRow[] = []
    let index = 0

    for (const spec of commands) {
      await maybeRestart(index)
      const recDir = sampled.has(index)
        ? join(
            recordingsDir,
            `${String(index + 1).padStart(3, '0')}-${spec.id.replace(/[^a-z0-9_-]/gi, '_')}`,
          )
        : undefined
      const desktopMenuEntry = findMenuForCommand(spec.id, desktopMenu)
      const dObs = await runCommandOnSide(
        desktopSession,
        spec,
        fixtures,
        desktopMenu,
        desktopMenuEntry?.label,
        recDir,
      )
      const bObs = await runCommandOnSide(
        browserSession,
        spec,
        fixtures,
        browserMenu,
        desktopMenuEntry?.label,
        recDir,
      )
      const row = judgeRow(
        { id: spec.id, surface: 'command', category: spec.category, label: spec.id, spec },
        dObs,
        bObs,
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
      const dObs = await runExtraOnSide(desktopSession, spec, fixtures, desktopMenu, recDir)
      const bObs = await runExtraOnSide(browserSession, spec, fixtures, browserMenu, recDir)
      const row = judgeRow(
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

    const counts = {
      same: rows.filter((r) => r.verdict === 'same').length,
      different: rows.filter((r) => r.verdict === 'different').length,
      absent: rows.filter((r) => r.verdict === 'absent').length,
    }
    const report: ParityReport = {
      generatedAt: new Date().toISOString(),
      genofficeCommit: readUpstreamCommit(),
      desktopVersion: desktopSession.version,
      browserVersion: browserSession.version,
      totalCommands: commands.length,
      totalExtras: extras.length,
      counts,
      rows,
    }
    writeReportFiles(report, jsonOut, mdOut)
    const unexpectedDifferent = rows.filter(
      (r) => r.verdict === 'different' && !r.outOfScope,
    ).length
    console.log(
      `\nDone: ${rows.length} rows (${counts.same} same, ${counts.different} different [${unexpectedDifferent} unexpected], ${counts.absent} absent)\n` +
        `Table: ${mdOut}\nJSON:  ${jsonOut}`,
    )
    if (unexpectedDifferent > 0) process.exitCode = 1
  } finally {
    await Promise.allSettled([desktopSession.close(), browserSession.close()])
    rmSync(fixtureDir, { recursive: true, force: true })
  }
}

await main()
