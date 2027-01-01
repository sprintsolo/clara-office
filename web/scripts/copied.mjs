import { inAny, matches } from './upstream.mjs'

export const ENGINE = 'web/engine/dist/xlsx-engine.wasm'
export const IMAGE_CODEC = 'web/engine/dist/image-codec.wasm'
export const RUST_LIBRARY = 'RUST-STANDARD-LIBRARY.html'

const FONTS = 'apps/docs/src/renderer/fonts'
const OFL = { license: 'OFL-1.1', text: `${FONTS}/LICENSE-OFL.txt` }
const APACHE = 'web/licenses/Apache-2.0.txt'
const PDFJS = 'node_modules/pdfjs-dist'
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
    files: [
      'apps/sheets/src/renderer/create-univer.ts',
      'apps/sheets/src/renderer/decimal-step.ts',
      'apps/sheets/src/renderer/excel-jump-nav.ts',
      'apps/sheets/src/renderer/excel-shortcuts.ts',
      'apps/sheets/src/renderer/large-filter.ts',
      'apps/sheets/src/renderer/lazy-find.ts',
      'apps/sheets/src/renderer/picture-paste.ts',
      'apps/sheets/src/renderer/rich-text-bidi-fix.ts',
      'apps/sheets/src/renderer/rtl-grid-mirror.ts',
      'packages/xlsx-gateway/src/domain/text-compare.ts',
    ],
    note: 'Copyright 2023-present DreamNum Co., Ltd. GenOffice took functions over into these files and changed them.',
    text: APACHE,
  },
  {
    name: 'pdftext',
    license: 'Apache-2.0',
    url: 'https://github.com/datalab-to/pdftext',
    files: ['packages/pdf2docx/src/analyze/lines.ts'],
    note: 'Copyright 2024 Vikas Paruchuri. The rules that join characters into lines, ported to TypeScript and changed by GenOffice.',
    text: APACHE,
  },
  {
    name: 'LibreOffice',
    license: 'MPL-2.0',
    url: 'https://git.libreoffice.org/core/+/refs/heads/master/oox/source/drawingml/table/predefined-table-styles.cxx',
    files: ['packages/pptx-engine/src/table-style.ts'],
    note: 'The color rules of the built-in table styles, converted to TypeScript by GenOffice.',
    text: 'web/licenses/MPL-2.0.txt',
  },
  {
    name: 'The root certificates of Mozilla',
    license: 'MPL-2.0',
    url: 'https://github.com/mozilla-firefox/firefox/blob/release/security/nss/lib/ckfw/builtins/certdata.txt',
    files: ['web/pdf/trusted-roots.ts'],
    note: 'The names and fingerprints of the certificates that are trusted for e-mail, taken out by web/scripts/trusted-roots.mjs.',
    text: 'web/licenses/MPL-2.0.txt',
  },
  {
    name: 'HarfBuzz, inside harfbuzzjs',
    license: 'MIT-Modern-Variant AND Unicode-3.0',
    url: 'https://github.com/harfbuzz/harfbuzz',
    files: ['node_modules/harfbuzzjs/dist/*'],
    text: 'web/licenses/harfbuzz.txt',
  },
  {
    name: 'Hunspell, inside hunspell-wasm',
    license: 'MPL-1.1 OR GPL-2.0-or-later OR LGPL-2.1-or-later',
    url: 'https://github.com/hunspell/hunspell',
    files: ['web/node_modules/hunspell-wasm/wasm/hunspell.wasm'],
    note: 'Compiled to WebAssembly by hunspell-wasm (https://github.com/rotemdan/hunspell-wasm). Used under the MPL-1.1.',
    text: 'web/licenses/MPL-1.1.txt',
  },
  {
    name: 'The libraries inside ONNX Runtime 1.31.1',
    license: 'a license for each library',
    url: 'https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt',
    files: ['web/node_modules/onnxruntime-web/dist/*'],
    note: 'The list is that of the publisher for all builds, without its e-mail addresses. The runtime is compressed and otherwise unchanged.',
    text: 'web/licenses/onnxruntime-parts.txt',
  },
  {
    name: 'PP-OCRv6_tiny_det and korean_PP-OCRv5_mobile_rec, the models that recognize text',
    license: 'Apache-2.0',
    url: 'https://huggingface.co/PaddlePaddle',
    files: ['web/ocr/models/*'],
    note: `By the PaddlePaddle authors. The revisions are 2ba1506c0380b8f0b03dd142459aac66d4421f6c and 5c6f574b8e2230adf4287b33e736d71b9fabd28e, and the SHA-256 of each inference.onnx is 193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8 and 92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08. The weights were rounded to half precision and the files compressed by clara-office with web/scripts/recognition-models.py, which checks both.`,
    text: APACHE,
  },
  {
    name: 'Korean spelling dictionary, hunspell-dict-ko 0.7.94',
    license: 'GPL-3.0-or-later',
    url: 'https://github.com/spellcheck-ko/hunspell-dict-ko/tree/0.7.94',
    files: ['web/node_modules/dictionary-ko/index.*'],
    note: 'The files spelling/ko.aff.gz and spelling/ko.dic.gz, compressed and otherwise unchanged. They are works of their own next to the program, which reads them. The address has the source they are generated from.',
    text: 'web/licenses/GPL-3.0.txt',
  },
  {
    name: 'The libraries inside PDFium',
    license: 'a license for each library',
    url: 'https://pdfium.googlesource.com/pdfium/',
    files: ['node_modules/@embedpdf/pdfium/dist/*'],
    text: 'web/licenses/pdfium-parts.txt',
  },
  {
    name: "PDFium's JBIG2 decoder, inside pdf.js",
    license: 'BSD-3-Clause AND Apache-2.0',
    url: 'https://github.com/mozilla/pdf.js.jbig2',
    files: [`${PDFJS}/wasm/jbig2.wasm`],
    text: [`${PDFJS}/wasm/LICENSE_JBIG2`, `${PDFJS}/wasm/LICENSE_PDFJS_JBIG2`],
  },
  {
    name: 'OpenJPEG, inside pdf.js',
    license: 'BSD-2-Clause',
    url: 'https://github.com/mozilla/pdf.js.openjpeg',
    files: [`${PDFJS}/wasm/openjpeg.wasm`],
    text: [`${PDFJS}/wasm/LICENSE_OPENJPEG`, `${PDFJS}/wasm/LICENSE_PDFJS_OPENJPEG`],
  },
  {
    name: 'qcms, inside pdf.js',
    license: 'MIT AND BSD-2-Clause',
    url: 'https://github.com/mozilla/pdf.js.qcms',
    files: [`${PDFJS}/wasm/qcms_bg.wasm`],
    text: [`${PDFJS}/wasm/LICENSE_QCMS`, `${PDFJS}/wasm/LICENSE_PDFJS_QCMS`],
  },
  {
    name: 'Foxit fonts, inside pdf.js',
    license: 'BSD-3-Clause',
    url: 'https://pdfium.googlesource.com/pdfium/',
    files: [`${PDFJS}/standard_fonts/Foxit*`],
    text: `${PDFJS}/standard_fonts/LICENSE_FOXIT`,
  },
  {
    name: 'Liberation Sans, inside pdf.js',
    license: 'OFL-1.1',
    url: 'https://github.com/liberationfonts/liberation-fonts',
    files: [`${PDFJS}/standard_fonts/LiberationSans-*`],
    text: `${PDFJS}/standard_fonts/LICENSE_LIBERATION`,
  },
  {
    name: 'CMap resources of Adobe, inside pdf.js',
    license: 'BSD-3-Clause',
    url: 'https://github.com/adobe-type-tools/cmap-resources',
    files: [`${PDFJS}/cmaps/*`],
    text: `${PDFJS}/cmaps/LICENSE`,
  },
  {
    name: 'Unicode Character Database 17.0.0',
    license: 'Unicode-3.0',
    url: 'https://www.unicode.org/Public/17.0.0/ucd/EquivalentUnifiedIdeograph.txt',
    files: ['apps/pdf/src/shared/radicals.ts'],
    note: 'The characters that stand for the same ideograph as a radical, converted to TypeScript by GenOffice.',
    text: 'LICENSE-UNICODE.txt',
  },
  {
    name: 'PdfCraft',
    license: 'MIT OR Apache-2.0',
    url: 'https://github.com/storytold/pdfcraft',
    files: ['apps/pdf/src/renderer/redact-patterns.ts'],
    note: 'Copyright (c) 2026 ArtCraft Team and the PdfCraft contributors. The patterns of Search & Redact, ported to TypeScript by GenOffice. Used under the Apache-2.0.',
    text: APACHE,
  },
  {
    name: 'Fluent UI System Icons',
    license: 'MIT',
    url: 'https://github.com/microsoft/fluentui-system-icons',
    files: [
      'apps/docs/src/renderer/icon-library/icons.json',
      'apps/docs/src/renderer/components/fluent-ribbon-icons.ts',
      'apps/sheets/src/renderer/fluent-ribbon-icons.ts',
      'apps/slides/src/renderer/components/fluent-ribbon-icons.ts',
      'apps/pdf/src/renderer/ribbon/fluent-pdf-icons.ts',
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
    files: [ENGINE, IMAGE_CODEC],
    note: `Its notices are in ${RUST_LIBRARY}, next to this file.`,
  },
  {
    name: 'wasi-libc',
    license: 'MIT AND BSD-2-Clause AND CC0-1.0',
    url: 'https://github.com/WebAssembly/wasi-libc',
    files: [ENGINE, IMAGE_CODEC],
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
    text: APACHE,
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
      'web/apps/fonts/NotoSansCJKsc-*',
    ],
    note: `${ADOBE_SANS}. Reduced to fewer characters. The GenOffice fonts are also changed and renamed.`,
  },
  {
    name: 'Noto Sans KR, Gothic A1 and Noto Sans Symbols 2, as Clara Sans KR',
    ...OFL,
    url: 'https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl',
    files: ['web/pdf/ClaraSansKR-*'],
    note: `${ADOBE_SANS}. Copyright (c) HanYang I&C Co.,Ltd. Copyright 2022 The Noto Project Authors (https://github.com/notofonts/symbols). Reduced to fewer characters, joined and renamed by clara-office with web/scripts/korean-pdf-font.py.`,
  },
  {
    name: 'Noto Serif CJK, also as GenOffice Serif KR and PMincho Kana JP',
    ...OFL,
    url: NOTO_CJK,
    files: [
      `${FONTS}/NotoSerifCJKsc-*`,
      `${FONTS}/GenOfficeSerifKR-*`,
      `${FONTS}/GenOfficePMinchoKanaJP-*`,
      'web/apps/fonts/NotoSerifCJKsc-*',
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

const NOT_COPIED = [
  { file: `${FONTS}/GenOfficePUABlank.woff2`, why: 'drawn by tools/build-pua-blank-font.py' },
  {
    file: `${FONTS}/GenOfficeBalancedSpace.woff2`,
    why: 'drawn by tools/build-balanced-space-font.py',
  },
  { file: `${FONTS}/stand-in-boxes.json`, why: 'measured by tools/build-stand-in-boxes.py' },
  { file: `${FONTS}/fonts.css`, why: 'declares the fonts' },
  { file: `${FONTS}/fonts.generated.css`, why: 'declares the fonts' },
  { file: 'web/apps/missing-marker.otf', why: 'drawn by web/scripts/missing-marker.py' },
  { file: 'web/apps/brand/*', why: "Clara Office's own marks" },
  { file: 'web/runtime/about.ts', why: "Clara Office's own About window" },
  { file: 'packages/font-metrics/measurements/**', why: "GenOffice's measurements of fonts" },
  { file: 'packages/font-metrics/word-faces.json', why: 'measured by tools/build-word-faces.py' },
  { file: 'packages/ui/src/assets/*', why: "GenOffice's file icons" },
  { file: 'apps/docs/src/renderer/assets/*', why: "GenOffice's icons" },
  { file: 'apps/sheets/src/renderer/assets/*', why: "GenOffice's icons" },
  { file: 'apps/slides/src/renderer/assets/app-icon.png', why: "GenOffice's icon" },
  { file: 'apps/slides/src/renderer/assets/attach-icon.png', why: "GenOffice's icon" },
  { file: 'apps/slides/src/renderer/assets/textures/*', why: "GenOffice's fill textures" },
  {
    file: 'packages/electron-utils/src/font-catalog.ts',
    why: 'lists fonts to download and holds none',
  },
  {
    file: 'packages/electron-utils/src/github-menu.ts',
    why: 'an address',
    onlyLinesWith: 'genspark-ai/genoffice',
  },
  {
    file: 'apps/docs/src/renderer/App.tsx',
    why: 'an address',
    onlyLinesWith: 'genspark-ai/genoffice',
  },
  {
    file: 'apps/docs/src/renderer/editor/*',
    why: 'an address',
    onlyLinesWith: 'genspark-ai/genoffice',
  },
  {
    file: 'apps/docs/src/renderer/story-font.ts',
    why: 'names bundled fonts',
    onlyLinesWith: 'IBM Plex Mono, SIL OFL',
  },
  {
    file: 'apps/docs/src/renderer/icon-library/index.ts',
    why: 'reads icons.json',
    onlyLinesWith: 'Fluent UI System Icons',
  },
  {
    file: 'apps/docs/src/renderer/zotero/quick-cite.ts',
    why: 'an identifier',
    onlyLinesWith: 'csl-citation.json',
  },
  {
    file: 'apps/sheets/src/renderer/icon-catalog.ts',
    why: 'names an npm package',
    onlyLinesWith: "Fluent UI's icon set",
  },
  {
    file: 'apps/slides/src/shared/ipc.ts',
    why: 'a type',
    onlyLinesWith: 'Curated downloadable (OFL) font catalog',
  },
  {
    file: 'apps/slides/src/renderer/text-warp.ts',
    why: 'angles that the file format defines',
    onlyLinesWith: 'presetTextWarpDefinitions',
  },
  {
    file: 'packages/docx-engine/src/metafile.ts',
    why: 'calls emf-converter',
    onlyLinesWith: 'via the vendored',
  },
  {
    file: 'packages/pptx-engine/src/embedded-fonts.ts',
    why: 'calls the decoder',
    onlyLinesWith: 'vendored MTX decoder',
  },
  {
    file: 'packages/ui/src/image-dialogs.tsx',
    why: "from GenOffice's own editors",
    onlyLinesWith: 'apps/pdf ImageDialogs',
  },
  {
    file: 'apps/pdf/src/renderer/ImageDialogs.tsx',
    why: "from GenOffice's own editors",
    onlyLinesWith: "docs' PictureDialogs",
  },
  {
    file: 'web/embed/embed.ts',
    why: 'states Clara Office attribution and license in its own header comment',
    onlyLinesWith: 'Clara Office is a browser port of GenOffice',
  },
  {
    file: 'packages/ui/src/fluent-icon.tsx',
    why: 'renders the Fluent UI ribbon glyph tables listed under COPIED',
  },
  {
    file: 'apps/sheets/src/renderer/number-literals.ts',
    why: 'links to a Univer pull request',
    onlyLinesWith: 'dream-num/univer/pull/7794',
  },
  {
    file: 'packages/ai-provider/src/providers.ts',
    why: 'notes the license of a model offered by a provider',
    onlyLinesWith: 'Ling-3.3-flash (2026-12-25, MIT)',
  },
]

const SOURCE = /\.(?:[cm]?[jt]sx?|css|html|md|rs)$/
const COPIED_FOLDER = /(?:^|\/)(?:vendor|vendored|third[-_]?party)\//
export const LICENSE_FILE =
  /^(?:(?:licen[cs]e|copying|notice|unlicense)(?:[.-].*)?|third[-_]?party[-_]?(?:notice|licen[cs]e).*)$/i
const MARK = new RegExp(
  [
    /[Cc]opyright (?:\([Cc]\)|©|\d{4})|\([Cc]\) ?\d{4}|© ?\d{4}|SPDX-|[Ll]icen[sc]ed under/,
    /\b(?:MIT|MPL|[AL]?GPL|BSD|OFL|ISC|Apache|CC0|CC-BY|WTFPL|Unlicense)\b/,
    /\b(?:[Pp]ort(?:ed)?|[Aa]dapted|[Tt]ranscribed) (?:of|from) (?!apps\/)|\b[Vv]endored\b/,
    /\b[Rr]e-?implements?\b|[Mm]irrors? (?:Univer|upstream)|\b[Ss]tock (?:logic|.* verbatim)/,
    /(?:converted against|follow) the LibreOffice/,
    /(?:github|gitlab|codepen|sourceforge|stackoverflow|npmjs)\.(?:com|io|net)\/\w/,
  ]
    .map(({ source }) => source)
    .join('|'),
)

function whyItLooksCopied(file, { read, list, namedInNotice }) {
  const exemptions = NOT_COPIED.filter((exemption) => matches(file, exemption.file))
  if (exemptions.some(({ onlyLinesWith }) => !onlyLinesWith)) return
  if (COPIED_FOLDER.test(file)) return 'is in a folder for copied code'
  if (namedInNotice.has(file)) return 'is named in NOTICE'
  if (list(file.slice(0, file.lastIndexOf('/'))).some((name) => LICENSE_FILE.test(name)))
    return 'has a license file next to it'
  if (!SOURCE.test(file)) return 'is data'
  const lines = read(file).split('\n')
  const marked = lines.findIndex(
    (line) => MARK.test(line) && !exemptions.some((each) => line.includes(each.onlyLinesWith)),
  )
  if (marked >= 0) return `line ${marked + 1}: ${lines[marked].trim().slice(0, 100)}`
}

export function entriesFor(filesInRepo, { read, list }, entries = COPIED) {
  const namedInNotice = new Set(read('NOTICE').match(/\b(?:apps|packages)\/[\w./-]+\.\w+/g))
  const hasPackageLicense = (file) => /(?:^|\/)node_modules\//.test(file) && !file.endsWith('.wasm')
  const missing = filesInRepo
    .filter((file) => !hasPackageLicense(file))
    .filter((file) => !entries.some((entry) => inAny(file, entry.files)))
    .map((file) => [file, whyItLooksCopied(file, { read, list, namedInNotice })])
    .filter(([, why]) => why)
  if (missing.length)
    throw new Error(
      [
        "The build contains what looks like other people's work without an entry in web/scripts/copied.mjs:",
        ...missing.map(([file, why]) => `  ${file}: ${why}`),
        'Add its license and source to COPIED. If it is not copied, say why in NOT_COPIED.',
      ].join('\n'),
    )
  return entries
    .map((entry) => ({
      ...entry,
      files: entry.files.filter((pattern) => filesInRepo.some((file) => matches(file, pattern))),
    }))
    .filter((entry) => entry.files.length)
}
