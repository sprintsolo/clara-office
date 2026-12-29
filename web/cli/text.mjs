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
const OPEN_IN_DESKTOP = 'open in the desktop application that clara-office was ported from'
const NO_DOWNLOAD = 'a web address is not downloaded, give the path of a file'

const EDITS = {
  'apps/docs/src/renderer/ai/ops.ts': [
    [' (only the selected characters when the target is a partial selection)', ''],
    ['(as shown by read_blocks spans)', '(as the spans in the html of docs read show)'],
    ['(whole blocks, even for a partial selection)', '(whole blocks)'],
    ['(blockIndexes / scope:"selection" / nodeType)', '(blockIndexes / nodeType)'],
  ],
  'apps/docs/src/renderer/ai/protocol.ts': [
    [/^ *"- <sel>…<\/sel> appears only in the context .*\n/m, ''],
    ['in read_blocks output is picture', 'in the html of docs read is picture'],
    ['appears only in read_blocks output', 'appears only in the html of docs read'],
    ['with the apply_ops formatting commands', 'with the formatting ops'],
  ],
  'apps/docs/src/renderer/ai/note-ops.ts': [
    ['call get_document_context for fresh indexes', 'docs read lists the current ones'],
  ],
  'apps/docs/src/renderer/ai/tools.ts': [
    [/call get_document_context for fresh indexes/g, 'docs read lists the current ones'],
    [/; use get_document_context if needed/g, '; docs read lists the current ones'],
    [/call read_comments for the current ids/g, 'docs read with comments lists the current ids'],
    [/call read_notes for the current ids/g, 'docs read with notes lists the current ids'],
    [' (the user can undo this)', ''],
    ['tags from read_blocks in', 'tags from docs read with html in'],
  ],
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
  'packages/cli/src/mcp/server.ts': [
    [
      /GenOffice: create, read, convert, edit and render .*?for a few seconds\./,
      'GenOffice: create, read, change and check Word, Excel and PowerPoint files on this machine, convert documents between formats, and read the text of a PDF. No tool shows what a page looks like: slides_audit finds text that does not fit, overlaps and elements off the slide, slides_check finds the same in a page spec, and docs_check and sheet_check find broken references and formulas.',
    ],
    [
      'Only search, image and media send data off the machine, to the provider configured in GenOffice.',
      'Nothing is sent off the machine and a web address is not downloaded: a picture is a file or a data: URL.',
    ],
    ['with ops or a spec, then slides_render.', 'with ops or a spec, then slides_audit.'],
    [
      'guide("slides", "spec") and call capabilities first, then deck_start (deck style + outline), deck_images for the photos it plans, deck_page',
      'guide("slides", "spec") first, then deck_start (deck style + outline), deck_page',
    ],
    [
      'then slides_render to look and slides_audit for geometry, deck_replace',
      'then slides_audit for geometry, deck_replace',
    ],
    [
      'A file open in a GenOffice tab is not written unless force is set. Do not call open unless the user asks to see the file.',
      `A file ${OPEN_IN_DESKTOP} is not written unless force is set; a file that another program has open is.`,
    ],
    [/^ {2}\{\n {4}uri: 'genoffice:\/\/guide\/whiteboard',\n(?: {4}.*\n)+ {2}\},\n/m, ''],
  ],
  'packages/cli/src/mcp/tools.ts': [
    ['A file open in a GenOffice tab is refused', `A file ${OPEN_IN_DESKTOP} is refused`],
    [
      '(docx, xlsx, pptx, pdf, md, html, csv, whiteboard)',
      '(docx, xlsx, pptx, pdf, md, html, csv)',
    ],
    [
      / with the GenOffice engines \(pdf, docx, .*?for 1-6 s\./,
      '; the `to` description lists the routes.',
    ],
    ['images by relative path', 'images by absolute path, or relative to the file given as from'],
    ['the spec directly, then slides_render to look.', 'the spec directly.'],
    [
      'Set render=true to get the slide PNGs back in the same call and audit=true for the geometry findings; otherwise run slides_render and slides_audit after.',
      'Set audit=true to get the geometry findings in the same call; otherwise run slides_audit after.',
    ],
    [
      'slides_audit for overflow and slides_render to look.',
      'slides_audit for overflow and overlaps.',
    ],
    [
      'Uninstalled fonts are estimated; check slides_render.',
      'Text in a font this machine does not have is measured by estimate.',
    ],
    ['locally with pdfium, no app process', 'locally with pdfium'],
    [
      'come back with empty text (convert to docx runs OCR).',
      'come back with empty text: the text in a picture is not read.',
    ],
    [
      'guide("sheets"), guide("slides") or guide("whiteboard") list',
      'guide("sheets") or guide("slides") list',
    ],
    ['slides | docs | sheets | whiteboard', 'slides | docs | sheets'],
  ],
  'packages/cli/src/mcp/deck.ts': [
    [
      ', guide("slides", "spec") and capabilities (fonts for the style).',
      ' and guide("slides", "spec").',
    ],
    [/^ *const caps = await runJson\(\['capabilities'\], ctx\)\n/m, ''],
    [/^ *capabilities: caps\..*\n/m, ''],
    [
      'find the photos the outline plans with deck_images, then ',
      'choose a picture file for each photo the outline plans, then ',
    ],
    [
      'Then look at the result with slides_render and slides_audit; fix',
      'Then check the result with slides_audit; fix',
    ],
    [
      'slides_render ${out} to look at every page, slides_audit for geometry;',
      'slides_audit ${out} for text that does not fit and overlaps;',
    ],
    ['slides_render ${pptx} with slide ${index}', 'slides_audit ${pptx} with slide ${index}'],
  ],
  'packages/pipelines/src/slides/page-spec.ts': [
    ['image url must be http(s), dropped', 'image url must be a file or a data: URL, dropped'],
  ],
  'packages/pptx-ops/src/prompts/ops/deck.md': [
    ['follow up with `execute_slide_script`', 'follow up with `setTransform`'],
    ['is kept by the app, not the', 'is kept by the editor, not the'],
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
    ['### addPicture (not-ai-callable)', '### addPicture'],
    ['### replacePicture (not-ai-callable)', '### replacePicture'],
    [' — use insert_web_image instead`', ' — bytes also takes the path of a file`'],
    [/ The model inserts images through\n`insert_web_image` .*?\./, ''],
    [' — use replace_image instead`', ' — bytes also takes the path of a file`'],
    [' The model uses `replace_image` with a URL.', ''],
    [
      'checked by apply_ops before the batch runs (not part of the op itself)',
      'not part of the op',
    ],
    ['needs a web_search in this conversation', 'is for figures you looked up'],
    ['(user, deck, or a search in this conversation)', '(user, deck, or one you looked up)'],
    ['filled in the app)', 'filled in the editor)'],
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
    ['the deck; the generation tools call it.', 'the deck.'],
    [
      '`kind:"image"` from the model: use the picture tools; the op needs bytes.',
      '`kind:"image"` without `source`: the op needs the picture.',
    ],
  ],
  'packages/pptx-ops/src/prompts/ops/table.md': [
    [/live in the\n`edit_chart` tool\./, 'are\nunder `setChart`.'],
    ['### setChart (not-ai-callable)', '### setChart'],
    [
      '{patch:ChartEdit} — use the edit_chart tool instead (a chart',
      '{patch:{kind?,barDir?:"col"|"bar",categories?:["…"],series?:[{name,values}],title?,colorScheme?:["#RRGGBB"],legendPos?:"b"|"t"|"r"|"l"|"none",dataLabels?,gridlines?,catAxisTitle?,valAxisTitle?}} (a chart',
    ],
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

const RENAME_ONLY = ['packages/xlsx-gateway/src/gateway/xlsx-redaction.ts']
const APP_NAME_ONLY = [
  'packages/docx-engine/src/compare.ts',
  'packages/docx-engine/src/doc-properties.ts',
]

export const isText = (path) =>
  path in EDITS ||
  RENAME_ONLY.includes(path) ||
  APP_NAME_ONLY.includes(path) ||
  path.startsWith('packages/cli/src/')

export function ourText(path, source) {
  if (path.endsWith('.md')) return rename(edit(path, source))
  const edited = edit(path, source)
  if (path === KEEPS_NAMES) return edited
  const swap = APP_NAME_ONLY.includes(path)
    ? (text) => text.replace(/\bGenOffice\b/g, 'Clara Office')
    : rename
  let out = ''
  let from = 0
  for (const [start, end] of literals(path, edited)) {
    out += edited.slice(from, start) + swap(edited.slice(start, end))
    from = end
  }
  return out + edited.slice(from)
}
