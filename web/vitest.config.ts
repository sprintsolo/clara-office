import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  test: { include: ['tests/*.test.ts'] },
  // The polyfills the worker gets, not Node's own modules.
  resolve: {
    alias: [
      { find: /^buffer$/, replacement: local('node_modules/buffer/index.js') },
      { find: /^events$/, replacement: local('node_modules/events/events.js') },
    ],
  },
})
