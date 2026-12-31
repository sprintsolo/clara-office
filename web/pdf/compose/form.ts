import {
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import {
  at,
  dictAt,
  dictOf,
  dictsIn,
  freeName,
  isText,
  itemsAt,
  keyOf,
  name,
  ownDictAt,
  setItems,
  textAt,
} from './objects'

const FORM = 'AcroForm'
export const formOf = ({ catalog }: PDFDocument) => dictAt(catalog, FORM)

/** A button that is chosen on a page that is gone is not chosen any more. */
function forgetChoice(field: PDFDict): void {
  const chosen = at(field, 'V')
  if (!(chosen instanceof PDFName)) return
  const canShow = itemsAt(field, 'Kids').some((kid) => {
    const looks = dictAt(dictAt(dictOf(field.context.lookup(kid)), 'AP'), 'N')
    return looks?.has(chosen)
  })
  if (!canShow) field.set(name('V'), name('Off'))
}

/** Forgets the fields that are only on the pages that are gone. */
export function dropFields(document: PDFDocument, gone: Set<PDFRef>): void {
  const { context } = document
  const form = formOf(document)
  if (!form) return
  const seen = new Set<PDFObject>()
  const stays = (entry: PDFObject): boolean => {
    const field = context.lookup(entry)
    if (!(field instanceof PDFDict) || seen.has(field)) return true
    seen.add(field)
    const page = field.get(name('P'))
    const kids = itemsAt(field, 'Kids')
    const left = kids.filter(stays)
    const isGone =
      (entry instanceof PDFRef && gone.has(entry)) ||
      (page instanceof PDFRef && gone.has(page)) ||
      (kids.length > 0 && left.length === 0)
    if (isGone && entry instanceof PDFRef) gone.add(entry)
    if (!isGone && left.length < kids.length) {
      setItems(field, 'Kids', left)
      forgetChoice(field)
    }
    return !isGone
  }
  setItems(form, 'Fields', itemsAt(form, 'Fields').filter(stays))
  if (!form.has(name('Fields'))) form.set(name('Fields'), context.obj([]))
  setItems(
    form,
    'CO',
    itemsAt(form, 'CO').filter((field) => !(field instanceof PDFRef && gone.has(field))),
  )
}

const USED_BY_FIELDS = ['Font', 'Encoding']
/** How a field is written is a list of operators, in bytes (ISO 32000-2, 12.7.4.3). */
const lookAt = (field: PDFDict) => {
  const look = at(field, 'DA')
  return isText(look) ? keyOf(look) : undefined
}
const FONT = /\/([^\s()<>[\]{}/%]+)(?=\s+[-+.\d]+\s+Tf\b)/g
const hasFile = (font: PDFDict) => font.has(name('FontDescriptor')) || font.has(name('ToUnicode'))

/** The rest is of no use to a field, and can be what a page that is gone was written with. */
export function keepOnlyFontsInUse(document: PDFDocument): void {
  const form = formOf(document)
  const resources = dictAt(form, 'DR')
  if (!form || !resources) return
  const used = new Set<PDFName>()
  for (const dict of dictsIn(document))
    for (const [, font] of lookAt(dict)?.matchAll(FONT) ?? []) used.add(name(font!))
  const kept = document.context.obj({})
  for (const kind of USED_BY_FIELDS) {
    const items = dictAt(resources, kind)?.entries() ?? []
    const left = ownDictAt(kept, kind)
    for (const [key, value] of items) {
      const font = dictOf(document.context.lookup(value))
      if (font && (used.has(key) || !hasFile(font))) left.set(key, value)
    }
  }
  form.set(name('DR'), kept)
}

const written = (font: PDFDict) =>
  font
    .entries()
    .map(([key]) => `${key} ${font.lookup(key)}`)
    .sort()
    .join()
const isSameFont = (one: PDFObject | undefined, other: PDFObject | undefined): boolean =>
  one === other ||
  (one instanceof PDFDict &&
    other instanceof PDFDict &&
    !hasFile(one) &&
    !hasFile(other) &&
    written(one) === written(other))

/** The lists of the form as its own ones. A page can have the same list, and finds its fonts there. */
function unsharedResources(form: PDFDict): PDFDict {
  const resources = dictAt(form, 'DR')?.clone() ?? form.context.obj({})
  for (const [kind, value] of resources.entries()) {
    const list = form.context.lookup(value)
    if (list instanceof PDFDict) resources.set(kind, list.clone())
  }
  form.set(name('DR'), resources)
  return resources
}

/** The fonts by which fields are written, such as `/Helv 12 Tf` in a `DA`, are names in the form. */
function renameFonts(document: PDFDocument, base: PDFDict | undefined): void {
  const form = formOf(document)
  const own = dictAt(dictAt(base, 'DR'), 'Font')
  if (!form || !own) return
  const fonts = ownDictAt(unsharedResources(form), 'Font')
  const renamed = new Map<string, PDFName>()
  for (const [key, font] of fonts.entries()) {
    if (!own.has(key) || isSameFont(own.lookup(key), fonts.lookup(key))) continue
    const isTaken = (text: string) => own.has(name(text)) || fonts.has(name(text))
    const after = name(freeName(key.decodeText(), isTaken))
    renamed.set(key.decodeText(), after)
    fonts.delete(key)
    fonts.set(after, font)
  }
  if (!renamed.size) return
  for (const dict of dictsIn(document)) {
    const look = lookAt(dict)
    const after = look?.replace(
      FONT,
      (all, font: string) => renamed.get(name(font).decodeText())?.asString() ?? all,
    )
    if (after !== undefined && after !== look)
      dict.set(name('DA'), PDFHexString.of(Buffer.from(after, 'latin1').toString('hex')))
  }
}

/**
 * Makes a form ready to be a part of another one. Fields of one name are one field to a PDF program,
 * and so those whose name is taken get another one.
 */
export function separateForm(
  document: PDFDocument,
  base: PDFDocument,
): { before: string; after: string }[] {
  const form = formOf(document)
  const own = formOf(base)
  renameFonts(document, own)
  const fieldsIn = (of: PDFDict | undefined) =>
    itemsAt(of, 'Fields').flatMap((field) => dictOf(of!.context.lookup(field)) ?? [])
  const fields = fieldsIn(form)
  const taken = new Set(fieldsIn(own).map((field) => textAt(field, 'T')))
  const names = new Set(fields.map((field) => textAt(field, 'T')))
  const renamed = new Map<string, string>()
  for (const field of fields) {
    for (const key of ['DA', 'Q']) {
      const given = form!.get(name(key))
      if (given && !field.has(name(key))) field.set(name(key), given)
    }
    const before = textAt(field, 'T')
    if (before === undefined || !taken.has(before)) continue
    const isTaken = (text: string) => taken.has(text) || names.has(text)
    const after = renamed.get(before) ?? freeName(before, isTaken)
    names.add(after)
    renamed.set(before, after)
    field.set(name('T'), PDFHexString.fromText(after))
  }
  return Array.from(renamed, ([before, after]) => ({ before, after }))
}

const hasFields = (form: PDFDict | undefined) => itemsAt(form, 'Fields').length > 0
export const asksForNewLooks = (form: PDFDict | undefined) =>
  hasFields(form) && at(form, 'NeedAppearances') === PDFBool.True
export const hasLooks = (form: PDFDict | undefined) => hasFields(form) && !asksForNewLooks(form)

export function addForm({ catalog, context }: PDFDocument, added: PDFDict | undefined): void {
  if (!added) return
  const form = ownDictAt(catalog, FORM)
  form.set(name('Fields'), context.obj([...itemsAt(form, 'Fields'), ...itemsAt(added, 'Fields')]))
  setItems(form, 'CO', [...itemsAt(form, 'CO'), ...itemsAt(added, 'CO')])
  if (at(added, 'NeedAppearances') === PDFBool.True) form.set(name('NeedAppearances'), PDFBool.True)
  const resources = unsharedResources(form)
  for (const kind of USED_BY_FIELDS) {
    const items = dictAt(dictAt(added, 'DR'), kind)?.entries() ?? []
    const own = ownDictAt(resources, kind)
    for (const [key, value] of items) if (!own.has(key)) own.set(key, value)
  }
}

/** The other way in which a form can be written. It describes all pages of the file together. */
export function dropXfa(document: PDFDocument): boolean {
  document.catalog.delete(name('NeedsRendering'))
  return formOf(document)?.delete(name('XFA')) ?? false
}

const ON_THE_FORM = new Set(
  ['JavaScript', 'SubmitForm', 'ResetForm', 'ImportData', 'Hide'].map(name),
)
const FORMATS_ONE_FIELD = /^\s*AF(?:Number|Percent|Date|Time|Special|Range)\w*\([^()]*\);?\s*$/

/** What reads or changes fields by their names, which are in a text that no program can follow. */
export function actsOnTheForm(action: PDFDict): boolean {
  const kind = at(action, 'S')
  if (!(kind instanceof PDFName) || !ON_THE_FORM.has(kind)) return false
  const script = at(action, 'JS')
  return !(isText(script) && FORMATS_ONE_FIELD.test(script.decodeText()))
}
