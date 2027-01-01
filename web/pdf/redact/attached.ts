import { PDFDict, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { dictAt, dictOf, dictsIn, name } from '../compose/objects'
import { dropActions } from '../compose/destinations'
import { LeftoverError, type RedactedPlace } from './area'
import { drop, dropComments } from './drop'
import { annotationsOf, knownPlacesIn, nameOfFile, ownersIn, type Annotation } from './file-places'
import { textsOfFile } from './file-texts'
import type { Finder } from './finder'
import { HOLD_FILES, kindOfStream, placesIn } from './said'
import type { Changed } from './scrub'
import { unpackedIfPossible } from './text-bytes'

type Attached = {
  holder: PDFDict | PDFStream
  files: PDFStream[]
  places: RedactedPlace[]
  comments: Annotation[]
}

function attachedTo(document: PDFDocument): Attached[] {
  const holders = new Map<PDFDict, PDFDict>()
  for (const dict of dictsIn(document)) {
    for (const key of HOLD_FILES) {
      const files = dictAt(dict, key)
      if (files) holders.set(files, dict)
    }
  }
  const found = new Map<PDFDict | PDFStream, Attached>()
  for (const place of placesIn(document)) {
    const { value, dict } = place
    if (!(value instanceof PDFStream) || kindOfStream(place, value) !== 'attached') continue
    const holder = holders.get(dict) ?? value
    const attached = found.get(holder) ?? { holder, files: [], places: [], comments: [] }
    found.set(holder, attached)
    if (!attached.files.includes(value)) attached.files.push(value)
  }
  if (!found.size) return []
  const known = knownPlacesIn(document)
  const owners = ownersIn(document, known)
  const commentOf = new Map(annotationsOf(document).map((comment) => [comment.dict, comment]))
  for (const attached of found.values()) {
    const ofFile = owners.get(dictOf(attached.holder)!) ?? []
    attached.comments = ofFile.flatMap((owner) => commentOf.get(owner) ?? [])
    attached.places = ofFile.map((owner) => known.get(owner)!)
    if (!ofFile.length) attached.places.push({ attachment: nameOfFile(dictOf(attached.holder)!) })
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
  const alone = files.flatMap(({ comments }) =>
    comments.flatMap(({ dict, written }) =>
      dict.has(name('A')) || dict.has(name('FT')) ? [] : written,
    ),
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
      unreadable.flatMap(({ places }) => places),
    )
  const dropped = [...of('has a word'), ...(unreadableFiles === 'drop' ? unreadable : [])]
  if (dropped.length) dropFiles(document, dropped)
  return dropped.flatMap(({ places }) => places.map((before) => ({ before, after: null })))
}
