import { fileURLToPath } from 'node:url'

export const createRequire = () => ({
  resolve: () => fileURLToPath(new URL('./jsdom.cjs', import.meta.url)),
})
