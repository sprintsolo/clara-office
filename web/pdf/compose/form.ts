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
  withParents,
  type Refs,
} from './objects'

const FORM = 'AcroForm'
export const formOf = ({ catalog }: PDFDocument) => dictAt(catalog, FORM)

const hasFields = (form: PDFDict | undefined) => itemsAt(form, 'Fields').length > 0

const typeOf = (field: PDFDict) =>
  withParents(field)
    .map((each) => at(each, 'FT'))
    .find(Boolean)

function forgetChoiceThatIsGone(field: PDFDict): void {
  const chosen = at(field, 'V')
  if (!(chosen instanceof PDFName)) return
  const canShow = itemsAt(field, 'Kids').some((kid) => {
    const button = dictOf(field.context.lookup(kid))
    const [looks, look] = [dictAt(dictAt(button, 'AP'), 'N'), at(button, 'AS')]
    return looks?.has(chosen) || look === chosen || (!looks && !look)
  })
  if (!canShow) field.set(name('V'), name('Off'))
}

export function dropFields(document: PDFDocument, gone: Set<PDFRef>, staying: Refs): void {
  const { context } = document
  const form = formOf(document)
  if (!form) return
  const highestAbove = (entry: PDFObject): PDFObject => {
    const above = withParents(dictOf(context.lookup(entry)))
    return above.at(-2)?.get(name('Parent')) ?? entry
  }
  const answers = new Map<PDFDict, boolean>()
  const stays = (entry: PDFObject): boolean => {
    const field = context.lookup(entry)
    if (!(field instanceof PDFDict)) return true
    const known = answers.get(field)
    if (known !== undefined) return known
    answers.set(field, true)
    const page = field.get(name('P'))
    const kids = itemsAt(field, 'Kids')
    const left = kids.filter(stays)
    const isGone =
      (entry instanceof PDFRef && gone.has(entry)) ||
      (page instanceof PDFRef && gone.has(page) && !staying.has(entry)) ||
      (kids.length > 0 && left.length === 0)
    answers.set(field, !isGone)
    if (isGone && entry instanceof PDFRef) gone.add(entry)
    if (!isGone && left.length < kids.length) {
      setItems(field, 'Kids', left)
      const options = itemsAt(field, 'Opt')
      if (typeOf(field) === name('Btn') && options.length === kids.length)
        setItems(
          field,
          'Opt',
          options.filter((_, index) => left.includes(kids[index]!)),
        )
      forgetChoiceThatIsGone(field)
    }
    return !isGone
  }
  itemsAt(form, 'Fields').map(highestAbove).forEach(stays)
  const fields = itemsAt(form, 'Fields').filter(stays)
  form.set(name('Fields'), context.obj(fields))
  if (!fields.length) for (const key of ['NeedAppearances', 'DA']) form.delete(name(key))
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
const LEAD_TO_A_FILE = ['FontDescriptor', 'ToUnicode', 'DescendantFonts'].map(name)
const hasFile = (font: PDFDict) => LEAD_TO_A_FILE.some((key) => font.has(key))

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

const kidsOf = (field: PDFDict | undefined, key: 'Fields' | 'Kids'): PDFDict[] =>
  itemsAt(field, key).flatMap((kid) => dictOf(field!.context.lookup(kid)) ?? [])

/** Programs find the name of a field upwards from its places, and not each of these is listed or says what it is a part of. */
function waysUpIn(form: PDFDict | undefined): PDFDict[][] {
  const fields = new Set(kidsOf(form, 'Fields'))
  for (const field of fields) for (const kid of kidsOf(field, 'Kids')) fields.add(kid)
  return Array.from(fields, withParents)
}

/** A field can be in a group that has no name. */
const highestWithName = (ways: readonly PDFDict[][]) =>
  new Set(ways.flatMap((way) => way.findLast((field) => field.has(name('T'))) ?? []))

/** A dot parts the names of a field and of those above it, and some programs write it into one name. */
const firstPartOf = (title: string | undefined) => title?.split('.', 1)[0]

function namesUnder(root: PDFDict): string[] {
  const names = new Set<string>()
  const seen = new Set<PDFDict>()
  const follow = (field: PDFDict, above: string) => {
    if (seen.has(field)) return
    seen.add(field)
    const title = textAt(field, 'T')
    const full = title === undefined ? above : above ? `${above}.${title}` : title
    const parts = kidsOf(field, 'Kids').filter(
      (part) => part.has(name('Parent')) && (part.has(name('T')) || part.has(name('Kids'))),
    )
    if (!parts.length) names.add(full)
    for (const part of parts) follow(part, full)
  }
  follow(root, '')
  return [...names]
}

/**
 * Fields of one name are one field to a PDF program, and so those whose name is taken get another
 * one.
 */
export function separateForm(
  document: PDFDocument,
  base: PDFDocument,
): { before: string; after: string }[] {
  const form = formOf(document)
  const own = formOf(base)
  renameFonts(document, own)
  const ways = waysUpIn(form)
  for (const field of new Set(ways.map((way) => way.at(-1)!)))
    for (const key of ['DA', 'Q']) {
      const given = form!.get(name(key))
      if (given && !field.has(name(key))) field.set(name(key), given)
    }
  const firstPart = (field: PDFDict) => firstPartOf(textAt(field, 'T'))
  const fields = highestWithName(ways)
  const taken = new Set(Array.from(highestWithName(waysUpIn(own)), firstPart))
  const names = new Set(Array.from(fields, firstPart))
  const renamed = new Map<string, string>()
  const fullNames = new Map<string, string>()
  for (const field of fields) {
    const title = textAt(field, 'T')
    const first = firstPartOf(title)
    if (title === undefined || first === undefined || !taken.has(first)) continue
    const isTaken = (text: string) => taken.has(text) || names.has(text)
    const after = renamed.get(first) ?? freeName(first, isTaken)
    names.add(after)
    renamed.set(first, after)
    for (const each of namesUnder(field)) fullNames.set(each, after + each.slice(first.length))
    field.set(name('T'), PDFHexString.fromText(after + title.slice(first.length)))
  }
  return Array.from(fullNames, ([before, after]) => ({ before, after }))
}

export const asksForNewLooks = (form: PDFDict | undefined) =>
  hasFields(form) && at(form, 'NeedAppearances') === PDFBool.True
export const hasLooks = (form: PDFDict | undefined) => hasFields(form) && !asksForNewLooks(form)

export function addForm({ catalog, context }: PDFDocument, added: PDFDict | undefined): void {
  if (!added) return
  const form = ownDictAt(catalog, FORM)
  const asks = [form, added].some(asksForNewLooks)
  form.set(name('Fields'), context.obj([...itemsAt(form, 'Fields'), ...itemsAt(added, 'Fields')]))
  setItems(form, 'CO', [...itemsAt(form, 'CO'), ...itemsAt(added, 'CO')])
  if (asks) form.set(name('NeedAppearances'), PDFBool.True)
  else form.delete(name('NeedAppearances'))
  const resources = unsharedResources(form)
  for (const kind of USED_BY_FIELDS) {
    const items = dictAt(dictAt(added, 'DR'), kind)?.entries() ?? []
    const own = ownDictAt(resources, kind)
    for (const [key, value] of items) if (!own.has(key)) own.set(key, value)
  }
}

export const hasXfa = (document: PDFDocument): boolean =>
  formOf(document)?.has(name('XFA')) ?? false

/** A viewer draws the pages of such a file from the form, and what the file has as its pages is a notice (ISO 32000-1, 12.7.8). */
export const isMadeByXfa = (document: PDFDocument): boolean =>
  at(document.catalog, 'NeedsRendering') === PDFBool.True && hasXfa(document)

/** A signature holds for the bytes of the file that was signed (ISO 32000-2, 12.8.1). */
export function dropSignatures(document: PDFDocument): boolean {
  let isSigned = false
  for (const field of dictsIn(document)) {
    if (!field.has(name('V')) || typeOf(field) !== name('Sig')) continue
    isSigned ||= at(field, 'V') instanceof PDFDict
    field.delete(name('V'))
  }
  for (const key of ['Perms', 'DSS']) document.catalog.delete(name(key))
  formOf(document)?.delete(name('SigFlags'))
  return isSigned
}

/** The other way in which a form can be written. It describes all pages of the file together. */
export function dropXfa(document: PDFDocument): boolean {
  document.catalog.delete(name('NeedsRendering'))
  return formOf(document)?.delete(name('XFA')) ?? false
}

const FINDS_FIELDS_BY_NAME = new Set(
  ['JavaScript', 'SubmitForm', 'ResetForm', 'ImportData', 'Hide'].map(name),
)
const FORMATS_ONE_FIELD = /^\s*AF(?:Number|Percent|Date|Time|Special|Range)\w*\([^()]*\);?\s*$/

export function actsOnTheForm(action: PDFDict): boolean {
  const kind = at(action, 'S')
  if (!(kind instanceof PDFName) || !FINDS_FIELDS_BY_NAME.has(kind)) return false
  const script = at(action, 'JS')
  return !(isText(script) && FORMATS_ONE_FIELD.test(script.decodeText()))
}
