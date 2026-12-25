/** Stands in for `node:module` in GenOffice's `dom.ts`, which looks jsdom up in node_modules. */
import { fileURLToPath } from 'node:url'

export const createRequire = () => ({
  resolve: () => fileURLToPath(new URL('./jsdom.cjs', import.meta.url)),
})
