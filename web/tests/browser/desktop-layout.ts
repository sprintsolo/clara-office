import { mkdtempSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, type Plugin } from 'esbuild'

const repository = resolve(import.meta.dirname, '../../..')

export interface Box {
  lines: string[]
  height: number
  heightOfText: number
  autofit?: string
  scale: number
  scaleThatFits: number
}

const assetsAsPaths: Plugin = {
  name: 'assets-as-paths',
  setup({ onResolve, onLoad, resolve: find }) {
    onResolve({ filter: /\?asset$/ }, async ({ path, ...from }) => ({
      path: (await find(path.replace('?asset', ''), { ...from, kind: 'import-statement' })).path,
      namespace: 'asset',
    }))
    onLoad({ filter: /./, namespace: 'asset' }, ({ path }) => ({
      contents: `export default ${JSON.stringify(path)}`,
    }))
  },
}

const FONTS = 'apps/slides/src/main/fonts'
const PRIVATE_FONTS = [
  ['function officeFontDirs(): string[] {', 'return []'],
  ['function appleFontAssetDirs(): string[] {', 'return []'],
  ['function cloudFontBase(): string | undefined {', 'return undefined'],
] as const

/** Chromium does not find the fonts that Office and macOS keep for themselves, so a page can not measure them. */
const withoutPrivateFonts: Plugin = {
  name: 'without-private-fonts',
  setup({ onLoad }) {
    onLoad({ filter: new RegExp(`/${FONTS}\\.ts$`) }, ({ path }) => {
      let contents = readFileSync(path, 'utf8')
      for (const [start, answer] of PRIVATE_FONTS) {
        if (contents.split(start).length !== 2)
          throw new Error(`${FONTS}.ts no longer has this once: ${start}`)
        contents = contents.replace(start, `${start} ${answer};`)
      }
      return { contents, loader: 'ts' }
    })
  },
}

const LAY_OUT = `
import { openPptx } from '@genoffice/pptx-engine'
import { buildRenderSlide, layoutText, makeViewport } from '@genoffice/pptx-render'
import { createSystemFontMetrics } from './${FONTS}'

export async function layOut(bytes, fitWidthPx) {
  const { deck } = await openPptx(bytes)
  const metrics = createSystemFontMetrics()
  return deck.slides.map((slide) => {
    const { nodes } = buildRenderSlide(slide, deck.size, { fitWidthPx, metrics })
    return nodes.flatMap((node) => {
      const cells = node.type === 'table' ? node.cells.flat() : [node]
      const { text: body } = slide.elements.find((element) => element.id === node.sourceId)
      return cells.map(({ text, box }) => ({
        lines: text.lines.map((line) => line.runs.map((run) => run.text).join('')),
        height: (box ?? node.box).h,
        heightOfText: text.contentHeight + text.insets.t + text.insets.b,
        autofit: text.autofit,
        scale: text.fontScale,
        scaleThatFits: body?.autofit !== 'shrink' ? 1 : layoutText({
          body, metrics, boxWidthPx: node.box.w, boxHeightPx: node.box.h,
          vp: makeViewport(deck.size, fitWidthPx), refitAutofit: true,
        }).fontScale,
      }))
    })
  })
}`

/** GenOffice's main process, with the fonts of this computer that a page can see too, but without its window. */
export async function desktopLayout(): Promise<
  (deck: Uint8Array, fitWidthPx: number) => Promise<Box[][]>
> {
  const outfile = join(mkdtempSync(join(tmpdir(), 'desktop-layout-')), 'layout.cjs')
  await build({
    stdin: { contents: LAY_OUT, resolveDir: repository },
    absWorkingDir: repository,
    nodePaths: [join(dirname(createRequire(import.meta.url).resolve('esbuild')), '../..')],
    bundle: true,
    platform: 'node',
    outfile,
    logLevel: 'error',
    plugins: [assetsAsPaths, withoutPrivateFonts],
  })
  return createRequire(import.meta.url)(outfile).layOut
}
