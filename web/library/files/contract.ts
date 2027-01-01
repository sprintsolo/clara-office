export type Format = 'docx' | 'xlsx' | 'pptx' | 'pdf'

/**
 * A block of the body, counted from 0, and in a table one of its rows, columns or cells: a
 * paragraph, a heading, an item of a list, a table, or a picture or chart on a line of its own.
 */
export type WordPlace = { block: number; row?: number; col?: number }
/** A section of the document, counted from 0: its paper, its margins, its headers and footers. */
export type SectionPlace = { section: number }
/** A sheet by its name, and cells of it as in Excel, such as `B2` or `A1:D9`. */
export type SheetPlace = { sheet: string; range?: string }
/** What an earlier edit of the same list made, by the name that the edit gave it with `as`. */
export type Created = { created: string }
/**
 * Cells in rows or columns that an earlier edit inserted. Inserted rows count from 1 and their
 * columns are those of the file, and the other way round for inserted columns.
 */
export type CreatedCells = Created & { range: string }
/** A slide of a file that an earlier edit appended, as it is counted or called in that file. */
export type AppendedSlide = Created & { slide: number | string }
/**
 * A place in a Word file that an earlier edit appended, as it is counted or called in that file.
 * `id` is that of a comment, a note or a tracked change.
 */
export type AppendedPlace = Created & ({ block: number } | { section: number } | { id: string })
/** A sheet of an Excel file that an earlier edit appended, by its name in that file. */
export type AppendedSheet = Created & { sheet: string }
/** A chart of an Excel file that an earlier edit appended, by its path in that file. */
export type AppendedChart = Created & { part: string }
/**
 * A slide, counted from 0 or by its identifier (`s_3`), and an element on it by its identifier
 * (`e_2`). `group` is the group that holds the element. `row` and `col` are a cell of a table.
 */
export type SlidePlace = {
  slide: number | string | Created | AppendedSlide
  el?: string | Created
  group?: string | Created
  row?: number | Created
  col?: number | Created
}
/** What has no position in the content, such as a header or a master, by its path in the file. */
export type PartPlace = { part: string }

/**
 * An area of a page as the file has it, before the page is turned: left, bottom, right, top. In
 * points, 72 to an inch, with x to the right and y up.
 */
export type PdfRect = readonly [left: number, bottom: number, right: number, top: number]
/** A page of a PDF, counted from 0, and an area of it. */
export type PagePlace = { page: number; rect?: PdfRect }
/** What a PDF has beside its pages: a form field, a property or an attached file by its name, or a bookmark. */
export type PdfPartPlace =
  | { field: string }
  | { attachment: string }
  /** As `read` calls it, such as `title`. One that `read` does not give has its name in the file. */
  | { property: string }
  /** The way down the tree: `[2, 0]` is the first bookmark under the third. */
  | { bookmark: readonly number[] }

/**
 * How a place is written in each format. In an edit it always means the file as it was passed in,
 * whatever the edits before it moved.
 */
export type Places = {
  /** `id` is a comment of `word/comments.xml`, or a note of `word/footnotes.xml` or `word/endnotes.xml`. */
  docx: WordPlace | SectionPlace | (PartPlace & { id?: string })
  xlsx: SheetPlace | PartPlace
  pptx: SlidePlace | (PartPlace & { el?: string })
  pdf: PagePlace | PdfPartPlace
}
export type Place = Places[Format]

/**
 * An edit under GenOffice's own name and with its own fields. A field may hold bytes.
 * `as` names what the edit makes, for the edits after it.
 */
export type Edit = { op: string; as?: string; [field: string]: unknown }

/** The bytes of a file, and its password when it has one. */
export type FileRequest = {
  source: Uint8Array
  /**
   * Of a Word, Excel or PDF file that is locked. A file that `edit` makes of it has the same one. A
   * PDF can have two, and each of them reads it.
   */
  password?: string
}
export type ReadRequest = FileRequest & {
  /**
   * PDF: texts to look for on the pages. `matches` of the content has their places. Upper and lower
   * case are the same, and a space also stands for the end of a line. Each has at most 1,000
   * letters.
   */
  find?: readonly string[]
}

export type EditRequest = FileRequest & {
  edits: readonly Edit[]
  /**
   * Excel: take a file in which formulas that depend on an edit still show their old value, or
   * none, because they could not be calculated. `staleFormulas` of the answer lists them.
   */
  allowStaleFormulas?: boolean
  /**
   * PDF: take a file that somebody signed and that is changed after that. The edits are added behind
   * the bytes that were signed, so the signature still holds for these, and everything that the
   * edits replace or delete stays in the file, where other programs can read it. `signatures` of
   * the answer says how each one is now. Whoever checks the signature sees that something was added.
   */
  allowChangeAfterSigning?: boolean
}

export type Limits = {
  /** From the start of the process to its answer. Default: 60,000, and 120,000 to render. */
  timeMs?: number
  /**
   * Resident memory of the process, with all that is outside JavaScript's heap. Default: 2,048,
   * and 4,096 to render.
   */
  memoryMb?: number
}

/**
 * A place that changed. `before` is the place in the file as it was passed in, and null
 * when it was not there. `after` is the place in the new file, and null when it is gone.
 */
export type Change = {
  /** Index in `edits`. Null for a cell that was only calculated again. */
  edit: number | null
  before: Place | null
  after: Place | null
}

/** What an edit takes away beside what it is asked for, because it can not be kept. */
export type Loss = {
  /**
   * `tags`: what the text is, for a screen reader, such as a heading. The text itself is there.
   * `calculation`: the value of a form field that a script works out from other fields. An edit filled
   * in another field, no script runs, and the field shows what it did before.
   *
   * The others are of files whose pages were added or taken out:
   * `links`: a link on `places` leads to a page that is not in the new file. It is there, and leads nowhere.
   * In a file of sheets or of parts, it is gone or leads nowhere.
   * `scripts`: scripts that act on the form or on the whole file.
   * `xfa`: the form in its older kind XFA. The fields and their values are there.
   * `articles`: the order in which a viewer leads a reader through columns.
   * `templates`: hidden pages from which scripts make new ones.
   * `applicationData`: what a program kept for itself of the pages that it made.
   * `colorProfile`: what the added pages were meant to be printed with.
   * `looksOfFields`: viewers draw the fields again, because another file asks for that. The values are there.
   * `signatures`: digital signatures. What they look like on the page is there.
   *
   * The rest: what a file of sheets or of parts does not have any more. Fields and most
   * comments are still seen on it, as a part of the page. So is what the layers show.
   * `viewerSettings`: how a viewer opens the file, such as the page or the zoom that it begins with.
   * `language`: the language of the text, for a screen reader.
   *
   * `tags`, `scripts`, `xfa`, `articles`, `templates`, `applicationData` and `colorProfile` can be gone from
   * such a file as well. What a page has of its own, such as a script, can still be in its parts.
   */
  what:
    | 'tags'
    | 'calculation'
    | 'links'
    | 'scripts'
    | 'xfa'
    | 'articles'
    | 'templates'
    | 'applicationData'
    | 'colorProfile'
    | 'looksOfFields'
    | 'signatures'
    | 'bookmarks'
    | 'attachments'
    | 'properties'
    | 'fields'
    | 'comments'
    | 'labels'
    | 'layers'
    | 'viewerSettings'
    | 'language'
  reason: string
  /** The edit whose second file lost it. Absent for the file that was passed in. */
  edit?: number
  /** In the file as it was passed in, or in the second file of `edit`. */
  places: readonly Place[]
}

/** A name of a second file that an earlier file uses as well, and what it is called now. */
export type Renamed = {
  edit: number
  what: 'field' | 'attachment' | 'destination'
  before: string
  after: string
}

/** Every edit is in the file, which was opened again and compared. */
export type Done = {
  status: 'done'
  format: Format
  bytes: Uint8Array
  changes: readonly Change[]
  /** Cells of the new file that depend on an edit and could not be calculated, when there are any. */
  staleFormulas?: readonly SheetPlace[]
  /** PDF: what the edits could not keep, when there is something. Everything else is still there. */
  lost?: readonly Loss[]
  /** PDF: the names of a second file that were taken, when there are any. */
  renamed?: readonly Renamed[]
  /** PDF: the signatures of the new file, when it has one. Each was made before the edits. */
  signatures?: readonly PdfSignature[]
  /**
   * PDF: words that `redact` removed and that the pages still show, because `elsewhere` is `keep`.
   * The text is null where the file does not name the letters, so that such words can be among them.
   */
  stillShown?: readonly { text: string | null; places: readonly PagePlace[] }[]
}

/** The library does not know how to do this, and the file was not touched. Another tool may. */
export type Unsupported = {
  status: 'unsupported'
  /** Index in `edits`. Null when the file itself is the reason. */
  edit: number | null
  reason: string
}

/** The library knows how to do this, and this time it did not work. */
export type Failed = {
  status: 'failed'
  /** Index in `edits`. Null when no single edit is the reason. */
  edit: number | null
  step: 'open' | 'address' | 'apply' | 'recalculate' | 'save' | 'check' | 'crash'
  /** The edit before this one that is in its way. Null when none is. */
  earlierEdit: number | null
  reason: string
  /**
   * In the file as it was passed in. With the step `recalculate`, in the file after the edits. Of
   * `redact` with the step `apply`, where something is left that can not go or has to be named.
   */
  places: readonly Place[]
}

export type TooLarge = { status: 'tooLarge'; limit: 'size' | 'time' | 'memory'; reason: string }

/** The file has a password, and the request has none, or an empty one, or another one. */
export type Locked = { status: 'locked'; password: 'missing' | 'wrong'; reason: string }

/** The PDF opens, and forbids changes to everyone but its owner, whose password the edit needs. */
export type LockedForEdits = { status: 'locked'; password: 'owner'; reason: string }

/** A PDF that somebody signed. The file was not touched. */
export type Signed = {
  status: 'signed'
  reason: string
  /** Empty when only what readers may do with the file is signed. */
  signatures: readonly PdfSignature[]
  /** Whether the same edits are done with `allowChangeAfterSigning`. */
  canBeAllowed: boolean
}

export type Refusal = Unsupported | Failed | TooLarge | Locked
export type EditRefusal = Refusal | LockedForEdits | Signed
export type EditAnswer = Done | EditRefusal

/** A number of a drawing: 914,400 are an inch. */
type Emu = number
export type SlideElement = {
  /** What an edit takes as `target`, and as `group` when the element is in one. */
  place: SlidePlace
  type: string
  /** What a `passthrough` element is. GenOffice shows it and does not read all of it. */
  kind?: string
  name?: string
  placeholder?: string
  box: { x: Emu; y: Emu; cx: Emu; cy: Emu }
  text?: string
  equations?: readonly string[]
  /** How the first text looks, with what it takes from its layout and theme. */
  effective?: {
    fontSizePt?: number
    fontFamily?: string
    color?: string
    bold: boolean
    italic: boolean
    align?: string
    /** Where each of these comes from: the run, the layout, the theme. */
    src: Readonly<Record<string, string>>
  }
  link?: Readonly<Record<string, unknown>>
  actions?: { click?: object; hover?: object }
  /** The text of a table, row by row. Null for a cell that another one is merged over. */
  cells?: readonly (readonly (string | null)[])[]
  style?: { id: string; name: string | null; flags: readonly string[] }
  /** The items of a diagram, each with the `id` that `editSmartArtNode` takes. */
  diagram?: { layout?: string; edit: 'all' | 'text'; items: readonly DiagramItem[] }
  children?: readonly SlideElement[]
}
export type DiagramItem = { id?: string; text: string; children?: readonly DiagramItem[] }
export type Slide = {
  place: SlidePlace
  /** The identifier, which an edit takes in the place of the number. */
  id: string
  hidden: boolean
  elements: readonly SlideElement[]
  notes: string
  comments: readonly {
    authorId: number
    idx: number
    author: string
    date?: string
    text: string
  }[]
  /** In the order they play, each with the `seq` that edits take. */
  animations: readonly Readonly<Record<string, unknown>>[]
}
/** What a deck holds, with the places that edits use. */
export type DeckContent = {
  size: { cx: Emu; cy: Emu }
  slides: readonly Slide[]
  sections: readonly { id: string; name: string; slides: readonly number[] }[]
  /** What `addSlideWithLayout` and `setSlideLayout` take as `layout`. */
  layouts: readonly {
    index: number
    name: string
    type: string
    placeholders: readonly { type: string; idx: string }[]
  }[]
  customShows: readonly { id: number; name: string; slides: readonly number[] }[]
}

/** A twentieth of a point: 1,440 are an inch. */
type Twips = number
export type DocumentBlock = {
  place: WordPlace
  /** `protected` is what GenOffice shows and does not open, such as a picture or a chart. */
  type: 'paragraph' | 'heading' | 'listitem' | 'table' | 'protected'
  /** What a `protected` block is: `image`, `chart`, `passthrough`. */
  kind?: string
  level?: number
  style?: string
  list?: { kind: string; level: number }
  text: string
  /** The block as `insert_content` and `replace_blocks` take one, with colours and sizes shown. */
  html?: string
  table?: {
    rows: number
    cols: number
    merged?: readonly { row: number; col: number; rowSpan: number; colSpan: number }[]
    styleId?: string
    /** The text of each cell. Null for a cell that another one is merged over. */
    cells: readonly (readonly (string | null)[])[]
  }
  chart?: {
    title?: string
    categories: readonly string[]
    series: readonly { name?: string; values: readonly (number | null)[] }[]
  }
  /** In the order that `pictureIndex` and `doc:<block>.<picture>` count them. */
  pictures?: readonly { widthPx?: number; heightPx?: number; altText?: string }[]
  /** The content controls around the block, the outermost first. */
  controls?: readonly { tag: string; title: string; lock: string; id: string }[]
  /** Content controls in its text. No edit takes them. */
  inlineControls?: readonly {
    tag: string
    title: string
    lock: string
    id: string
    text: string
  }[]
}
type HeaderFooterTexts = {
  header: string
  footer: string
  headerFirst: string | null
  footerFirst: string | null
  headerEven: string | null
  footerEven: string | null
}
export type DocumentSection = HeaderFooterTexts & {
  place: SectionPlace
  firstBlock: number
  lastBlock: number
  paper: string
  width: Twips
  height: Twips
  orientation: 'portrait' | 'landscape'
  margins: Readonly<
    Record<'top' | 'right' | 'bottom' | 'left' | 'header' | 'footer' | 'gutter', Twips>
  >
  columns: { count: number; spacing: Twips }
  titlePg: boolean
  startType: string
  pageNumberStart?: number
  pageNumberFormat?: string
  /** Text of text boxes and bound fields in the headers and footers. No edit takes it. */
  readOnly?: Partial<Record<keyof HeaderFooterTexts, string>>
}
/** What a document holds, with the places that edits use. */
export type DocumentContent = {
  blocks: readonly DocumentBlock[]
  sections: readonly DocumentSection[]
  comments: readonly {
    id: string
    /** The comment that this one answers. */
    parentId?: string
    author: string
    date?: string
    text: string
    done: boolean
    block?: number
    anchorText?: string
  }[]
  notes: readonly {
    kind: 'footnote' | 'endnote'
    id: string
    number?: number
    block?: number
    text: string
  }[]
  /** Tracked changes of the body, with the `id` that `accept_changes` and `reject_changes` take. */
  revisions: readonly {
    id: string
    type: 'insertion' | 'deletion' | 'formatting' | 'move'
    author: string
    date?: string
    block: number
    text: string
    change?: string
  }[]
  fields: readonly {
    block: number
    type: string
    instruction: string
    result: string
    dirty: boolean
  }[]
  styles: readonly {
    id: string
    name: string
    type: 'paragraph' | 'character' | 'table'
    basedOn?: string
    headingLevel?: number
  }[]
  watermark: Readonly<Record<string, unknown>>
  properties: {
    core: Readonly<Record<string, string>>
    app: Readonly<Record<string, string>>
    custom: Readonly<Record<string, unknown>>
  }
}

/** What a cell shows: an error, such as `#DIV/0!`, is a text. */
export type CellValue = string | number | boolean | null
export type WorkbookCell = {
  place: Required<SheetPlace>
  value: CellValue
  formula?: string
  format?: Readonly<Record<string, unknown>>
}
export type WorkbookSheet = {
  place: SheetPlace
  hidden: boolean
  /** The cells that hold something or have a format, row by row. */
  cells: readonly WorkbookCell[]
  merged: readonly SheetPlace[]
  links: readonly { place: SheetPlace; target: string }[]
  /** Notes, and comments with their answers. */
  notes: readonly {
    place: SheetPlace
    author: string
    text: string
    done?: boolean
    answers?: readonly { author: string; date: string; text: string }[]
  }[]
  tables: readonly { place: SheetPlace; name?: string; columns: readonly string[] }[]
  pivots: readonly { place: SheetPlace; part: PartPlace }[]
  charts: readonly {
    /** What `edit_chart` takes as `chartPath`. */
    part: string
    place: SheetPlace
    types: readonly string[]
    title: string
    series: readonly { name: string; values?: string; categories?: string }[]
  }[]
  pictures: readonly { place: SheetPlace; name?: string }[]
  shapes: readonly { place: SheetPlace; type?: string; name?: string }[]
  sparklines: readonly { place: SheetPlace; type: string; source: string }[]
  filter?: SheetPlace
  conditionalFormats: readonly {
    places: readonly SheetPlace[]
    type: string
    formulas: readonly string[]
  }[]
  validations: readonly {
    places: readonly SheetPlace[]
    type: string
    formulas: readonly string[]
  }[]
  /** How many rows and columns stay in view. */
  frozen?: { rows: number; columns: number }
  hiddenRows: readonly number[]
  hiddenColumns: readonly string[]
  /** In points, by the number of the row. */
  rowHeights: Readonly<Record<number, number>>
  /** In characters, by the letters of the column. */
  columnWidths: Readonly<Record<string, number>>
  isProtected: boolean
}
/** What a workbook holds, with the places that edits use. */
export type WorkbookContent = {
  /** The sheet that an edit means when it names none. */
  activeSheet: string
  sheets: readonly WorkbookSheet[]
  names: readonly { name: string; ref: string; sheet?: string }[]
}

export type PdfText = {
  place: Required<PagePlace>
  text: string
  /** Of most of the line, in points. */
  fontSize: number
  /** The name in the file, such as `Arial-BoldMT`. Empty for a font that is made of drawings (Type 3). */
  font: string
  /** Red, green and blue, from 0 to 255. Absent for a pattern. */
  color?: readonly [number, number, number]
}
/** An address, or the path of another file, or a page of this one. */
export type PdfTarget = string | PagePlace
export type PdfAnnotation = {
  place: Required<PagePlace>
  /** `note`, `highlight`, `underline`, `freetext`, `ink`, `stamp` and the like. */
  kind: string
  text?: string
  author?: string
  /** When it was made, or last changed when the file does not say that. */
  date?: string
  /** The annotation that this one answers, by its index in the list of the page. */
  answerTo?: number
  /** Of a `fileattachment`. `size` is in bytes. `attachments` lists only the files of the whole PDF. */
  file?: { name: string; size: number }
  /** What `deleteSavedAnnot`, `editSavedNote` and an answer to it take. Absent when they can not. */
  annot?: SavedAnnotation
}
/** An annotation as GenOffice's edits name it. */
export type SavedAnnotation = {
  pageIndex: number
  objNum: number
  type: string
  rect: PdfRect
  /** The corners of the marked text, eight numbers for each part of it. */
  quadPoints?: readonly number[]
  contents: string
}
export type PdfPage = {
  place: PagePlace
  /** The part of the page that is shown. */
  box: PdfRect
  /** How far the page is turned to the right when it is shown. `box` is the page before that. */
  rotation: 0 | 90 | 180 | 270
  /** What a viewer calls the page, such as `iv`, when the file says so. */
  label?: string
  /** False for a scan: its words are a picture. */
  hasText: boolean
  /** In the order of the file. Columns, and the cells of a table, are lines of their own. */
  lines: readonly PdfText[]
  /** Comments, markings, drawings and stamps. */
  annotations: readonly PdfAnnotation[]
  links: readonly { place: Required<PagePlace>; target: PdfTarget }[]
  /** Pictures that are part of the page. One of less than 3 points in width or height is left out. */
  pictures: readonly { place: Required<PagePlace> }[]
}
export type PdfField = {
  place: { field: string }
  kind: 'text' | 'checkbox' | 'radio' | 'choice' | 'signature'
  /**
   * True or false for a checkbox, and the chosen option for a choice or a radio button, and for
   * checkboxes that share a name and stand for different options. A list when a choice has several.
   * Null when none is chosen, and for a signature.
   */
  value: string | readonly string[] | boolean | null
  options?: readonly string[]
  /** A choice that also takes a text which is none of the options. */
  takesOtherText?: true
  /** How a date has to be written in the field, such as `yyyy-mm-dd`. */
  dateFormat?: string
  /** A script of the file works its value out from other fields. No script runs here. */
  isCalculated?: true
  required: boolean
  readOnly: boolean
  /**
   * Where it stands. `option` is what this radio button or checkbox chooses, and `widgetId` what
   * `editFormWidget` takes.
   */
  widgets: readonly { place: Required<PagePlace>; option?: string; widgetId?: string }[]
}
export type PdfBookmark = {
  place: { bookmark: readonly number[] }
  title: string
  target?: PdfTarget
  /** How far up the page the part that it shows begins, when the bookmark says so. */
  top?: number
  children: readonly PdfBookmark[]
}
export type PdfSignature = {
  /** In a file with a password its number, such as `Signature 1`, because its name is locked. */
  place: { field: string }
  /** Where it is seen. Absent when it is on no page. */
  page?: number
  /** A `timestamp` says when the file was there, and not who signed it. */
  kind: 'signature' | 'timestamp'
  /**
   * `intact`: every byte of the file is as it was signed.
   * `addedTo`: the signed bytes are as they were, and something was added behind them, such as another
   * signature, a comment or a change.
   * `broken`: the signed bytes are others now, or the signature is damaged.
   * `unknown`: it was made in a way that is not checked here. When something was added behind it,
   * `problems` says `document-changed-after-signing`.
   */
  state: 'intact' | 'addedTo' | 'broken' | 'unknown'
  /**
   * Whether an issuer on Mozilla's list for signed mail stands for the signer. The list lacks many issuers
   * that a country or a company trusts, and nobody asked whether the certificate was called back.
   */
  trusted: boolean
  /** Why it is not to be relied on, in GenOffice's words, such as `certificate-expired`. */
  problems: readonly string[]
  /** The name in the certificate. */
  signer?: string
  /** ISO 8601. The clock of the signer, unless a timestamp says it. */
  signedAt?: string
  /** What the signer permits: 1 nothing, 2 filling in the form, 3 comments as well. Absent when the signature does not say. */
  certifies?: 1 | 2 | 3
}
/** What a PDF holds, with its places. */
export type PdfContent = {
  pages: readonly PdfPage[]
  fields: readonly PdfField[]
  bookmarks: readonly PdfBookmark[]
  /** `size` is in bytes. */
  attachments: readonly { place: { attachment: string }; size: number; description?: string }[]
  properties: Readonly<
    Partial<Record<'title' | 'author' | 'subject' | 'keywords' | 'creator' | 'producer', string>>
  >
  /** What the file permits with the password of the request. All true for a file without a lock. */
  allowed: { change: boolean; annotate: boolean; copy: boolean; print: boolean }
  /** Whether the file says what its text is, such as a heading or a table, for a screen reader. */
  hasTags: boolean
  /** Whether it has a form of the older kind XFA, of which `fields` can lack a part. */
  hasXfa: boolean
  signatures: readonly PdfSignature[]
  /**
   * With `find` only: one entry for each time that one of the texts stands on a page, with one
   * place for each line that it is on.
   */
  matches?: readonly { text: string; places: readonly Required<PagePlace>[] }[]
}

export type ReadAnswer =
  | { status: 'done'; format: 'docx'; content: DocumentContent }
  | { status: 'done'; format: 'pptx'; content: DeckContent }
  | { status: 'done'; format: 'xlsx'; content: WorkbookContent }
  | { status: 'done'; format: 'pdf'; content: PdfContent }
  | Refusal

/**
 * What kind of place a field takes. `slideNumber` counts from 1. `line` is a row or a column.
 * `after` is the block that something goes behind, or -1 for the start of the document.
 * `rowNumber` counts from 1 and `columnName` is letters, as in Excel. `rowEdge` and `columnEdge`
 * are how many rows or columns are before a border. `sheetPosition` is where that sheet of the
 * file is, from 1. `page` counts from 0 and `pageNumber` from 1. `annotation` is an `annot` of
 * the content, `field` and `attachment` are names in it, and `widget` is a `widgetId`. `formula`,
 * `link` and `titles` are text in which every reference is a place.
 */
export type PlaceKind =
  | 'slide'
  | 'slideNumber'
  | 'element'
  | 'group'
  | 'row'
  | 'column'
  | 'line'
  | 'item'
  | 'animation'
  | 'section'
  | 'comment'
  | 'block'
  | 'after'
  | 'note'
  | 'revision'
  | 'sheet'
  | 'cell'
  | 'range'
  | 'rowNumber'
  | 'columnName'
  | 'rowEdge'
  | 'columnEdge'
  | 'sheetPosition'
  | 'chart'
  | 'formula'
  | 'link'
  | 'titles'
  | 'page'
  | 'pageNumber'
  | 'annotation'
  | 'field'
  | 'widget'
  | 'attachment'

/**
 * What a field takes, in the words of JSON Schema. Two words are not of JSON Schema: the type
 * `bytes`, for a `Uint8Array`, and `place`, for a place in the file or the name of something made.
 */
export type FieldShape = {
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'null' | 'bytes'
  place?: PlaceKind
  /** The field beside this one that holds the slide of the place. Without it, the edit's slide. */
  slide?: string
  /** The field beside this one that holds the group of the place. Without it, the edit's `group`. */
  group?: string
  /** The field beside this one that holds the sheet of the place. Without it, the edit's `sheet`. */
  sheet?: string
  enum?: readonly (string | number | boolean)[]
  pattern?: string
  /** A text that is in no answer. */
  format?: 'password'
  minimum?: number
  maximum?: number
  items?: FieldShape
  minItems?: number
  maxItems?: number
  properties?: Readonly<Record<string, FieldShape>>
  required?: readonly string[]
  propertyNames?: { pattern: string }
  additionalProperties?: false | FieldShape
  anyOf?: readonly FieldShape[]
}

export type Supported =
  | {
      op: string
      supported: true
      fields: FieldShape
      /** What the edit makes, when `as` can name it. */
      creates?: string
      limits?: string
      /** One line on the fields: GenOffice's own, but for the edits that this library adds. */
      usage: string
    }
  | { op: string; supported: false; reason: string }

/** Every edit that GenOffice has for a format and those that this library adds, by format. */
export type Capabilities = Readonly<Record<Format, readonly Supported[]>>
