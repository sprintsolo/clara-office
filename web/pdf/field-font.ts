import { createHash } from 'node:crypto'
import { CustomFontEmbedder, PDFDict, PDFFont, PDFName } from 'pdf-lib'
import type { PDFContext, PDFDocument, PDFRef } from 'pdf-lib'
import { mappedGlyph, tableOffset } from '../../apps/pdf/src/main/font-cmap'
import { familyName } from '../../apps/pdf/src/main/font-instance'
import { subsetTtf } from '../../apps/pdf/src/main/font-subset'

type FontProgram = CustomFontEmbedder['font']
type Glyph = ReturnType<FontProgram['glyphForCodePoint']>

/** Reads the tables of TrueType, whose offsets are those of its specification. */
function measuresOf(face: Buffer) {
  const [head, os2, hhea, hmtx] = ['head', 'OS/2', 'hhea', 'hmtx'].map((tag) =>
    tableOffset(face, tag),
  ) as [number, number, number, number]
  const scale = 1000 / face.readUInt16BE(head + 18)
  const at = (offset: number) => face.readInt16BE(offset) * scale
  const lastWidth = face.readUInt16BE(hhea + 34) - 1
  return {
    ascent: at(os2 + 68),
    descent: at(os2 + 70),
    bbox: { minX: at(head + 36), minY: at(head + 38), maxX: at(head + 40), maxY: at(head + 42) },
    widthOf: (glyph: number) => face.readUInt16BE(hmtx + 4 * Math.min(glyph, lastWidth)) * scale,
  }
}

/** pdf-lib embeds a font through fontkit. This numbers the characters as they are drawn, and embeds only their glyphs. */
class FieldFontEmbedder extends CustomFontEmbedder {
  private readonly glyphs: Map<number, Glyph>

  constructor(private readonly face: Buffer) {
    const name = familyName(face)?.replaceAll(' ', '') ?? 'Font'
    const glyphs = new Map<number, Glyph>()
    const { widthOf, ...measures } = measuresOf(face)
    const glyphForCodePoint = (character: number) => {
      const known = glyphs.get(character)
      if (known) return known
      const glyph = mappedGlyph(face, character)
      if (!glyph) throw new Error(`${name} has no ${String.fromCodePoint(character)}`)
      const drawn = { id: glyphs.size + 1, codePoints: [character], advanceWidth: widthOf(glyph) }
      glyphs.set(character, drawn as unknown as Glyph)
      return drawn as unknown as Glyph
    }
    super(
      {
        postscriptName: name,
        unitsPerEm: 1000,
        ...measures,
        capHeight: measures.ascent,
        xHeight: 0,
        italicAngle: 0,
        cff: false,
        post: { isFixedPitch: 0 },
        head: { macStyle: { italic: false } },
        get characterSet() {
          return [...glyphs.keys()]
        },
        glyphForCodePoint,
        layout: (text: string) => ({
          glyphs: [...text].map((character) => glyphForCodePoint(character.codePointAt(0)!)),
        }),
      } as unknown as FontProgram,
      face,
    )
    this.glyphs = glyphs
  }

  override embedIntoContext(context: PDFContext, ref?: PDFRef): Promise<PDFRef> {
    this.glyphCache.invalidate()
    this.baseFontName = `${this.subsetTag()}+${this.fontName}`
    return this.embedFontDict(context, ref)
  }

  protected override async embedCIDFontDict(context: PDFContext): Promise<PDFRef> {
    const ref = await super.embedCIDFontDict(context)
    const subset = await this.serializeFont()
    const glyphOfCode = Buffer.alloc(2 * (this.glyphs.size + 1))
    for (const [character, { id }] of this.glyphs)
      glyphOfCode.writeUInt16BE(mappedGlyph(subset, character), 2 * id)
    context
      .lookup(ref, PDFDict)
      .set(PDFName.of('CIDToGIDMap'), context.register(context.flateStream(glyphOfCode)))
    return ref
  }

  protected override serializeFont(): Promise<Buffer> {
    return subsetTtf(this.face, this.letters)
  }

  private get letters(): string {
    return String.fromCodePoint(...this.glyphs.keys())
  }

  /** Programs join fonts that have one name, so PDF asks for a name of six letters for each set of glyphs. */
  private subsetTag(): string {
    const digest = createHash('sha256').update(this.letters).digest()
    return String.fromCharCode(...digest.subarray(0, 6).map((byte) => 65 + (byte % 26)))
  }
}

export function embedFieldFont(document: PDFDocument, face: Buffer): PDFFont {
  const font = PDFFont.of(document.context.nextRef(), document, new FieldFontEmbedder(face))
  ;(document as unknown as { fonts: PDFFont[] }).fonts.push(font)
  return font
}
