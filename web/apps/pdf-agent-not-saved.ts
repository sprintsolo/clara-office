import { present } from './pdf-editor-for-agent'

/** GenOffice reads the pages that the file has. */
export function withPagesNotSaved(read: string): string {
  const { api } = present()
  const order = api.pageOrder().map((page) => page + 1)
  const { numPages } = api.doc()!
  const inFile = Array.from({ length: numPages }, (_, index) => index + 1)
  const deleted = inFile.filter((page) => !order.includes(page))
  const added = order.filter((page) => page > numPages)
  const told = [read]
  if (deleted.length > 0) told.push(`Deleted, not saved yet: page ${deleted.join(', ')}.`)
  if (added.length > 0)
    told.push(
      `New blank page, not saved yet: ${added.join(', ')}. list_inserted_text reads what was added to it.`,
    )
  return told.join('\n')
}

/** GenOffice lists the fields of the file with what was filled in since, but not which fields were added or removed since. */
export function withFieldsNotSaved(listed: string): string {
  const { formFields, formWidgets, formWidgetEdits } = present().ribbon
  const removed = [...formWidgetEdits.values()]
    .filter(
      ({ remove, fieldName }) =>
        remove && !formWidgets.some((left) => left.fieldName === fieldName),
    )
    .map(({ fieldName }) => `${fieldName}: removed, not saved yet`)
  const added = formFields.map(({ input }) => {
    const { name, kind, pageIndex, options = [], value, checked, exportValue } = input
    const choices = options.length > 0 ? ` options[${options.join(', ')}]` : ''
    const now = kind === 'checkbox' ? String(!!checked) : (value ?? (checked ? exportValue : ''))
    return `${name} (${kind}, page ${pageIndex + 1}, not saved yet, takes a value after a save)${choices} current value: ${now || '(empty)'}`
  })
  const isEmpty = added.length > 0 && listed === 'The document has no form fields'
  return [...(isEmpty ? [] : [listed]), ...new Set(removed), ...added].join('\n')
}
