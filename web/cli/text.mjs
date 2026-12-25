import ts from 'typescript'

const NAMES = [
  [/\bGENOFFICE_/g, 'CLARA_OFFICE_'],
  [/\bthe GenOffice app\b/g, 'the clara-office editor'],
  [/\bin GenOffice\b/g, 'in the clara-office editor'],
  [/\bGenOffice\b/g, 'clara-office'],
  [/(?<!@)\bgenoffice\b(?!#)/g, 'clara-office'],
]
const rename = (text) => NAMES.reduce((out, [from, to]) => out.replace(from, to), text)

const EDITOR_OPEN = ['while GenOffice has the file open', 'while another editor has the file open']
const NO_DOWNLOAD = 'a web address is not downloaded, give the path of a file'

const EDITS = {
  'packages/cli/src/cli.ts': [
    ['GenOffice command line', 'reads, changes and checks Word, Excel and PowerPoint files'],
    [', 4 app not available', ', 4 workbook engine missing'],
  ],
  'packages/cli/src/gui.ts': [
    ['GenOffice has this file open', 'another editor has this file open'],
    ['close the tab in GenOffice first', 'close it there first'],
  ],
  'packages/cli/src/commands/docs.ts': [EDITOR_OPEN],
  'packages/cli/src/commands/merge.ts': [EDITOR_OPEN],
  'packages/cli/src/commands/slides.ts': [EDITOR_OPEN],
  'packages/cli/src/commands/sheet.ts': [
    EDITOR_OPEN,
    ['(the in-app propose_operations vocabulary; `genoffice', '(see `genoffice'],
  ],
  'packages/cli/src/dom.ts': [
    ['run from a checkout with node_modules installed', 'install clara-office again'],
  ],
  'packages/cli/src/commands/create.ts': [
    [
      '--render and --audit preview a built deck; they go with --type pptx',
      '--audit checks a built deck; it goes with --type pptx',
    ],
    ['genoffice slides render <file> --out <dir> for PNGs; ', ''],
  ],
  'packages/cli/src/formats/font-menu.ts': [
    [
      '; name families from `genoffice capabilities` (detail.fonts)',
      '; name a family this machine has',
    ],
  ],
  'packages/cli/src/formats/xlsx-catalog.ts': [
    ['a local file (absolute or relative) or an https URL', 'a local file (absolute or relative)'],
    ['needs the app', 'needs the GenOffice app'],
    ['accepted by the app, refused headless', 'refused here'],
  ],
  'packages/cli/src/formats/xlsx.ts': [
    ['set XLSX_SIDECAR_PATH or run a packaged GenOffice', 'install clara-office again'],
    [
      'install GenOffice, or set XLSX_SIDECAR_PATH to the xlsx-sidecar executable',
      'install clara-office again',
    ],
  ],
  'packages/cli/src/formats/xlsx-gateway-ops.ts': [
    [/could not download (?=\$)/, `${NO_DOWNLOAD}: `],
  ],
  'packages/cli/src/formats/docx.ts': [
    [/, a data: URL or an http\(s\) URL/g, ' or a data: URL'],
    ['(image = local path / data: / http(s) URL;', '(image = local path or data: URL;'],
    [/local path, data: URL or http\(s\) URL of/g, 'local path or data: URL of'],
    [/image not found or not downloadable/g, `image not found (${NO_DOWNLOAD})`],
  ],
  'packages/pipelines/src/slides/page-spec.ts': [
    ['image url must be http(s), dropped', 'image url must be a file or a data: URL, dropped'],
  ],
  'packages/pptx-ops/src/prompts/ops/deck.md': [
    ['follow up with `execute_slide_script`', 'follow up with `setTransform`'],
  ],
  'packages/pptx-ops/src/prompts/ops/element.md': [
    [
      '(`read_slide` reports the exact factor for the\ncurrent deck)',
      '(`genoffice slides read` reports the size of the\ncurrent deck)',
    ],
    ['`read_slide` or an `execute_slide_script` `els` entry', '`genoffice slides read`'],
    ['the px-to-EMU factor from `read_slide`', '9525 EMU per px at 96 dpi'],
    [/^- For several elements with relative math .*`execute_slide_script`.*\n/m, ''],
  ],
  'packages/pptx-ops/src/prompts/ops/text.md': [['`read_slide`', '`genoffice slides read`']],
  'packages/pptx-ops/src/prompts/ops/insert.md': [
    [
      'use `generate_deck`; `addElement`',
      'use `genoffice create --type pptx --spec`; `addElement`',
    ],
    ['the px-to-EMU factor from `read_slide`', '9525 EMU per px at 96 dpi'],
    [' — use insert_web_image instead`', ' — bytes also takes the path of a file`'],
    [/ The model inserts images through\n`insert_web_image` .*?\./, ''],
    [' — use replace_image instead`', ' — bytes also takes the path of a file`'],
    [' The model uses `replace_image` with a URL.', ''],
    [
      'checked by apply_ops before the batch runs (not part of the op itself)',
      'not part of the op',
    ],
    ['needs a web_search in this conversation', 'is for figures you looked up'],
    ['use the `edit_chart` tool, which', 'use `setChart`, which'],
  ],
  'packages/pptx-ops/src/prompts/ops/slide.md': [
    ['(use generate_deck/regenerate_slide)', '(use slides replace)'],
    [
      'image kind needs a bytes source (use set_slide_background)',
      'image kind takes source:{bytes:"<path of a file>"}',
    ],
    [
      'Bytes or media-part payload; not usable from `apply_ops`',
      '`{ "bytes": "<path of a file or data URL>" }`',
    ],
  ],
  'packages/pptx-ops/src/prompts/ops/table.md': [
    [/live in the\n`edit_chart` tool\./, 'are\nunder `setChart`.'],
    [' — use the edit_chart tool instead (a chart', ' (a chart'],
    [/ The `edit_chart` tool exposes\nthis with a validated schema\./, ''],
  ],
  'packages/pipelines/src/slides/guides/parts/outline-guide.md': [
    ['a ready image URL from the reference material, or English', 'English'],
  ],
  'packages/pipelines/src/slides/guides/spec.md': [
    [
      'an English scene query per photo slot or a ready `http(s)` URL',
      'an English scene query per photo slot',
    ],
    [
      ', a `data:` URL, or an `http(s)` URL that genoffice downloads.',
      ' or a `data:` URL; a web address is not downloaded.',
    ],
    ['`genoffice slides render` writes one PNG per slide for visual review; ', ''],
  ],
  'packages/pipelines/src/slides/guides/design.md': [
    [
      /^The same workflow the GenOffice app runs.*?given\. /m,
      'A workflow for an agent that does the thinking itself and lets the engine do the building. Every stage is a separate file, and the command checks each file before the next stage may start. ',
    ],
    [/\| `deck\/shots\/\*\.png` +\| `genoffice slides render`, /, '| `deck/deck.pptx` | '],
    [
      /^## 0\. [\s\S]*?(?=^## 1\.)/m,
      `## 0. Material and fonts

This command searches nothing on the web and makes no pictures. Work from the material and the picture files you have, and compose with typography, color and shapes where there is no photo. A page is measured in the fonts of this machine; a name the machine does not have under that spelling (a weight in the name, another name for a family, a family nobody installed) is settled onto one it has before anything is measured, and \`slides check\` and \`create\` say which in \`detail.fonts.replaced\`: write the \`used\` family into \`style.json\` when it is not the one you meant. A machine without any common font family reports none, and widths are estimates there.

`,
    ],
    [
      /^Only when `genoffice capabilities` reports.*$/m,
      'An outline has no `image_prompts` here: no picture is generated.',
    ],
    [
      / With web search configured, look up .*?Without material and without search, tell/,
      ' Without material, tell',
    ],
    [
      /^- Photos: with image search configured.*$/m,
      "- Photos: use files you were given or fetched yourself, one per planned picture and no picture twice. Put the file's path into the page's image element. Give the image box roughly the picture's aspect ratio; a portrait shot squeezed into a flat strip is center-cropped to a sliver and reported by `slides check`. Without pictures, plan pages that need no photo.",
    ],
    [
      'resolve its `image_queries` to files or URLs',
      'choose the file for each of its `image_queries`',
    ],
    ['(local files, search results, generated images)', '(local files)'],
    [
      /^2\. `genoffice slides render .*?as a person pointing at it would; /m,
      '2. Look at the deck in an editor when you can. For each page, say first what is broken and where, as a person pointing at it would; ',
    ],
  ],
}
/** The directory name of the desktop application's registry stays: it says which files are open there. */
const KEEPS_NAMES = 'packages/cli/src/gui.ts'

const edit = (path, text) => {
  let out = text
  for (const [from, to] of EDITS[path] ?? []) {
    const next = out.replace(from, () => to)
    if (next === out) throw new Error(`${path} no longer says: ${from}`)
    out = next
  }
  return out
}

function literals(path, source) {
  const found = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    )
      found.push([node.getStart(file), node.end])
    if (ts.isIdentifier(node) && node.text.startsWith('GENOFFICE_'))
      found.push([node.getStart(file), node.end])
    ts.forEachChild(node, visit)
  }
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false)
  visit(file)
  return found
}

const RENAME_ONLY = [
  'apps/docs/src/renderer/ai/ops.ts',
  'packages/docx-engine/src/compare.ts',
  'packages/docx-engine/src/doc-properties.ts',
  'packages/xlsx-gateway/src/gateway/xlsx-redaction.ts',
]

export const isText = (path) =>
  path in EDITS || RENAME_ONLY.includes(path) || path.startsWith('packages/cli/src/')

export function ourText(path, source) {
  if (path.endsWith('.md')) return rename(edit(path, source))
  const edited = edit(path, source)
  if (path === KEEPS_NAMES) return edited
  let out = ''
  let from = 0
  for (const [start, end] of literals(path, edited)) {
    out += edited.slice(from, start) + rename(edited.slice(start, end))
    from = end
  }
  return out + edited.slice(from)
}
