import { PDFArray, PDFDict, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { at, dictAt, dictOf, dictsIn, name } from '../compose/objects'
import { dropActions } from '../compose/destinations'
import { LeftoverError, type RedactedPlace } from './area'
import { drop, dropComments } from './drop'
import { annotationsOf, knownPlacesIn, nameOfFile, type Annotation } from './file-places'
import { textsOfFile } from './file-texts'
import type { Finder } from './finder'
import { kindOfStream, placesIn } from './said'
import type { Changed } from './scrub'
import { unpackedIfPossible } from './text-bytes'

type Attached = {
  holder: PDFDict | PDFStream
  files: PDFStream[]
  place?: RedactedPlace
  comment?: Annotation
}

const NOT_ITS_OWN = new Set(
  ['P', 'Parent', 'Popup', 'IRT', 'Dest', 'AP', 'OC', 'Kids', 'StructParent'].map(name),
)

function* objectsOf(annotation: PDFDict): Generator<PDFObject> {
  const seen = new Set<PDFObject>()
  const left: PDFObject[] = [annotation]
  while (left.length > 0) {
    const next = left.pop()!
    if (seen.has(next)) continue
    seen.add(next)
    yield next
    const dict = dictOf(next)
    const parts = dict
      ? dict.keys().flatMap((key) => (NOT_ITS_OWN.has(key) ? [] : dict.lookup(key)))
      : next instanceof PDFArray
        ? next.asArray().map((_, index) => next.lookup(index))
        : []
    for (const part of parts) if (part && at(dictOf(part), 'Type') !== name('Page')) left.push(part)
  }
}

function attachedTo(document: PDFDocument): Attached[] {
  const holders = new Map<PDFDict, PDFDict>()
  for (const dict of dictsIn(document)) {
    const files = dictAt(dict, 'EF')
    if (files) holders.set(files, dict)
  }
  const found = new Map<PDFDict | PDFStream, Attached>()
  for (const place of placesIn(document)) {
    const { value, dict } = place
    if (!(value instanceof PDFStream) || kindOfStream(place, value) !== 'attached') continue
    const holder = holders.get(dict) ?? value
    const attached = found.get(holder) ?? { holder, files: [] }
    found.set(holder, attached)
    if (!attached.files.includes(value)) attached.files.push(value)
  }
  if (!found.size) return []
  const known = knownPlacesIn(document)
  for (const comment of annotationsOf(document))
    for (const object of objectsOf(comment.dict)) {
      const attached = found.get(object as PDFDict | PDFStream)
      if (attached) Object.assign(attached, { comment, place: known.get(comment.dict) })
    }
  for (const attached of found.values()) {
    const { holder } = attached
    const ofFile = holder instanceof PDFDict ? known.get(holder) : undefined
    attached.place = ofFile ?? attached.place ?? { attachment: nameOfFile(dictOf(holder)!) }
  }
  return [...found.values()]
}

type Verdict = 'has a word' | 'cannot be read' | 'clean'

async function look({ files }: Attached, finder: Finder): Promise<Verdict> {
  let isWhole = true
  for (const file of files) {
    const bytes = unpackedIfPossible(file)
    const said = bytes ? await textsOfFile(bytes) : { texts: [], isWhole: false }
    if (said.texts.some((text) => finder.isIn(text))) return 'has a word'
    isWhole &&= said.isWhole
  }
  return isWhole ? 'clean' : 'cannot be read'
}

export async function lookIntoFiles(document: PDFDocument, finder: Finder) {
  const looked: { attached: Attached; verdict: Verdict }[] = []
  for (const attached of attachedTo(document))
    looked.push({ attached, verdict: await look(attached, finder) })
  return looked
}

function dropFiles(document: PDFDocument, files: readonly Attached[]): void {
  const holders = new Set<PDFObject>(files.map(({ holder }) => holder))
  const refs = document.context.enumerateIndirectObjects()
  const written = refs.flatMap(([ref, object]) => (holders.has(object) ? ref : []))
  dropActions(document, (action) =>
    action.keys().some((key) => key !== name('Next') && holders.has(action.lookup(key)!)),
  )
  const alone = files.flatMap(({ comment }) =>
    comment && !comment.dict.has(name('A')) && !comment.dict.has(name('FT')) ? comment.written : [],
  )
  drop(document, [...holders, ...written])
  dropComments(document, alone)
}

export async function cleanFiles(
  document: PDFDocument,
  finder: Finder,
  unreadableFiles: 'refuse' | 'drop' | 'keep',
): Promise<Changed[]> {
  const looked = await lookIntoFiles(document, finder)
  const of = (wanted: Verdict) =>
    looked.flatMap(({ attached, verdict }) => (verdict === wanted ? attached : []))
  const unreadable = of('cannot be read')
  if (unreadable.length && unreadableFiles === 'refuse')
    throw new LeftoverError(
      'What was removed can also be in attached files that cannot be read',
      unreadable.flatMap(({ place }) => place ?? []),
    )
  const dropped = [...of('has a word'), ...(unreadableFiles === 'drop' ? unreadable : [])]
  if (dropped.length) dropFiles(document, dropped)
  return dropped.map(({ place }) => ({ before: place!, after: null }))
}
