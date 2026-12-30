/// Modified by clara-office: this file is not in GenOffice.

/// The new names of the columns of one table, by the old name in lowercase.
export interface TableColumnRenames {
  readonly table: string
  readonly columns: ReadonlyMap<string, string>
}

const FORMULAS =
  /(<((?:[\w.-]+:)?f|formula[12]?|definedName|calculatedColumnFormula|totalsRowFormula)(?:\s(?:[^>]*[^>/])?)?>)([^<]*)(<\/\2>)/g
const TEXT_OR_SHEET = `"(?:[^"]|"")*"|'(?:[^']|'')*'`
const SPECIFIER = `\\[(?:'.|[^\\[\\]']|\\[(?:'.|[^\\[\\]'])*\\])*\\]`
const NEEDS_BRACKETS = /^\s|\s$|[^\p{L}\p{M}\p{N}_ ]/u
const NEEDS_BRACKETS_IN_ROW = /^\p{N}|[^\p{L}\p{M}\p{N}_]/u

/// Stock[Count], Stock[@Count], Stock[[#All],[Count]] and Stock[[Item]:[Count]].
export function renameTableColumnsInFormula(
  formula: string,
  { table, columns }: TableColumnRenames,
): string {
  const name = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const reference = new RegExp(
    `${TEXT_OR_SHEET}|(?<![\\p{L}\\p{M}\\p{N}_.\\\\])(${name})(${SPECIFIER})|${SPECIFIER}`,
    'giu',
  )
  const nameOf = (column: string) => columns.get(column.replace(/'(.)/gs, '$1').toLowerCase())
  const written = (column: string) => column.replace(/[[\]#'@]/g, "'$&")
  return formula.replace(reference, (full, found: string | undefined, specifier: string) => {
    if (found === undefined) return full
    const inside = specifier.slice(1, -1)
    if (/^@?\[/.test(inside)) {
      return `${found}[${inside.replace(/\[((?:'.|[^[\]'])*)\]/gs, (part, column: string) => {
        const next = column.startsWith('#') ? undefined : nameOf(column)
        return next === undefined ? part : `[${written(next)}]`
      })}]`
    }
    const [, at = '', column = ''] = /^(@?)(.*)$/s.exec(inside)!
    const next = nameOf(column)
    if (next === undefined) return full
    return `${found}[${at}${(at ? NEEDS_BRACKETS_IN_ROW : NEEDS_BRACKETS).test(next) ? `[${written(next)}]` : next}]`
  })
}

export function renameTableColumnsInPart(
  xml: string,
  renames: readonly TableColumnRenames[],
  decode: (text: string) => string,
  encode: (text: string) => string,
): string {
  return xml.replace(FORMULAS, (full, open: string, _tag: string, body: string, close: string) => {
    const formula = decode(body)
    const renamed = renames.reduce(renameTableColumnsInFormula, formula)
    return renamed === formula ? full : `${open}${encode(renamed)}${close}`
  })
}
