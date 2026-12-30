import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  test: {
    /** Each packs only what its own tests run, and only when one of them is chosen: the library needs Node.js 26. */
    projects: [
      {
        extends: true,
        test: {
          name: 'web',
          include: ['tests/*.test.ts'],
          globalSetup: 'tests/cli-package-setup.ts',
        },
      },
      {
        extends: true,
        test: {
          name: 'library',
          include: ['library/*/tests/*.test.ts'],
          globalSetup: 'library/files/tests/package-setup.ts',
        },
      },
    ],
    /** The time that GenOffice gives its command line tests. A busy machine takes ten times as long as an idle one. */
    testTimeout: 60_000,
    maxWorkers: 3,
  },
  resolve: {
    alias: [
      { find: /^buffer$/, replacement: local('node_modules/buffer/index.js') },
      { find: /^events$/, replacement: local('node_modules/events/events.js') },
      { find: /^jszip-real$/, replacement: local('../node_modules/jszip/dist/jszip.min.js') },
    ],
  },
})
