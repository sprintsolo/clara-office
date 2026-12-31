import {
  PDFBool,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFTextField,
  type PDFField,
  type PDFFont,
  type PDFWidgetAnnotation,
} from 'pdf-lib'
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

/** What Acrobat gives a field of several lines whose size is automatic. */
const LARGEST_AUTOMATIC_SIZE = 12
const SMALLEST_SIZE = 4
const LINE_HEIGHT = 1.2

function textIn(field: LetterField): string {
  if (field instanceof PDFTextField) return field.getText() ?? ''
  return (field instanceof PDFDropdown ? field.getSelected() : field.getOptions()).join('\n')
}

function canDraw(font: PDFFont, text: string): boolean {
  const characters = new Set(font.getCharacterSet())
  return [...text].every((each) => /\s/.test(each) || characters.has(each.codePointAt(0)!))
}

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
 * pdf-lib breaks lines at spaces alone, lets text of an automatic size grow wider than its field, and puts the first of
 * several lines so low that a field with room for one line cuts its letters off.
 */
function fitted(field: PDFTextField, widget: PDFWidgetAnnotation, font: PDFFont) {
  const text = textIn(field)
  const rectangle = widget.getRectangle()
  const isOnItsSide = (widget.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 !== 0
  const edge = 2 * ((widget.getBorderStyle()?.getWidth() ?? 0) + 1)
  const width = (isOnItsSide ? rectangle.height : rectangle.width) - edge
  const height = (isOnItsSide ? rectangle.width : rectangle.height) - edge
  const linesAt = (size: number) => wrap(text, (line) => font.widthOfTextAtSize(line, size) < width)

  const appearance = widget.getDefaultAppearance() ?? field.acroField.getDefaultAppearance() ?? ''
  const given = fontSizeIn(appearance)
  if (given) {
    const isMultiline = height >= 2 * given * LINE_HEIGHT
    return { text: isMultiline ? linesAt(given).join('\n') : text, appearance, isMultiline }
  }
  const belowLine = (size: number) =>
    font.heightAtSize(size) - font.heightAtSize(size, { descender: false })
  let size = LARGEST_AUTOMATIC_SIZE
  while (
    size > SMALLEST_SIZE &&
    linesAt(size).length * font.heightAtSize(size) * LINE_HEIGHT + belowLine(size) > height
  )
    size -= 0.5
  return {
    text: linesAt(size).join('\n'),
    appearance: `${appearance} /F ${size} Tf`,
    isMultiline: true,
  }
}

/**
 * pdf-lib makes the font and the size that it draws with those of the field. Another program that edits the field does
 * not find that font, or finds no more than the letters drawn here, and the next value is drawn in a size that fitted
 * this one.
 */
function keepingFontOfField(
  field: LetterField,
  widget: PDFWidgetAnnotation,
  fontOfNewField: string,
  draw: () => void,
): void {
  const holders = [widget, field.acroField]
  const before = holders.map((holder) => holder.getDefaultAppearance() ?? '')
  const isNew = before.every((appearance) => !hasFont(appearance))
  draw()
  holders.forEach((holder, index) => {
    const own = isNew
      ? holder.getDefaultAppearance()?.replace(/\/\S+ [\d.]+ Tf/, `/${fontOfNewField} 0 Tf`)
      : before[index]
    if (own) holder.setDefaultAppearance(own)
    else holder.dict.delete(DEFAULT_APPEARANCE)
  })
}

/** Whether the file shows the field. One that cannot be drawn again shows what it did, unless its value is a new one. */
function drawnAgain(field: PDFField, font: PDFFont): boolean {
  try {
    if (LETTER_FIELDS.some((kind) => field instanceof kind)) field.defaultUpdateAppearances(font)
  } catch (error) {
    console.warn(error)
  }
  return !field.needsAppearancesUpdate()
}

/** A program that finds the flag draws each field with a font of its own, and the letters which that lacks are gone. */
function drawAllInsteadOfAsking(document: PDFDocument): void {
  const form = document.getForm()
  if (form.acroForm.dict.lookup(NEEDS_APPEARANCES) !== PDFBool.True) return
  const isShown = form.getFields().map((field) => drawnAgain(field, form.getDefaultFont()))
  if (isShown.every(Boolean)) form.acroForm.dict.delete(NEEDS_APPEARANCES)
}

/**
 * GenOffice draws the letters of a form with pdf-lib, which has a font for western letters alone. With this, a value of
 * other letters is drawn with the font that `fontFor` gives, and a document whose fields were drawn asks no other
 * program to draw them again.
 *
 * `beforeWriting` is called with every document that is about to be written, and may throw to stop that.
 */
export function drawFieldsWithFonts(
  fontFor: (text: string) => Buffer | null,
  beforeWriting: () => void,
): void {
  const drawn = new WeakSet<PDFDocument>()
  const embedded = new WeakMap<PDFDocument, Map<Buffer, PDFFont>>()

  function embeddedFont(document: PDFDocument, text: string): PDFFont {
    const face = fontFor(text)
    if (!face) throw new Error(`No font has all the letters of ${text}`)
    const fonts = embedded.get(document) ?? new Map<Buffer, PDFFont>()
    embedded.set(document, fonts)
    const font = fonts.get(face) ?? embedFieldFont(document, face)
    fonts.set(face, font)
    return font
  }

  for (const { prototype } of LETTER_FIELDS) {
    const kind = prototype as unknown as { updateWidgetAppearance: DrawWidget }
    const draw = kind.updateWidgetAppearance
    kind.updateWidgetAppearance = function (widget, font, provider) {
      drawn.add(this.doc)
      const text = textIn(this)
      const own = canDraw(font, text) ? font : embeddedFont(this.doc, text)
      keepingFontOfField(this, widget, font.name, () => {
        if (own === font || !(this instanceof PDFTextField) || !this.isMultiline())
          return draw.call(this, widget, own, provider)
        const { text: lines, appearance, isMultiline } = fitted(this, widget, own)
        widget.setDefaultAppearance(appearance)
        const shown = Object.create(this, {
          getText: { value: () => lines },
          isMultiline: { value: () => isMultiline },
        }) as PDFTextField
        draw.call(shown, widget, own, provider)
      })
    }
  }

  const { flush } = PDFDocument.prototype
  PDFDocument.prototype.flush = async function () {
    if (drawn.has(this)) drawAllInsteadOfAsking(this)
    beforeWriting()
    return flush.call(this)
  }
}
