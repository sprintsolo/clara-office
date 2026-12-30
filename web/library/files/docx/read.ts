import {
  describeDocument,
  headerFooterState,
  listComments,
  listFields,
  listNotes,
  listProperties,
  listRevisions,
  listStyles,
  type BlockSummary,
  type OpenDocument,
} from '../../../../packages/cli/src/formats/docx'
import { listSections } from '../../../../packages/cli/src/formats/docx-sections'
import type { DocumentBlock, DocumentContent } from '../contract'
import { childrenOf, picturesOf, type Node } from './places'

const OWN_BLOCK = /src="doc:0\./g

function htmlOf({ mods: { protocol } }: OpenDocument, node: Node, at: number): string {
  const alone = {
    getJSON: () => ({ type: 'doc', content: [node.toJSON()] }),
    state: { doc: { child: () => node } },
  }
  const html = protocol.serializeRangeToHtml(
    alone as unknown as Parameters<typeof protocol.serializeRangeToHtml>[0],
    0,
    0,
  )
  return html.replace(OWN_BLOCK, `src="doc:${at}.`)
}

function textOfCell(cell: Node): string {
  return childrenOf(cell)
    .map((each) =>
      each.type.name === 'docTable'
        ? cellsOf(each).flat().join('\t')
        : each.textBetween(0, each.content.size, '', (leaf) =>
            leaf.type.name === 'hardBreak' ? '\n' : '',
          ),
    )
    .join('\n')
}

const cellsOf = (table: Node) => childrenOf(table).map((row) => childrenOf(row).map(textOfCell))

function gridOf(table: Node, { rows, cols, merged = [] }: NonNullable<BlockSummary['table']>) {
  const covered = new Set(
    merged.flatMap(({ row, col, rowSpan, colSpan }) =>
      Array.from({ length: rowSpan * colSpan }, (_, at) => [
        row + Math.floor(at / colSpan),
        col + (at % colSpan),
      ])
        .slice(1)
        .map(String),
    ),
  )
  const texts = cellsOf(table)
  return Array.from({ length: rows }, (_, row) => {
    const own = texts[row]!.values()
    return Array.from({ length: cols }, (_, col) =>
      covered.has(`${row},${col}`) ? null : (own.next().value ?? null),
    )
  })
}

type ChartShown = {
  title?: string
  categories: string[]
  series: { name?: string; values: (number | null)[] }[]
}

function blockOf(doc: OpenDocument, node: Node, found: BlockSummary): DocumentBlock {
  const { attrs } = node
  const {
    index,
    type,
    kind,
    level,
    text,
    table,
    contentControls: controls,
    inlineContentControls: inlineControls,
  } = found
  const chart = attrs.chartDisplay as ChartShown | null | undefined
  const pictures = picturesOf(node).map(({ widthPx, heightPx, altText }) => ({
    ...(typeof widthPx === 'number' && { widthPx }),
    ...(typeof heightPx === 'number' && { heightPx }),
    ...(typeof altText === 'string' && altText && { altText }),
  }))
  return {
    place: { block: index },
    type: type as DocumentBlock['type'],
    ...(kind && { kind }),
    ...(level !== undefined && { level }),
    ...(typeof attrs.styleId === 'string' && attrs.styleId && { style: attrs.styleId }),
    ...(type === 'listitem' && { list: { kind: `${attrs.kind}`, level: Number(attrs.ilvl) } }),
    text: kind ? `${attrs.previewText ?? ''}` : text,
    ...(!kind && !table && { html: htmlOf(doc, node, index) }),
    ...(table && { table: { ...table, cells: gridOf(node, table) } }),
    ...(chart && {
      chart: {
        ...(chart.title && { title: chart.title }),
        categories: chart.categories,
        series: chart.series.map(({ name, values }) => ({ ...(name && { name }), values })),
      },
    }),
    ...(pictures.length && { pictures }),
    ...(controls && { controls }),
    ...(inlineControls && { inlineControls }),
  }
}

export function readDocument(doc: OpenDocument): DocumentContent {
  const nodes = childrenOf(doc.editor.state.doc)
  const { sections: headers, watermark } = headerFooterState(doc)
  const { core, app, custom } = listProperties(doc)
  return {
    blocks: describeDocument(doc, undefined, Infinity).map((found, at) =>
      blockOf(doc, nodes[at]!, found),
    ),
    sections: listSections(doc).map(({ index, ...section }) => ({
      place: { section: index },
      ...section,
      ...headerTexts(headers[index]),
    })),
    comments: listComments(doc).map(
      ({ id, parentId, author, date, text, done, blockIndex: block, anchorText }) => ({
        id,
        ...(parentId && { parentId }),
        author,
        ...(date && { date }),
        text,
        done: !!done,
        ...(block !== undefined && { block }),
        ...(anchorText && { anchorText }),
      }),
    ),
    notes: listNotes(doc).map(({ kind, id, num: number, blockIndex: block, text }) => ({
      kind,
      id,
      ...(number !== undefined && { number }),
      ...(block !== undefined && { block }),
      text,
    })),
    revisions: listRevisions(doc).map(
      ({ id, type, author, date, blockIndex: block, text, change }) => ({
        id,
        type,
        author,
        ...(date && { date }),
        block,
        text,
        ...(change && { change }),
      }),
    ),
    fields: listFields(doc).map(({ blockIndex: block, type, instr, result, dirty }) => ({
      block,
      type,
      instruction: instr,
      result,
      dirty,
    })),
    styles: listStyles(doc).map(({ styleId: id, name, type, basedOn, headingLevel }) => ({
      id,
      name,
      type,
      ...(basedOn && { basedOn }),
      ...(headingLevel && { headingLevel }),
    })),
    watermark,
    properties: { core, app, custom },
  }
}

type Headers = ReturnType<typeof headerFooterState>['sections'][number]
const headerTexts = (section: Headers | undefined) => {
  const {
    index: _index,
    firstBlock: _first,
    lastBlock: _last,
    ...texts
  } = section ?? {
    header: '',
    footer: '',
    headerFirst: null,
    footerFirst: null,
    headerEven: null,
    footerEven: null,
  }
  return texts
}
