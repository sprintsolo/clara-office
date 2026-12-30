import type { Page } from 'playwright-core'
import type { Office } from './browser'

type Report = { ok: boolean; error?: string }
export type Answers = Record<string, (...args: never[]) => unknown>

const EDITORS = {
  docx: {
    site: 'docs.html',
    preloadGlobal: 'desktop',
    opener: 'consumePendingOpen',
    name: 'document.docx',
  },
  pptx: {
    site: 'slides.html',
    preloadGlobal: 'slidesApi',
    opener: 'consumePendingOpen',
    name: 'document.pptx',
  },
  xlsx: {
    site: 'sheets.html',
    preloadGlobal: 'desktopApi',
    opener: 'selectWorkbook',
    name: 'document.xlsx',
  },
}

type Editor = {
  page: Page
  format: keyof typeof EDITORS
  headlessExport: unknown
  answers: Answers
}

declare global {
  interface Window {
    claraAnswer(name: string, args: unknown[]): Promise<unknown>
    claraOpened?: unknown
  }
}

function takeOver({
  preloadGlobal,
  opener,
  headlessExport,
  names,
}: {
  preloadGlobal: string
  opener: string
  headlessExport: unknown
  names: string[]
}) {
  let isAsked = false
  let calls: Record<string, (...args: unknown[]) => Promise<unknown>>
  Object.defineProperty(window, preloadGlobal, {
    get: () => calls,
    set(given: typeof calls) {
      calls = {
        ...given,
        async consumeHeadlessExport() {
          if (isAsked) return null
          isAsked = true
          return headlessExport
        },
        isHeadlessExport: async () => true,
        async [opener](...args) {
          try {
            return (window.claraOpened = await given[opener]!(...args))
          } catch (error) {
            void window.claraAnswer('headlessExportDone', [{ ok: false, error: String(error) }])
            throw error
          }
        },
      }
      for (const name of names) calls[name] = (...args) => window.claraAnswer(name, args)
    },
  })
}

export async function exportFrom(
  office: Office,
  { page, format, headlessExport, answers }: Editor,
  source: Uint8Array,
): Promise<Report> {
  const { site, name, ...calls } = EDITORS[format]
  const report = Promise.withResolvers<Report>()
  const all: Answers = {
    ...answers,
    headlessExportDone: (result: Report) => report.resolve(result),
  }
  await page.exposeFunction('claraAnswer', (name: string, args: never[]) => all[name]!(...args))
  await page.addInitScript(takeOver, { ...calls, headlessExport, names: Object.keys(all) })
  office.serve(name, source)
  const shown = office.show(page, `${site}?lang=en&file=/${name}`)
  const [outcome] = await Promise.all([report.promise, shown])
  return outcome
}
