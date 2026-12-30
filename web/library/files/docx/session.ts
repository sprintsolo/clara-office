import {
  applyDocOps,
  closeDocument,
  openDocument,
  saveDocument,
  type OpenDocument,
} from '../../../../packages/cli/src/formats/docx'
import { BLANK_ORDERED_NUM_ID } from '../../../../packages/docx-engine/src/blank'
import { saveDocx } from '../../../../packages/docx-engine/src/patch'
import type { Change, Edit } from '../contract'
import { EditFailure, type NameOf, type Problem } from '../editing'
import { ownOrInheritedPart, problemOf, type Saved } from './check'
import { PICTURES, ruleOf, type EditRule } from './edits'
import { isSame, partsOf, textOf } from './parts'
import { Places } from './places'

const MOVE_MARK = /^<w:move(?:From|To)Range(?:Start|End)\b[^>]*\/>$/
const makesList = ({ op, html }: Edit) => op === 'setList' || /<[ou]l\b/i.test(`${html ?? ''}`)

/** A list needs its definition in the file, and GenOffice takes the one of a blank document for given. */
async function openWithLists(source: Uint8Array, edits: readonly Edit[]): Promise<OpenDocument> {
  const { mods, parsed, ...rest } = await openDocument(source)
  const kinds = (['bullet', 'ordered'] as const).filter(
    (kind) => mods.protocol.findNumId(parsed.blocks, kind) === null,
  )
  if (!kinds.length || !edits.some(makesList)) return { ...rest, mods, parsed }
  const last = Math.max(Number(BLANK_ORDERED_NUM_ID), ...[...parsed.numbering.keys()].map(Number))
  const newDefs = kinds.map((kind, at) => ({ kind, numId: `${last + at + 1}` }))
  const blocks = parsed.blocks.flatMap(({ docxIndex, hidden }) =>
    hidden || docxIndex === null ? [] : [{ kind: 'original' as const, docxIndex }],
  )
  const prepared = await openDocument(await saveDocx(parsed, blocks, { numbering: { newDefs } }))
  closeDocument({ ...rest, mods, parsed })
  for (const { kind, numId } of newDefs) prepared.numIds[kind] = numId
  return prepared
}

export const openSaved = async (bytes: Uint8Array): Promise<Saved> => ({
  doc: await openDocument(bytes),
  parts: await partsOf(bytes),
})

export class Session {
  readonly places: Places
  private saved?: Saved
  private readonly edits: Edit[] = []
  private readonly rules: EditRule[] = []

  private constructor(
    readonly source: Uint8Array,
    readonly doc: OpenDocument,
    nameOf: NameOf,
  ) {
    this.places = new Places(doc, nameOf)
  }
  static open = async (source: Uint8Array, nameOf: NameOf, edits: readonly Edit[]) =>
    new Session(source, await openWithLists(source, edits), nameOf)

  get isEdited(): boolean {
    return this.edits.length > 0
  }

  async apply(edit: Edit, index: number, passed: readonly Edit[]): Promise<void> {
    const { doc, places } = this
    const rule = ruleOf(edit)!
    this.edits[index] = edit
    this.rules[index] = { ...rule, deletes: rule.deletes?.(edit) ? rule.deletes : undefined }
    let nothing: string | undefined
    let isDone = false
    for (const each of passed) {
      for (const op of places.resolve(structuredClone(each), rule, index)) {
        doc.mods.tools.markDocSeen(doc.editor)
        const { failures } = await applyDocOps(doc, [op], {
          ctx: { cwd: '/', env: {} } as never,
          mode: 'stop_on_error',
        })
        if (failures.length) throw new EditFailure('apply', index, failures[0]!.error)
        const problem = places.follow(op, rule, edit, index)
        if (problem) throw new EditFailure('apply', index, problem)
      }
      nothing = places.whyNothingChanged(edit)
      isDone ||= !nothing
    }
    if (nothing && !isDone) throw new EditFailure('apply', index, nothing)
    if (edit.as !== undefined) places.name(edit.as, rule)
  }

  async save(): Promise<Uint8Array> {
    const bytes = await saveDocument(this.doc)
    this.places.followSave()
    return bytes
  }

  async check(bytes: Uint8Array): Promise<Problem | Change[]> {
    const { doc: edited, places, edits, rules } = this
    const saved = (this.saved = await openSaved(bytes))
    const source = await partsOf(this.source)
    const text = textOf(saved.parts, saved.parts.main)!
    places.dropWhat((xml) => MOVE_MARK.test(xml) && !text.includes(xml))
    const problem = problemOf({ edited, source, saved, places, edits, rules })
    if (problem) return problem
    const written = [...saved.parts.bytes].flatMap(([part, bytes]) =>
      PICTURES.test(part) || isSame(bytes, source.bytes.get(part)) ? [] : [part],
    )
    return places.changes(
      rules,
      written,
      (header, section) => ownOrInheritedPart(saved, header, section),
      (part) => source.bytes.has(part),
    )
  }

  read = async (): Promise<Saved> =>
    this.saved ?? { doc: this.doc, parts: await partsOf(this.source) }

  close(): void {
    closeDocument(this.doc)
    if (this.saved) closeDocument(this.saved.doc)
  }
}
