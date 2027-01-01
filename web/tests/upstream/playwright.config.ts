import { createHash } from 'node:crypto'
import Module from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
const web = resolve(here, '../..')
const e2e = resolve(web, '../e2e')

// The specs import `./helpers`. This is the one place that gives them ours without changing them.
const resolver = Module as unknown as {
  _resolveFilename(request: string, parent?: { filename?: string }, ...rest: unknown[]): string
}
const resolveFilename = resolver._resolveFilename
resolver._resolveFilename = function (request, parent, ...rest) {
  const from = dirname(parent?.filename ?? '')
  const isHelpers =
    from === e2e && resolve(from, request).replace(/\.ts$/, '') === resolve(e2e, 'helpers')
  return resolveFilename.call(
    this,
    isHelpers ? resolve(here, 'helpers.ts') : request,
    parent,
    ...rest,
  )
}

const port = 40_000 + (createHash('sha256').update(web).digest().readUInt16BE() % 9_000)
const origin = `http://localhost:${port}`
process.env.CLARA_OFFICE_ORIGIN = origin

export default defineConfig({
  testDir: e2e,
  projects: [
    { name: 'docs', testMatch: /\/docs-[^/]*\.spec\.ts$/ },
    { name: 'sheets', testMatch: /\/sheets-[^/]*\.spec\.ts$/ },
    { name: 'slides', testMatch: /\/[^/]*slides[^/]*\.spec\.ts$/ },
    {
      name: 'pdf',
      testMatch:
        /\/(?:pdf-[^/]*|mcp-read-pdf|ai-panel-side|dialogs-find-key|ribbon-split-halves|rtl-document-direction|theme-visual|view-control|voice-quick)\.spec\.ts$/,
      grep: /(?:pdf-[^ ]*|mcp-read-pdf)\.spec\.ts|\.spec\.ts .*\b(?:pdf|PDF)\b/,
    },
  ],
  outputDir: resolve(web, '../test-results/upstream'),
  globalSetup: resolve(here, 'browser.ts'),
  reporter: [[resolve(here, 'reporter.ts')]],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  use: { channel: process.env.BROWSER_CHANNEL },
  webServer: {
    command: `node tests/upstream/server.mjs ${port}`,
    cwd: web,
    url: `${origin}/embed.js`,
    reuseExistingServer: false,
  },
})
