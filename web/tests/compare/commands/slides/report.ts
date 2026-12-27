import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { sanitizeSlidesText } from './judge.ts'
import type { SlidesParityReport, SlidesParityRow } from './types.ts'

const esc = (text: string) =>
  sanitizeSlidesText(text).replaceAll('|', '\\|').replace(/\r?\n/g, ' ').trim()

function formatSideCell(row: SlidesParityRow, side: 'desktop' | 'browser'): string {
  const obs = row[side]
  const bits: string[] = []
  if (obs.dialog.opened) {
    bits.push(`dialog: ${obs.dialog.title || obs.dialog.kind} (${obs.dialog.usedAction})`)
  }
  if (obs.docChanged) bits.push(obs.docDiffSummary)
  const uiKeys = Object.keys(obs.uiDiff)
  if (uiKeys.length > 0) bits.push(`ui: ${uiKeys.join(', ')}`)
  if (obs.messages.length > 0) {
    bits.push(`msg: ${obs.messages.map(sanitizeSlidesText).filter(Boolean).join(' / ')}`)
  }
  if (obs.outputFile) bits.push(`file: ${obs.outputFile.ext} (${obs.outputFile.bytes} B)`)
  if (obs.sideEffects.length > 0) {
    bits.push(`fx: ${obs.sideEffects.map(sanitizeSlidesText).join(', ')}`)
  }
  if (obs.errors.length > 0) bits.push(`ERR: ${obs.errors[0]}`)
  return bits.length > 0 ? bits.join('; ') : 'no change'
}

export function renderSlidesMarkdown(report: SlidesParityReport): string {
  const surgicalSame = report.surgical.filter((s) => s.verdict === 'same').length
  const lines: string[] = [
    '# PowerPoint Command & UI Parity Table',
    '',
    `Generated from GenOffice commit \`${report.genofficeCommit}\` comparing desktop (${report.desktopVersion}) and browser (${report.browserVersion}).`,
    '',
    'Regenerate with one command:',
    '',
    '```bash',
    'cd web && npm run compare:commands:slides',
    '```',
    '',
    '## Summary',
    '',
    '| Metric | Count |',
    '| --- | ---: |',
    `| GenOffice PowerPoint command entries | ${report.totalCommands} |`,
    `| Extra UI controls (QAT, ribbon, context menus, status bar, side panes, app menu) | ${report.totalExtras} |`,
    `| Total command & UI rows | ${report.rows.length} |`,
    `| \`same\` | ${report.counts.same} |`,
    `| \`different\` | ${report.counts.different} |`,
    `| \`absent\` | ${report.counts.absent} |`,
    `| Surgical single-edit save checks (\`same\` / total) | ${surgicalSame} / ${report.surgical.length} |`,
    '',
  ]

  if (report.surgical.length > 0) {
    lines.push('## Surgical Single-Edit Save Verification (10 Edit Types)', '')
    lines.push(
      '| Edit Type | Action | Verdict | Desktop Changed Parts | Browser Changed Parts | Notes |',
    )
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const s of report.surgical) {
      lines.push(
        `| \`${s.id}\` | ${esc(s.description)} | **${s.verdict}** | ${esc(s.desktopChangedParts.join(', ') || 'none')} | ${esc(s.browserChangedParts.join(', ') || 'none')} | ${esc(s.reason)} |`,
      )
    }
    lines.push('')
  }

  const differentRows = report.rows.filter((r) => r.verdict === 'different')
  if (differentRows.length > 0) {
    lines.push('## Differences', '')
    lines.push('| ID | Surface | Desktop | Browser | Reason |')
    lines.push('| --- | --- | --- | --- | --- |')
    for (const r of differentRows) {
      lines.push(
        `| \`${esc(r.id)}\` | ${r.surface} | ${esc(formatSideCell(r, 'desktop'))} | ${esc(formatSideCell(r, 'browser'))} | ${esc(r.reason)} |`,
      )
    }
    lines.push('')
  }

  const absentRows = report.rows.filter((r) => r.verdict === 'absent')
  if (absentRows.length > 0) {
    lines.push('## Absent (Issue #28 Out of Scope)', '')
    lines.push('| ID | Surface | Bucket | Reason |')
    lines.push('| --- | --- | --- | --- |')
    for (const r of absentRows) {
      lines.push(
        `| \`${esc(r.id)}\` | ${r.surface} | ${r.outOfScope?.bucket ?? 'unspecified'} | ${esc(r.reason)} |`,
      )
    }
    lines.push('')
  }

  lines.push('## Full Table', '')
  lines.push('| # | ID | Surface | Category | Verdict | Desktop | Browser | Reason / Notes |')
  lines.push('| ---: | --- | --- | --- | --- | --- | --- | --- |')
  report.rows.forEach((r, idx) => {
    lines.push(
      `| ${idx + 1} | \`${esc(r.id)}\` | ${r.surface} | ${esc(r.category)} | **${r.verdict}** | ${esc(formatSideCell(r, 'desktop'))} | ${esc(formatSideCell(r, 'browser'))} | ${esc(r.reason)} |`,
    )
  })
  lines.push('')
  return lines.join('\n')
}

export function writeSlidesReportFiles(
  report: SlidesParityReport,
  jsonPath: string,
  mdPath: string,
): void {
  mkdirSync(dirname(jsonPath), { recursive: true })
  mkdirSync(dirname(mdPath), { recursive: true })
  writeFileSync(jsonPath, JSON.stringify(report, null, 2))
  writeFileSync(mdPath, renderSlidesMarkdown(report))
}
