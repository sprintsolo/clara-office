/**
 * Other people's code and data that no package manager knows about: copied into GenOffice's sources,
 * shipped inside an npm package under a license of its own, or linked into the Excel engine.
 * notices.mjs writes the entries a build contains and stops at a file that needs one.
 *
 * `files` are the patterns of upstream.mjs, and `text` the license, from the root of the repository.
 */
import { inAny, matches } from './upstream.mjs'

export const ENGINE = 'web/engine/dist/xlsx-engine.wasm'
export const RUST_LIBRARY = 'RUST-STANDARD-LIBRARY.html'

const FONTS = 'apps/docs/src/renderer/fonts'
const OFL = { license: 'OFL-1.1', text: `${FONTS}/LICENSE-OFL.txt` }
const NOTO_CJK = 'https://github.com/notofonts/noto-cjk'
const ADOBE_SANS =
  'Copyright 2014-2021 Adobe (http://www.adobe.com/), Google LLC, with Reserved Font Name "Source"'
const ADOBE_SERIF =
  'Copyright 2017-2024 Adobe (http://www.adobe.com/), with Reserved Font Name "Source"'

export const COPIED = [
  {
    name: 'libeot, the MicroType Express decoder',
    license: 'MPL-2.0',
    url: 'https://github.com/umanwizard/libeot',
    files: ['packages/pptx-engine/src/vendor/mtx/*'],
    note: 'By Brennan T. Vincent, ported to TypeScript by GenOffice. The PATENTS file that the license mentions is at https://github.com/umanwizard/libeot/blob/master/PATENTS.',
    text: 'packages/pptx-engine/src/vendor/mtx/LICENSE',
  },
  {
    name: 'emf-converter 2.0.2',
    license: 'Apache-2.0',
    url: 'https://github.com/ChristopherVR/emf-converter',
    files: ['packages/docx-engine/src/vendor/emf-converter/*'],
    note: 'Changed by GenOffice. README.md in that folder lists the changes.',
    text: 'packages/docx-engine/src/vendor/emf-converter/LICENSE',
  },
  {
    name: 'WordNet 3.0',
    license: 'WordNet license',
    url: 'https://wordnet.princeton.edu',
    files: ['apps/slides/src/renderer/assets/thesaurus-en.txt'],
    note: 'The synonym list of the thesaurus, derived from the WordNet database.',
    text: 'LICENSE-WORDNET.txt',
  },
  {
    name: 'Univer',
    license: 'Apache-2.0',
    url: 'https://github.com/dream-num/univer',
    files: ['apps/sheets/src/renderer/excel-jump-nav.ts'],
    note: 'Copyright 2023-present DreamNum Co., Ltd. findNextGapRange, ported and changed by GenOffice.',
    text: 'node_modules/@univerjs/sheets-ui/LICENSE',
  },
  {
    name: 'pdftext',
    license: 'Apache-2.0',
    url: 'https://github.com/datalab-to/pdftext',
    files: ['packages/pdf2docx/src/analyze/lines.ts'],
    note: 'Copyright 2024 Vikas Paruchuri. The rules that join characters into lines, ported to TypeScript and changed by GenOffice.',
    text: 'LICENSE',
  },
  {
    name: 'Fluent UI System Icons',
    license: 'MIT',
    url: 'https://github.com/microsoft/fluentui-system-icons',
    files: [
      'apps/docs/src/renderer/icon-library/icons.json',
      'node_modules/@fluentui/react-icons/**',
    ],
    text: 'web/licenses/fluentui-system-icons.txt',
  },
  {
    name: 'Lucide',
    license: 'ISC AND MIT',
    url: 'https://github.com/lucide-icons/lucide',
    files: ['packages/ui/src/AiWorkSession.tsx'],
    note: 'The working, done and failed marks.',
    text: 'LICENSE-LUCIDE.txt',
  },
  {
    name: 'Lobe Icons',
    license: 'MIT',
    url: 'https://github.com/lobehub/lobe-icons',
    files: ['packages/ui/src/provider-logos.tsx'],
    note: 'The marks are trademarks of their owners and only identify them.',
    text: 'LICENSE-LOBE-ICONS.txt',
  },
  {
    name: 'Hyphenation patterns of hyph-utf8',
    license: 'a license for each language',
    url: 'https://github.com/hyphenation/tex-hyphen',
    files: ['node_modules/hyphen/**'],
    text: 'tools/notices/hyphen-patterns.txt',
  },
  {
    name: 'Rust standard library',
    license: 'MIT OR Apache-2.0, with exceptions',
    url: 'https://github.com/rust-lang/rust',
    files: [ENGINE],
    note: `Its notices are in ${RUST_LIBRARY}, next to this file.`,
  },
  {
    name: 'wasi-libc',
    license: 'MIT AND BSD-2-Clause AND CC0-1.0',
    url: 'https://github.com/WebAssembly/wasi-libc',
    files: [ENGINE],
    text: 'web/licenses/wasi-libc.txt',
  },
  {
    name: 'KaTeX fonts',
    ...OFL,
    url: 'https://github.com/KaTeX/katex-fonts',
    files: ['node_modules/katex/dist/fonts/*'],
    note: 'Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>). Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>), with Reserved Font Names KaTeX_AMS, KaTeX_Caligraphic, KaTeX_Fraktur, KaTeX_Main, KaTeX_Math, KaTeX_SansSerif, KaTeX_Script, KaTeX_Size1, KaTeX_Size2, KaTeX_Size3, KaTeX_Size4, and KaTeX_Typewriter.',
  },
  {
    name: 'Carlito, also as Carlito GO and Aptos GO',
    ...OFL,
    url: 'https://github.com/googlefonts/carlito',
    files: [
      'packages/ui/src/fonts/Carlito-*',
      `${FONTS}/AptosGO-*`,
      `${FONTS}/AptosDisplayGO-*`,
      `${FONTS}/AptosNarrowGO-*`,
    ],
    note: 'Copyright (c) 2010-2013 by tyPoland Lukasz Dziedzic with Reserved Font Name "Carlito". Changed and renamed by GenOffice.',
  },
  {
    name: 'Liberation Sans, Serif and Mono, also as Cambria Cyrillic GO, Century Gothic GO, David GO and Kristen ITC GO',
    ...OFL,
    url: 'https://github.com/liberationfonts/liberation-fonts',
    files: [
      `${FONTS}/LiberationSans-*`,
      `${FONTS}/LiberationSerif-*`,
      `${FONTS}/LiberationMono-*`,
      `${FONTS}/CambriaCyrillicGO-*`,
      `${FONTS}/CenturyGothicGO-*`,
      `${FONTS}/DavidGO-*`,
      `${FONTS}/KristenITCGO-*`,
    ],
    note: 'Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine. Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation. The GO fonts are changed by GenOffice.',
  },
  {
    name: 'Caladea, also as Bookman Old Style GO',
    license: 'Apache-2.0',
    url: 'https://github.com/huertatipografica/Caladea',
    files: [`${FONTS}/Caladea-*`, `${FONTS}/BookmanOldStyleGO-*`],
    note: 'Copyright (c) 2012 Huerta Tipografica. The GO font is changed by GenOffice.',
    text: 'LICENSE',
  },
  {
    name: 'Noto Sans CJK, also as GenOffice Sans KR, Che Latin KR and UI Kana JP',
    ...OFL,
    url: NOTO_CJK,
    files: [
      `${FONTS}/NotoSansCJKsc-*`,
      `${FONTS}/GenOfficeSansKR-*`,
      `${FONTS}/GenOfficeCheLatinKR*`,
      `${FONTS}/GenOfficeUIKanaJP-*`,
    ],
    note: `${ADOBE_SANS}. Reduced to fewer characters. The GenOffice fonts are also changed and renamed.`,
  },
  {
    name: 'Noto Serif CJK, also as GenOffice Serif KR and PMincho Kana JP',
    ...OFL,
    url: NOTO_CJK,
    files: [
      `${FONTS}/NotoSerifCJKsc-*`,
      `${FONTS}/GenOfficeSerifKR-*`,
      `${FONTS}/GenOfficePMinchoKanaJP-*`,
    ],
    note: `${ADOBE_SERIF}. Reduced to fewer characters. The GenOffice fonts are also changed and renamed.`,
  },
  {
    name: 'Noto Naskh Arabic and Noto Sans Arabic',
    ...OFL,
    url: 'https://github.com/notofonts/arabic',
    files: [`${FONTS}/NotoNaskhArabic-*`, `${FONTS}/NotoSansArabic-*`],
    note: 'Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic). Reduced to fewer characters.',
  },
  {
    name: 'Noto Sans Thai, as GenOffice Cordia and GenOffice Sarabun',
    ...OFL,
    url: 'https://github.com/notofonts/thai',
    files: [`${FONTS}/GenOfficeCordia-*`, `${FONTS}/GenOfficeSarabun-*`],
    note: 'Copyright 2022 The Noto Project Authors (https://github.com/notofonts/thai). Changed and renamed by GenOffice.',
  },
  {
    name: 'Noto Sans Tamil, as GenOffice Tamil',
    ...OFL,
    url: 'https://github.com/notofonts/tamil',
    files: [`${FONTS}/GenOfficeTamil-*`],
    note: 'Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tamil). Changed and renamed by GenOffice.',
  },
  {
    name: 'Noto Sans Bengali, as GenOffice Bengali',
    ...OFL,
    url: 'https://github.com/notofonts/bengali',
    files: [`${FONTS}/GenOfficeBengali-*`],
    note: 'Copyright 2025 The Noto Project Authors (https://github.com/notofonts/bengali). Changed and renamed by GenOffice.',
  },
  {
    name: 'NanumGothic, as GenOffice Gothic KR',
    ...OFL,
    url: 'https://github.com/google/fonts/tree/main/ofl/nanumgothic',
    files: [`${FONTS}/GenOfficeGothicKR-*`],
    note: 'Copyright (c) 2010, NHN Corporation (http://www.nhncorp.com), with Reserved Font Name Nanum, Naver Nanum, NanumGothic, Naver NanumGothic, NanumMyeongjo, Naver NanumMyeongjo, NanumBrush, Naver NanumBrush, NanumPen, Naver NanumPen. Reduced to fewer characters and renamed by GenOffice.',
  },
  {
    name: 'Poppins, as GenOffice Poppins',
    ...OFL,
    url: 'https://github.com/itfoundry/Poppins',
    files: [`${FONTS}/GenOfficePoppins-*`],
    note: 'Copyright 2020 The Poppins Project Authors (https://github.com/itfoundry/Poppins). Reduced to fewer characters and renamed by GenOffice.',
  },
  {
    name: 'DM Sans, as GenOffice DM Sans',
    ...OFL,
    url: 'https://github.com/googlefonts/dm-fonts',
    files: [`${FONTS}/GenOfficeDMSans-*`],
    note: "Copyright 2014-2017 Indian Type Foundry with Reserved Font Name 'Poppins'. Copyright 2019 Google LLC. Reduced to fewer characters and renamed by GenOffice.",
  },
  {
    name: 'Barlow, as GenOffice Barlow',
    ...OFL,
    url: 'https://github.com/jpt/barlow',
    files: [`${FONTS}/GenOfficeBarlow-*`],
    note: 'Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow). Reduced to fewer characters and renamed by GenOffice.',
  },
  {
    name: 'Monaspace Neon',
    ...OFL,
    url: 'https://github.com/githubnext/monaspace',
    files: [`${FONTS}/MonaspaceNeon-*`],
    note: 'Copyright (c) 2023, GitHub, with Reserved Font Name "Monaspace", including subfamilies: "Argon", "Neon", "Xenon", "Radon", and "Krypton".',
  },
  {
    name: 'IBM Plex Mono',
    ...OFL,
    url: 'https://github.com/IBM/plex',
    files: [`${FONTS}/IBMPlexMono-*`],
    note: 'Copyright 2017 IBM Corp. with Reserved Font Name "Plex".',
  },
]

/** Files that look copied and are not: [pattern, why], or [pattern, why, the words that look so]. */
const OWN = [
  [`${FONTS}/GenOfficePUABlank.woff2`, 'drawn by tools/build-pua-blank-font.py'],
  [`${FONTS}/GenOfficeBalancedSpace.woff2`, 'drawn by tools/build-balanced-space-font.py'],
  [`${FONTS}/stand-in-boxes.json`, 'measured by tools/build-stand-in-boxes.py'],
  [`${FONTS}/fonts.css`, 'declares the fonts'],
  [`${FONTS}/fonts.generated.css`, 'declares the fonts'],
  ['packages/font-metrics/measurements/**', "GenOffice's measurements of fonts"],
  ['packages/font-metrics/word-faces.json', 'measured by tools/build-word-faces.py'],
  ['packages/ui/src/assets/*', "GenOffice's file icons"],
  ['apps/docs/src/renderer/assets/*', "GenOffice's icons"],
  ['apps/sheets/src/renderer/assets/*', "GenOffice's icons"],
  ['apps/slides/src/renderer/assets/app-icon.png', "GenOffice's icon"],
  ['apps/slides/src/renderer/assets/attach-icon.png', "GenOffice's icon"],
  ['apps/slides/src/renderer/assets/textures/*', "GenOffice's fill textures"],
  ['packages/electron-utils/src/font-catalog.ts', 'lists fonts to download and holds none'],
  ['packages/electron-utils/src/github-menu.ts', 'an address', 'genspark-ai/genoffice'],
  ['apps/docs/src/renderer/App.tsx', 'an address', 'genspark-ai/genoffice'],
  ['apps/docs/src/renderer/editor/*', 'an address', 'genspark-ai/genoffice'],
  ['apps/docs/src/renderer/story-font.ts', 'names bundled fonts', 'IBM Plex Mono, SIL OFL'],
  ['apps/docs/src/renderer/icon-library/index.ts', 'reads icons.json', 'Fluent UI System Icons'],
  ['apps/docs/src/renderer/zotero/quick-cite.ts', 'an identifier', 'csl-citation.json'],
  ['apps/sheets/src/renderer/create-univer.ts', 'names an npm package', 'Apache-2.0 presets'],
  ['apps/sheets/src/renderer/icon-catalog.ts', 'names an npm package', "Fluent UI's icon set"],
  ['apps/slides/src/shared/ipc.ts', 'a type', 'Curated downloadable (OFL) font catalog'],
  [
    'apps/slides/src/renderer/text-warp.ts',
    'angles that the file format defines',
    'presetTextWarpDefinitions',
  ],
  ['packages/docx-engine/src/metafile.ts', 'calls emf-converter', 'via the vendored'],
  ['packages/pptx-engine/src/embedded-fonts.ts', 'calls the decoder', 'vendored MTX decoder'],
  ['packages/hwp2docx/src/hwp.ts', 'names an npm package', 'rhwp (MIT'],
  ['packages/ui/src/image-dialogs.tsx', "from GenOffice's own editors", 'apps/pdf ImageDialogs'],
]

const SOURCE = /\.(?:[cm]?[jt]sx?|css|html|md|rs)$/
const COPIED_FOLDER = /(?:^|\/)(?:vendor|vendored|third[-_]?party)\//
const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:[.-].*)?$/i
const MARK = new RegExp(
  [
    /[Cc]opyright (?:\([Cc]\)|©|\d{4})|\([Cc]\) ?\d{4}|© ?\d{4}|SPDX-|[Ll]icen[sc]ed under/,
    /\b(?:MIT|MPL|[AL]?GPL|BSD|OFL|ISC|Apache|CC0|CC-BY|WTFPL|Unlicense)\b/,
    /\b(?:[Pp]ort(?:ed)?|[Aa]dapted|[Tt]ranscribed) (?:of|from) (?!apps\/)|\b[Vv]endored\b/,
    /(?:github|gitlab|codepen|sourceforge|stackoverflow|npmjs)\.(?:com|io|net)\/\w/,
  ]
    .map(({ source }) => source)
    .join('|'),
)

/** Says why a file looks like other people's work, or returns undefined. */
function suspicion(file, { read, list, named }) {
  const own = OWN.filter(([pattern]) => matches(file, pattern))
  if (own.some(([, , words]) => !words)) return
  if (COPIED_FOLDER.test(file)) return 'is in a folder for copied code'
  if (named.has(file)) return 'is named in NOTICE'
  if (list(file.slice(0, file.lastIndexOf('/'))).some((name) => LICENSE_FILE.test(name)))
    return 'has a license file next to it'
  if (!SOURCE.test(file)) return 'is data'
  const lines = read(file).split('\n')
  const marked = lines.findIndex(
    (line) => MARK.test(line) && !own.some(([, , words]) => line.includes(words)),
  )
  if (marked >= 0) return `line ${marked + 1}: ${lines[marked].trim().slice(0, 100)}`
}

/**
 * The entries for what a build is made of, each with the patterns that apply to it. Throws when a
 * file needs an entry and has none.
 *
 * @param files paths from the root of the repository
 * @param read the text of such a file
 * @param list the names in such a folder
 */
export function copiedIn(files, { read, list }, entries = COPIED) {
  const named = new Set(read('NOTICE').match(/\b(?:apps|packages)\/[\w./-]+\.\w+/g))
  const missing = files
    .filter((file) => !/(?:^|\/)node_modules\//.test(file))
    .filter((file) => !entries.some((entry) => inAny(file, entry.files)))
    .map((file) => [file, suspicion(file, { read, list, named })])
    .filter(([, why]) => why)
  if (missing.length)
    throw new Error(
      [
        "The build contains what looks like other people's work without an entry in web/scripts/copied.mjs:",
        ...missing.map(([file, why]) => `  ${file}: ${why}`),
        'Add its license and source to COPIED. If it is not copied, say why in OWN.',
      ].join('\n'),
    )
  return entries
    .map((entry) => ({
      ...entry,
      files: entry.files.filter((pattern) => files.some((file) => matches(file, pattern))),
    }))
    .filter((entry) => entry.files.length)
}
