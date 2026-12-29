import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { bundle } from './test-setup'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const windowsExcluded =
  process.platform === 'win32'
    ? [
        // Stripped in clara-office (build-cli.mjs LEFT_OUT) or POSIX-only chmod(0600) check.
        'tests/app-export.test.ts',
        'tests/cloud.test.ts',
        'tests/install.test.ts',
        'tests/mcp-http.test.ts',
        'tests/mcp-install.test.ts',
        'tests/suggest.test.ts',
      ]
    : []

export default defineConfig({
  root: local('../../packages/cli'),
  plugins: [
    {
      name: 'wasm-engine',
      enforce: 'pre',
      // Vitest does not ask a plugin to resolve Node's own modules.
      transform: (code, id) =>
        id.endsWith('/xlsx-sidecar-client.ts')
          ? code.replace("'node:child_process'", JSON.stringify(local('engine-process.ts')))
          : null,
    },
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', ...windowsExcluded],
    testTimeout: 60_000,
    globalSetup: local('test-setup.ts'),
    env: { XLSX_SIDECAR_PATH: `${bundle}/engine.cjs` },
  },
})
