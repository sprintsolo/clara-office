import './docs-print.css'

export async function printSheetsOnOwnPaper(): Promise<{ ok: true }> {
  const preview = document.querySelector<HTMLElement>('.pagination-preview')!
  const chosen = [...preview.querySelectorAll<HTMLElement>('.pv-page:not(.pv-print-skip)')]
  preview.style.setProperty('--screen-pixels', String(devicePixelRatio))
  const papers = new Map<string, string>()
  for (const sheet of chosen) {
    const { width, height } = sheet.style
    const size = `${width} ${height}`
    if (!papers.has(size)) papers.set(size, `paper-${papers.size}`)
    sheet.style.setProperty('page', papers.get(size)!)
    sheet.classList.remove('pv-print-turn')
  }
  chosen.at(-1)?.classList.add('pv-print-tail')
  const rules = document.createElement('style')
  rules.textContent = [...papers]
    .map(([size, name]) => `@page ${name} { size: ${size}; margin: 0 }`)
    .join('\n')
  document.head.append(rules)
  const printed = new Promise((resolve) =>
    window.addEventListener('afterprint', resolve, { once: true }),
  )
  window.print()
  await printed
  rules.remove()
  chosen.at(-1)?.classList.remove('pv-print-tail')
  return { ok: true }
}
