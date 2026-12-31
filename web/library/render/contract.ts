import type {
  Failed,
  Format,
  Limits,
  Locked,
  Place,
  FileRequest,
  TooLarge,
  Unsupported,
} from '../files/contract'

export type {
  Created,
  Failed,
  Format,
  Limits,
  Locked,
  PagePlace,
  PartPlace,
  PdfPartPlace,
  PdfRect,
  Place,
  Places,
  SectionPlace,
  SheetPlace,
  SlidePlace,
  TooLarge,
  Unsupported,
  WordPlace,
} from '../files/contract'

export type RenderRequest = FileRequest & {
  /** One PDF of the file, or a PNG of every page, or of the pages that hold one of the places. */
  as: 'pdf' | { pictures: 'all' | readonly Place[] }
}

/** The limits cover the process and the browser it starts together. */
export type RenderOptions = Limits & {
  /** The path of a Chromium or Chrome that is installed. A PDF is drawn without one. */
  chromium?: string
}

export type RenderedFile = {
  bytes: Uint8Array
  /** The page that a picture shows, counted from 0. Null for a PDF. */
  page: number | null
  /** The slide, or the blocks, and in a table the rows, that can be seen in it. For a PDF, the page. */
  shows: readonly Place[]
}

export type Rendered = {
  status: 'done'
  format: Format
  files: readonly RenderedFile[]
  /** Fonts that the file asks for and this machine does not have, and what was drawn. */
  substitutedFonts: readonly { wanted: string; used: string }[]
  /** What the file has and no page shows. */
  leftOut: readonly { place: Place; what: string }[]
}

export type RenderAnswer = Rendered | Unsupported | Failed | TooLarge | Locked
