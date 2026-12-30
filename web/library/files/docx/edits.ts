import type { docsCatalog } from '../../../../packages/cli/src/formats/docx'
import type { Edit, FieldShape } from '../contract'
import {
  bytes,
  either,
  flag,
  integer,
  like,
  list,
  map,
  number,
  object,
  oneOf,
  orNull,
  text,
  word,
} from '../fields'
import { always, both, onlyWith, own, place, possibleEdits, type Fields, type Rule } from '../rules'

export type Moving = 'insert' | 'replace' | 'delete' | 'move'
type Making = 'block' | 'line' | 'section' | 'comment' | 'note' | 'document'
/** The blocks that GenOffice changes with the edit. It passes over the others without a word. */
export type Reach =
  'text' | 'text and tables' | 'body text and lists' | 'lists' | 'pictures' | 'all'

export type EditRule = Rule & {
  creates?: Making
  moving?: Moving
  reach?: Reach
  parts?: RegExp
}

const HEX = '#?[0-9A-Fa-f]{6}'
const NUMBER = '\\s*-?\\d+(?:\\.\\d+)?\\s*'
const UNITS = '(?:emu|twips?|pt|px|in|cm|mm|EMU|PT|PX|IN|CM|MM)\\s*'
const HIGHLIGHTS =
  'yellow green cyan magenta blue red darkBlue darkCyan darkGreen darkMagenta darkRed darkYellow darkGray lightGray black white'.split(
    ' ',
  )
const LOCKS = ['none', 'sdtLocked', 'contentLocked', 'sdtContentLocked']
const FIELDS_LEFT_OUT =
  'TOC|INDEX|XE|HYPERLINK|INCLUDEPICTURE|INCLUDETEXT|EMBED|FORMCHECKBOX|FORMTEXT|FORMDROPDOWN'
const COUNTED_ON_SAVE = ['SEQ', 'PAGE', 'NUMPAGES', 'SECTIONPAGES', 'PAGEREF']
const PAGE_NUMBERS =
  'decimal lowerRoman upperRoman lowerLetter upperLetter decimalEnclosedCircle decimalFullWidth chineseCounting japaneseCounting koreanCounting arabicAlpha hebrew1 thaiNumbers'.split(
    ' ',
  )
const CORE =
  'title subject creator keywords description lastModifiedBy revision created modified category contentStatus identifier language version'.split(
    ' ',
  )
const APP =
  'template totalTime pages words characters application docSecurity lines paragraphs scaleCrop company linksUpToDate charactersWithSpaces sharedDoc hyperlinksChanged hyperlinkBase appVersion manager'.split(
    ' ',
  )

const some = like('[\\s\\S]')
const color = like(`^${HEX}$`)
const length = either(number(), like(`^${NUMBER}${UNITS}$`))
const size = either(number(0), like(`^${NUMBER.replace('-?', '')}${UNITS}$`))
const inSheet = (minimum: number, units: string) =>
  either(number(minimum, 50_400), like(`^\\s*\\d+(?:\\.\\d+)?\\s*(?:${units})\\s*$`))
const ofPage = (minimum: number) => inSheet(minimum, 'twips?|pt|px|in|cm|mm|TWIPS?|PT|PX|IN|CM|MM')
const ofCell = inSheet(1, 'twip|pt|px|in|cm|mm|TWIP|PT|PX|IN|CM|MM')
const align = oneOf(['left', 'center', 'right', 'justify'])
const twips = orNull(integer(-50_400, 50_400))
const lineSpacing = orNull(either(number(0.01, 132), like(`^${NUMBER.replace('-?', '')}${UNITS}$`)))
const tabs = orNull(
  list(
    object(
      { pos: length },
      {
        align: oneOf(['left', 'center', 'right', 'decimal', 'bar']),
        leader: oneOf(['none', 'dot', 'hyphen', 'underscore', 'middleDot', 'heavy']),
        clear: flag,
      },
    ),
  ),
)
const image = either(like('^data:image/[a-z0-9.+-]+;base64,[A-Za-z0-9+/\\s]+={0,2}\\s*$'), {
  type: 'bytes',
})

const block = place('block')
const after = place('after')
const blocks = list(block, 1)
const selector = {
  blockIndexes: blocks,
  nodeType: oneOf(['docHeading', 'docParagraph', 'docListItem', 'image', 'table']),
  headingLevel: integer(1, 6),
  containsText: some,
  matchCase: flag,
  scope: oneOf(['document']),
}
const target = object({}, selector)
const SCOPES = ['document', 'headers', 'footers', 'comments']
const everywhere = either(
  target,
  object({ scope: either(oneOf(SCOPES), list(oneOf([...SCOPES, 'body']), 1)) }),
)

const row = place('row')
const col = place('column')
const range = object({ row, col }, { rowEnd: row, colEnd: col })
const position = oneOf(['before', 'after'])
const count = integer(1, 100)

const font: Fields = {
  bold: flag,
  italic: flag,
  underline: flag,
  strike: flag,
  color: orNull(color),
  highlight: orNull(oneOf(HIGHLIGHTS)),
  fontSize: orNull(number(1, 1_638)),
  fontFamily: orNull(word),
  baseline: orNull(oneOf(['superscript', 'subscript', 'none'])),
  link: orNull(object({ url: word })),
}
const FONTS_OF_RUNS = ['color', 'highlight', 'fontSize', 'fontFamily', 'baseline']

const border = orNull(object({}, { style: like('^[a-zA-Z]+$'), width: number(0.125, 96), color }))
const sides = ['all', 'top', 'left', 'bottom', 'right']
const each = (names: readonly string[], shape: FieldShape): Fields =>
  Object.fromEntries(names.map((name) => [name, shape]))

const NOTES = /^word\/(?:footnotes|endnotes|settings|styles)\.xml$/
const COMMENTS = /^word\/(?:comments\w*|people)\.xml$/
export const APPEND = 'append_document'
const APPEND_LIMITS = [
  'Refused, when the second file holds it: macros; a document that it takes in by reference (sub-document); pages of another color or background than those of the first file; an embedded font that both files carry in different files, when neither has the letters of both or they cannot be read; a field about its file inside another field; a part of a web page with the number of another one in the first file; a chart that takes a color of the theme for each point and does not say how many there are; a file that is not a Word file. Refused as well, when only one of the files has it and it shows on the pages of the second: mirrored margins, a gutter at the top, pages folded as a book or two on a sheet, page borders that meet the header in another way, notes at another place, another order of the theme colors. And a first file whose defaults give all text something that the second cannot switch off, such as a border or tab stops.',
  'The first file has its settings once, and the second follows them: the default distance of tab stops, the layout rules for older versions of Word, hyphenation and how East Asian punctuation is set, which can move the page breaks of the second and the borders of its tables.',
  'Left out of the second file are its properties, its protection, its data for a mail merge, its AutoText, its printer settings and its custom XML. A field that shows something about its file, such as the author or the file name, and a citation or a bibliography become the text that they showed.',
  'A heading whose style gets another name, such as "Heading 1 (2)", is not listed in a table of contents of the first file. One of the second file lists the headings of the second.',
  'A treemap, a sunburst, a waterfall, a map or a surface chart that takes its colors from the theme takes those of the first file.',
].join(' ')
const STYLES = /^word\/styles\.xml$/
const LISTS = /^word\/(?:numbering|styles)\.xml$/
export const PICTURES = /^word\/media\//
const CHARTS = /^word\/(?:charts|embeddings)\//
const PROPERTIES = /^docProps\/|^customXml\//

type More = Omit<Partial<EditRule>, 'shape'>
const rule = (required: Fields, optional: Fields = {}, more: More = {}): EditRule => ({
  shape: object({ op: text, ...required }, { ...optional, ...(more.creates && { as: word }) }),
  ...more,
})
const on = (required: Fields, optional: Fields = {}, more: More = {}) =>
  rule({ target, ...required }, optional, { problem: noTarget, ...more })
const inserts = (more: More = {}): More => ({ moving: 'insert', creates: 'block', ...more })

const isEmpty = (value: unknown) =>
  Object.values((value ?? {}) as object).every((each) => each === undefined)
const noTarget = ({ target }: Edit) =>
  isEmpty(target) && '"target" needs a condition. {"scope": "document"} is the whole document.'
const needsOneOf = (edit: Edit, fields: readonly string[]) =>
  fields.every((field) => edit[field] === undefined) && `give one of ${fields.join(', ')}.`

const wrongSeries = ({ kind, categories, series }: Edit) => {
  const all = series as { values: unknown[] }[]
  const amount = (categories as unknown[]).length
  const other = all.find(({ values }) => values.length !== amount)
  if (other) return `a series has ${other.values.length} values for ${amount} categories.`
  return kind === 'pie' && all.length > 1 && 'a pie takes one series.'
}
const lineOp = (axis: 'row' | 'col', more: More, optional: Fields = {}) =>
  on({ [axis]: axis === 'row' ? row : col }, { count, ...optional }, more)

const changesOfRevisions = rule(
  {},
  {
    all: oneOf([true]),
    ids: list(place('revision'), 1),
    author: word,
    type: oneOf(['insertion', 'deletion', 'formatting', 'move']),
    blockIndex: block,
    blockRange: list(block, 2),
    before: like('^\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+(?:Z|[+-]\\d{2}:\\d{2})?)?$'),
  },
  {
    deletes: always,
    moving: 'delete',
    parts: /^word\/(?:(?:header|footer)\d*|footnotes|endnotes)\.xml$/,
    problem: ({ op: _op, ...conditions }) =>
      isEmpty(conditions)
        ? 'give a condition. {"all": true} is every change.'
        : (conditions.blockRange as unknown[] | undefined)?.length !== undefined &&
          (conditions.blockRange as unknown[]).length !== 2 &&
          '"blockRange" takes the first and the last block.',
  },
)
const note = (more: More = {}) =>
  rule(
    { blockIndex: block, text: word },
    { afterText: some },
    { creates: 'note', parts: NOTES, ...more },
  )

const EDITS: Readonly<Record<string, EditRule>> = {
  setFont: on({}, font, {
    reach: 'text and tables',
    problem: (edit) => noTarget(edit) || needsOneOf(edit, Object.keys(font)),
    limits: `In a table it takes bold, italic, underline, strike and link. ${FONTS_OF_RUNS.join(', ')} go there with setMatchedFont.`,
  }),
  setMatchedFont: rule(
    {},
    {
      target,
      text: some,
      matchCase: flag,
      matchColor: either(color, oneOf(['auto'])),
      matchFontSize: either(number(1, 1_638), oneOf(['default'])),
      ...font,
    },
    {
      reach: 'text and tables',
      problem: (edit) =>
        needsOneOf(edit, ['text', 'matchColor', 'matchFontSize']) ||
        needsOneOf(edit, Object.keys(font)) ||
        onlyWith(edit, ['matchCase'], edit.text, '"text"'),
      limits: 'The text is looked for as the edits before this one left it.',
    },
  ),
  setParagraphFormat: on(
    {},
    {
      align: orNull(align),
      lineSpacing,
      ...each(['indentLeft', 'indentRight', 'indentFirstLine', 'spaceBefore', 'spaceAfter'], twips),
      pageBreakBefore: flag,
      shadingFill: orNull(color),
      borders: orNull(like('^[tblr]*$')),
      tabs,
    },
    {
      reach: 'text and tables',
      problem: (edit) =>
        noTarget(edit) ||
        (isEmpty({ ...edit, op: undefined, target: undefined }) && 'give a field to change.'),
    },
  ),
  setHeadingLevel: on({ level: integer(0, 6) }, {}, { reach: 'text', parts: STYLES }),
  applyStyle: on({ styleId: word }, {}, { reach: 'text and tables' }),
  findReplace: rule(
    { find: some, replace: text },
    { matchCase: flag, target: everywhere },
    {
      parts: /^word\/(?:(?:header|footer)\d*|comments)\.xml$/,
      limits:
        'The text is looked for as the edits before this one left it. It is not looked for in a text box or a table of contents.',
    },
  ),
  deleteBlocks: on({}, {}, { moving: 'delete', deletes: always, reach: 'all' }),
  moveBlocks: rule(
    { blockIndexes: blocks, afterBlockIndex: after },
    {},
    {
      moving: 'move',
      limits: 'The moved blocks keep the order that they have in the document.',
    },
  ),
  setList: on(
    {},
    { kind: oneOf(['bullet', 'number']) },
    { reach: 'body text and lists', parts: LISTS },
  ),
  clearList: on({}, {}, { reach: 'lists' }),
  setImageProperties: on(
    {},
    {
      widthPx: number(1),
      heightPx: number(1),
      align: orNull(oneOf(['left', 'center', 'right'])),
      altText: orNull(text),
      pictureIndex: integer(0),
    },
    {
      reach: 'pictures',
      problem: (edit) =>
        noTarget(edit) || needsOneOf(edit, ['widthPx', 'heightPx', 'align', 'altText']),
    },
  ),
  insertToc: rule(
    { afterBlockIndex: after },
    {},
    {
      moving: 'insert',
      parts: STYLES,
      limits: 'It makes a block for each heading, so "as" cannot name them.',
    },
  ),
  insertField: on(
    { type: like(`^(?!(?:${FIELDS_LEFT_OUT})$)[A-Z]+$`) },
    {
      args: text,
      result: some,
      position: oneOf(['start', 'end']),
      afterText: some,
    },
    {
      reach: 'text',
      problem: (edit) =>
        noTarget(edit) ||
        both(edit, 'position', 'afterText') ||
        (COUNTED_ON_SAVE.includes(edit.type as string) &&
          onlyWith(edit, ['result'], false, 'a field that GenOffice does not count itself')),
      limits: 'A table of contents goes in with insertToc, and a link with setFont.',
    },
  ),
  insertBookmark: on({ name: like('^[A-Za-z_][A-Za-z0-9_]{0,39}$') }, {}, { reach: 'text' }),
  updateFields: rule({}, { scope: oneOf(['all', 'SEQ', 'REF', 'DATE']) }),

  insertTableRow: lineOp('row', { creates: 'line' }, { position }),
  deleteTableRow: lineOp('row', { deletes: always }),
  insertTableColumn: lineOp('col', { creates: 'line' }, { position }),
  deleteTableColumn: lineOp('col', { deletes: always }),
  mergeTableCells: on({ range }),
  splitTableCell: on({ cell: object({ row, col }) }),
  setTableCellFormat: on(
    {},
    {
      range,
      fill: orNull(color),
      vAlign: orNull(oneOf(['top', 'center', 'bottom'])),
      width: ofCell,
      borders: orNull(object({}, each(sides, border))),
    },
    {
      problem: (edit) => noTarget(edit) || needsOneOf(edit, ['fill', 'vAlign', 'width', 'borders']),
    },
  ),
  setTableStyle: on(
    {},
    {
      styleId: orNull(word),
      look: object(
        {},
        each(
          ['firstRow', 'lastRow', 'firstColumn', 'lastColumn', 'bandedRows', 'bandedColumns'],
          flag,
        ),
      ),
    },
    { parts: STYLES, problem: (edit) => noTarget(edit) || needsOneOf(edit, ['styleId', 'look']) },
  ),

  insert_content: rule(
    { html: some },
    { afterBlockIndex: after },
    inserts({
      parts: LISTS,
      limits:
        'With "as", the html makes one block. Behind the last block in a content control, the new ones are behind the control.',
    }),
  ),
  replace_blocks: rule(
    { startBlockIndex: block, endBlockIndex: block, html: some },
    {},
    {
      moving: 'replace',
      creates: 'block',
      parts: LISTS,
      limits:
        'Pictures and charts of the blocks stay beside the new text: deleteBlocks takes them away. Blocks that hold a note, a comment or a text box are not replaced, and no table takes the place of the last paragraph of a section. All new blocks are in the content control of the old ones. A control for plain text, a date, a picture, a check box or a choice from a list takes one paragraph.',
    },
  ),
  insert_image: rule(
    { url: image },
    { maxWidthPx: integer(1), afterBlockIndex: after },
    inserts({ parts: PICTURES, limits: 'url is a data: address or the bytes of the picture.' }),
  ),
  insert_picture: rule(
    { url: image },
    {
      afterBlockIndex: after,
      width: size,
      height: size,
      float: object(
        { x: length, y: length },
        {
          anchor: oneOf(['paragraph', 'page', 'margin']),
          wrap: oneOf(['square', 'tight', 'topAndBottom', 'behind', 'inFront']),
        },
      ),
      altText: word,
    },
    inserts({ parts: PICTURES, limits: 'url is a data: address or the bytes of the picture.' }),
  ),
  insert_text_box: rule(
    { text: word, width: size, height: size, x: length, y: length },
    {
      afterBlockIndex: after,
      anchor: oneOf(['paragraph', 'page']),
      wrap: oneOf(['topAndBottom', 'none']),
      fill: orNull(color),
      borderColor: orNull(color),
      fontSize: size,
      align,
      bold: flag,
      color,
    },
    inserts(),
  ),
  insert_chart: rule(
    {
      kind: oneOf(['bar', 'line', 'pie']),
      categories: list(text, 1),
      series: list(object({ values: list(orNull(number())) }, { name: text }), 1),
    },
    { title: text, afterBlockIndex: after },
    inserts({ parts: CHARTS, problem: wrongSeries }),
  ),
  edit_chart: rule(
    { blockIndex: block },
    {
      title: text,
      categories: list(orNull(text)),
      series: list(
        object({ index: integer(0) }, { name: text, values: list(orNull(number())) }),
        1,
      ),
    },
    {
      parts: CHARTS,
      problem: (edit) => needsOneOf(edit, ['title', 'categories', 'series']),
    },
  ),

  set_header_footer: rule(
    { kind: oneOf(['header', 'footer']), text },
    { view: oneOf(['default', 'first', 'even']), section: place('section') },
    {
      deletes: ({ text }) => text === '',
      parts: /^word\/(?:(?:header|footer)\d*|settings)\.xml$/,
      problem: ({ text }) =>
        ((text as string).length > 2_000 && '"text" takes 2,000 characters.') ||
        (/^[^\n]*\\n[^\n]*$/.test(text as string) &&
          'GenOffice makes a new line of a backslash before "n" when "text" has no other line.'),
      limits: 'Without "section", the last section.',
    },
  ),
  set_page_setup: rule(
    {},
    {
      section: place('section'),
      blockIndex: block,
      paper: oneOf(['A3', 'A4', 'A5', 'B5', 'Letter', 'Legal', 'Tabloid']),
      width: ofPage(1),
      height: ofPage(1),
      orientation: oneOf(['portrait', 'landscape']),
      margins: object(
        {},
        each(['top', 'right', 'bottom', 'left', 'header', 'footer', 'gutter'], ofPage(0)),
      ),
      columns: object({ count: integer(1, 12) }, { spacing: ofPage(0) }),
      titlePg: flag,
      pageNumberStart: orNull(integer(0)),
      pageNumberFormat: oneOf(PAGE_NUMBERS),
    },
    {
      problem: (edit) =>
        both(edit, 'section', 'blockIndex') ||
        (isEmpty({ ...edit, op: undefined, section: undefined, blockIndex: undefined }) &&
          'give a field to change.'),
    },
  ),
  insert_section_break: rule(
    { afterBlockIndex: after },
    { type: oneOf(['nextPage', 'continuous', 'evenPage', 'oddPage']) },
    {
      moving: 'insert',
      creates: 'section',
      limits:
        '"as" names the section after the break, and the one before it keeps its number. A break at the start of a section makes an empty one before it, and "as" names that.',
    },
  ),
  set_watermark: rule(
    {},
    {
      text: orNull(word),
      image: orNull(image),
      fontFamily: word,
      color,
      opacity: number(0, 1),
      diagonal: flag,
      bold: flag,
      italic: flag,
      scale: number(1, 1_000),
      washout: flag,
    },
    {
      deletes: ({ text, image }) => text === null || image === null,
      parts: /^word\/(?:header\d*\.xml|media\/)/,
      problem: (edit) =>
        needsOneOf(edit, ['text', 'image']) ||
        both(edit, 'text', 'image') ||
        onlyWith(
          edit,
          ['fontFamily', 'color', 'opacity', 'diagonal', 'bold', 'italic'],
          edit.text,
          '"text"',
        ) ||
        onlyWith(edit, ['scale', 'washout'], edit.image, '"image"'),
    },
  ),
  define_style: rule(
    { styleId: like('^[A-Za-z0-9_-]{1,64}$') },
    {
      name: word,
      type: oneOf(['paragraph', 'character', 'table']),
      basedOn: orNull(word),
      next: orNull(word),
      quickFormat: flag,
      paragraph: object(
        {},
        {
          align: orNull(align),
          lineSpacing,
          ...each(
            ['spaceBefore', 'spaceAfter', 'indentLeft', 'indentRight', 'firstLineIndent'],
            orNull(length),
          ),
          ...each(['keepNext', 'keepLines', 'pageBreakBefore'], flag),
          outlineLevel: orNull(integer(1, 9)),
          tabs,
        },
      ),
      run: object(
        {},
        {
          ...each(['bold', 'italic', 'underline', 'strike', 'caps', 'smallCaps'], flag),
          color: orNull(color),
          highlight: orNull(oneOf(HIGHLIGHTS)),
          fontSize: orNull(number(1, 1_638)),
          fontFamily: orNull(word),
          eastAsiaFontFamily: orNull(word),
        },
      ),
    },
    { parts: STYLES },
  ),

  add_comment: rule(
    { blockIndex: block, comment: word },
    { text: some, occurrence: integer(1), author: word, initials: word },
    {
      creates: 'comment',
      parts: COMMENTS,
      problem: (edit) => onlyWith(edit, ['occurrence'], edit.text, '"text"'),
    },
  ),
  reply_comment: rule(
    { parentId: place('comment'), text: word },
    {},
    { creates: 'comment', parts: COMMENTS },
  ),
  resolve_comment: rule({ id: place('comment') }, {}, { parts: COMMENTS }),
  delete_comment: rule(
    { id: place('comment') },
    { withReplies: flag },
    { deletes: always, parts: COMMENTS },
  ),
  insert_footnote: note(),
  insert_endnote: note(),
  edit_note: rule(
    { id: place('note'), find: some, replace: text },
    { kind: oneOf(['footnote', 'endnote']), matchCase: flag },
    { parts: NOTES },
  ),
  delete_note: rule(
    { kind: oneOf(['footnote', 'endnote']), id: place('note') },
    {},
    { deletes: always, parts: NOTES },
  ),
  accept_changes: changesOfRevisions,
  reject_changes: changesOfRevisions,

  set_properties: rule(
    {},
    {
      core: object({}, each(CORE, orNull(text))),
      app: object({}, each(APP, orNull(text))),
      custom: map('\\S', orNull(either(text, number(), flag))),
      clear: oneOf(['all']),
    },
    {
      parts: PROPERTIES,
      problem: (edit) => needsOneOf(edit, ['core', 'app', 'custom', 'clear']),
    },
  ),
  wrap_content_control: rule(
    { startBlockIndex: block },
    { endBlockIndex: block, tag: word, title: word, lock: oneOf(LOCKS) },
    { limits: 'The blocks are of the first file: GenOffice does not wrap new ones.' },
  ),
  unwrap_content_control: rule({ tag: word }),
  [APPEND]: rule({ bytes }, {}, { creates: 'document', limits: APPEND_LIMITS }),
}

const NOT_SUPPORTED: Readonly<Record<string, string>> = {
  remove_parts:
    'It takes parts out of the file that reading does not show, so the check could not see what went.',
}

export const ruleOf = (edit: Edit) => own(EDITS, edit?.op)

export const whyNotSupported = (edit: Edit): string | undefined =>
  ruleOf(edit)
    ? undefined
    : `"${edit?.op}" is not supported in a Word file. ${own(NOT_SUPPORTED, edit?.op) ?? 'GenOffice has no such edit.'}`

export const FONTS_NOT_IN_TABLES: readonly string[] = FONTS_OF_RUNS

const APPEND_USAGE =
  '`{bytes}` — puts another Word file after the end, on a new page, with its look, lists, headers, notes, comments and tracked changes. Name it with "as", and a place of it is {"created": name, "block": number in that file}, or "section", or "id" for a comment, a note or a tracked change.'

type Catalog = Awaited<ReturnType<typeof docsCatalog>>['catalog']
export function documentEdits({ ops }: Catalog) {
  const usage = new Map(
    ops.map(({ op, signature, note }) => [op, [signature, note].filter(Boolean).join('\n')]),
  )
  usage.set(APPEND, APPEND_USAGE)
  return possibleEdits([...usage.keys()], EDITS, NOT_SUPPORTED, (op) => usage.get(op)!)
}
