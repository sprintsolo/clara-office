/** GenOffice's own tests for its command line, on the WebAssembly engine. */
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { bundle } from './test-setup'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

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
    testTimeout: 60_000,
    globalSetup: local('test-setup.ts'),
    env: { XLSX_SIDECAR_PATH: `${bundle}/engine.cjs` },
  },
})
