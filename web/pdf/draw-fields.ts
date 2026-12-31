import {
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFString,
  PDFTextField,
  StandardFonts,
  type PDFField,
  type PDFFont,
  type PDFForm,
  type PDFObject,
  type PDFWidgetAnnotation,
} from 'pdf-lib'
import { lettersDrawnFor } from './drawn-letters'
import { embedFieldFont } from './field-font'

type LetterField = PDFTextField | PDFDropdown | PDFOptionList
type DrawWidget = (
  this: LetterField,
  widget: PDFWidgetAnnotation,
  font: PDFFont,
  provider?: unknown,
) => void

const LETTER_FIELDS = [PDFTextField, PDFDropdown, PDFOptionList]
const DEFAULT_APPEARANCE = PDFName.of('DA')
const NEEDS_APPEARANCES = PDFName.of('NeedAppearances')
const [RESOURCES, FONTS, BASE_FONT] = [PDFName.of('DR'), PDFName.of('Font'), PDFName.of('BaseFont')]

const AUTOMATIC_SIZE_OF_ACROBAT = 12
const SMALLEST_SIZE = 4
const LINE_SPACING = 1.2

/** pdf-lib draws the code of a choice instead of its name. */
function shownIn(field: LetterField): string[] {
  if (field instanceof PDFTextField) {
    const text = field.getText() ?? ''
    const letters = lettersDrawnFor(text.replace(/\r\n?/g, '\n'))
    return [field.isPassword() ? '*'.repeat(text.length) : letters]
  }
  const names = new Map(
    field.acroField
      .getOptions()
      .map(({ value, display }) => [value.decodeText(), (display ?? value).decodeText()]),
  )
  return field.getSelected().map((choice) => lettersDrawnFor(names.get(choice) ?? choice))
}

function canDraw(font: PDFFont, text: string): boolean {
  const characters = new Set(font.getCharacterSet())
  return [...text].every((each) => /[\n\r]/.test(each) || characters.has(each.codePointAt(0)!))
}

export const isWrittenFromTheRight = (text: string) =>
  /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(text)

const hasFont = (appearance: string) => /\sTf\b/.test(appearance)
const fontSizeIn = (appearance: string) => Number(/([\d.]+)\s+Tf\b/.exec(appearance)?.[1] ?? 0)

function wrap(text: string, isWithin: (line: string) => boolean): string[] {
  return text.split(/\r\n|\r|\n/).flatMap((paragraph) => {
    const lines: string[] = []
    let line = ''
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (line && !isWithin(line + word.trimEnd())) {
        lines.push(line)
        line = ''
      }
      for (const character of word) {
        if (line && character.trim() && !isWithin(line + character)) {
          lines.push(line)
          line = ''
        }
        line += character
      }
    }
    return [...lines, line].map((each) => each.trimEnd())
  })
}

/**
 * pdf-lib breaks lines at spaces alone, lets text of an automatic size grow wider than its field, and spaces lines so
 * widely that a field with room for one or two of them cuts the letters of the last one off.
 */
function fitted(field: PDFTextField, widget: PDFWidgetAnnotation, font: PDFFont, text: string) {
  const rectangle = widget.getRectangle()
  const isOnItsSide = (widget.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 !== 0
  const edge = 2 * ((widget.getBorderStyle()?.getWidth() ?? 0) + 1)
  const width = (isOnItsSide ? rectangle.height : rectangle.width) - edge
  const height = (isOnItsSide ? rectangle.width : rectangle.height) - edge
  const linesAt = (size: number) => wrap(text, (line) => font.widthOfTextAtSize(line, size) < width)
  const roomAt = (size: number) =>
    height - font.heightAtSize(size) + font.heightAtSize(size, { descender: false })

  const appearance = widget.getDefaultAppearance() ?? ''
  const given = fontSizeIn(appearance)
  let size = given || AUTOMATIC_SIZE_OF_ACROBAT
  while (
    !given &&
    size > SMALLEST_SIZE &&
    linesAt(size).length * font.heightAtSize(size) * LINE_SPACING > roomAt(size)
  )
    size -= 0.5

  const lines = linesAt(size)
  const letters = font.heightAtSize(size)
  const spacing = Math.min(LINE_SPACING, roomAt(size) / lines.length / letters)
  const isMultiline = roomAt(size) >= 2 * letters
  return {
    text: isMultiline ? lines.join('\n') : text,
    isMultiline,
    appearance: `${appearance} /F ${size} Tf`,
    heightOfLetters: (letters * Math.max(1, spacing)) / LINE_SPACING,
  }
}

function decoded(appearance: PDFObject | undefined): string | undefined {
  const isText = appearance instanceof PDFString || appearance instanceof PDFHexString
  return isText ? appearance.decodeText() : undefined
}

function appearanceGivenFor(field: LetterField, widget: PDFWidgetAnnotation): string | undefined {
  return [
    widget.dict.lookup(DEFAULT_APPEARANCE),
    field.doc.context.lookup(field.acroField.getInheritableAttribute(DEFAULT_APPEARANCE)),
    field.doc.getForm().acroForm.dict.lookup(DEFAULT_APPEARANCE),
  ]
    .map(decoded)
    .find((appearance) => appearance && hasFont(appearance))
}

/** pdf-lib draws in Helvetica, and a value that fits its field in the narrower font of the form is cut off in it. */
function fontOfForm(field: LetterField, widget: PDFWidgetAnnotation): StandardFonts | undefined {
  const name = /\/(\S+)\s+[\d.]+\s+Tf\b/.exec(appearanceGivenFor(field, widget) ?? '')?.[1]
  const font = field.doc
    .getForm()
    .acroForm.dict.lookupMaybe(RESOURCES, PDFDict)
    ?.lookupMaybe(FONTS, PDFDict)
    ?.lookup(PDFName.of(name ?? ''))
  const called = font instanceof PDFDict && font.lookup(BASE_FONT)
  return Object.values(StandardFonts).find((each) => called === PDFName.of(each))
}

/**
 * pdf-lib makes the font and the size that it draws with those of the field. Another program that edits the field does
 * not find that font, or finds no more than the letters drawn here, and the next value is drawn in a size that fitted
 * this one. It also takes a field for one without a font when the form names the font for all fields, or when the name
 * is written with escapes, and gives a new field an appearance without a font.
 */
function keepingFontOfField(
  field: LetterField,
  widget: PDFWidgetAnnotation,
  fontOfNewField: string,
  draw: () => void,
): void {
  const holders = [widget.dict, field.acroField.dict]
  const before = holders.map((holder) => holder.get(DEFAULT_APPEARANCE))
  const given = appearanceGivenFor(field, widget)
  if (given) widget.setDefaultAppearance(given)
  draw()
  holders.forEach((holder, index) => {
    const drawnWith = decoded(holder.lookup(DEFAULT_APPEARANCE))
    const forNextValue = drawnWith?.replace(/\/\S+ [\d.]+ Tf/, `/${fontOfNewField} 0 Tf`)
    const was = before[index]
    const hasNoFont = was && !hasFont(decoded(field.doc.context.lookup(was)) ?? '')
    const next = given ? hasNoFont && given : forNextValue
    const kept = next ? PDFString.of(next) : given && was
    if (kept) holder.set(DEFAULT_APPEARANCE, kept)
    else holder.delete(DEFAULT_APPEARANCE)
  })
}

const hasLetters = (field: PDFField) => LETTER_FIELDS.some((kind) => field instanceof kind)
const asksForNewDrawings = (form: PDFForm) =>
  form.acroForm.dict.lookup(NEEDS_APPEARANCES) === PDFBool.True

function isRedrawn(field: PDFField, font: PDFFont): boolean {
  try {
    field.defaultUpdateAppearances(font)
    return !field.needsAppearancesUpdate()
  } catch (error) {
    console.warn(error)
    return false
  }
}

/** A program that finds the flag draws each field with a font of its own, and the letters which that lacks are gone. */
export function drawAllInsteadOfAsking(document: PDFDocument): PDFField[] {
  const form = document.getForm()
  if (!asksForNewDrawings(form)) return []
  const notShown = form
    .getFields()
    .filter((field) => hasLetters(field) || field.needsAppearancesUpdate())
    .filter((field) => !isRedrawn(field, form.getDefaultFont()))
  if (!notShown.length) form.acroForm.dict.delete(NEEDS_APPEARANCES)
  return notShown
}

export async function drawPresentValues(document: PDFDocument): Promise<void> {
  if (!document.catalog.has(PDFName.of('AcroForm'))) return
  const form = document.getForm()
  const areAllOutdated = asksForNewDrawings(form)
  for (const field of form.getFields())
    if ((areAllOutdated && hasLetters(field)) || field.needsAppearancesUpdate())
      isRedrawn(field, form.getDefaultFont())
  await document.flush()
}

export function drawFieldsWithFonts(
  fontFor: (text: string) => Buffer | null,
  throwIfUnwritable: () => void,
): void {
  const drawn = new WeakSet<PDFDocument>()
  const embedded = new WeakMap<PDFDocument, Map<Buffer, PDFFont>>()
  const standard = new WeakMap<PDFDocument, Map<StandardFonts, PDFFont>>()

  function embeddedFont(document: PDFDocument, text: string): PDFFont {
    const face = isWrittenFromTheRight(text) ? null : fontFor(text)
    if (!face) throw new Error(`${text} cannot be drawn`)
    const fonts = embedded.get(document) ?? new Map<Buffer, PDFFont>()
    embedded.set(document, fonts)
    const font = fonts.get(face) ?? embedFieldFont(document, face)
    fonts.set(face, font)
    return font
  }

  function standardFont(document: PDFDocument, name: StandardFonts): PDFFont {
    const fonts = standard.get(document) ?? new Map<StandardFonts, PDFFont>()
    standard.set(document, fonts)
    const font = fonts.get(name) ?? document.embedStandardFont(name)
    fonts.set(name, font)
    return font
  }

  for (const { prototype } of LETTER_FIELDS) {
    const kind = prototype as unknown as { updateWidgetAppearance: DrawWidget }
    const draw = kind.updateWidgetAppearance
    kind.updateWidgetAppearance = function (widget, font, provider) {
      drawn.add(this.doc)
      const shown = shownIn(this)
      const options = this instanceof PDFOptionList ? this.getOptions().map(lettersDrawnFor) : []
      const text = (this instanceof PDFOptionList ? options : shown).join('\n')
      const name = fontOfForm(this, widget)
      const given = name && name !== font.name ? standardFont(this.doc, name) : font
      const canGiven = canDraw(given, text)
      const own = canGiven ? given : embeddedFont(this.doc, text)
      keepingFontOfField(this, widget, font.name, () => {
        const isFitted = !canGiven && this instanceof PDFTextField && this.isMultiline()
        const fit = isFitted ? fitted(this, widget, own, text) : undefined
        if (fit) widget.setDefaultAppearance(fit.appearance)
        const asShown = Object.create(this, {
          getText: { value: () => fit?.text ?? text },
          getSelected: { value: () => shown },
          getOptions: { value: () => options },
          isSorted: { value: () => false },
          isMultiline: { value: () => fit?.isMultiline ?? (this as PDFTextField).isMultiline() },
        }) as LetterField
        const spaced = Object.create(own, {
          ...(fit?.isMultiline && { heightAtSize: { value: () => fit.heightOfLetters } }),
          ...(this instanceof PDFOptionList && { widthOfTextAtSize: { value: () => 0 } }),
        }) as PDFFont
        draw.call(asShown, widget, spaced, provider)
      })
    }
  }

  const { flush } = PDFDocument.prototype
  PDFDocument.prototype.flush = async function () {
    if (drawn.has(this)) drawAllInsteadOfAsking(this)
    drawn.delete(this)
    throwIfUnwritable()
    return flush.call(this)
  }
}
