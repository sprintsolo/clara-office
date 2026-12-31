import { build } from 'esbuild'
import { expect, test } from 'vitest'
import { inThePlaceOf } from '../build.mjs'

test('the build stops when a module of ours takes the place of nothing', async () => {
  const ours = new Map([['../util/zip', 'zip/after-password.cjs']])
  const buildOf = (contents: string) =>
    build({
      stdin: { contents, resolveDir: import.meta.dirname },
      plugins: [inThePlaceOf('damage', /./, ours)],
      bundle: true,
      write: false,
      logLevel: 'silent',
    })
  const { outputFiles } = await buildOf("require('../util/zip').isValidZip()")
  expect(outputFiles[0]!.text).toMatch(/isValidZip = \(\) => true/)
  await expect(buildOf('0')).rejects.toThrow(/nothing imports "\.\.\/util\/zip" any more/)
})
