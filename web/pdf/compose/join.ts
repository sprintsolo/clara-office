import type { PDFObject } from 'pdf-lib'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { addAttachments } from './attachments'
import {
  completeAddresses,
  dropActions,
  renameDestinations,
  writeDestinations,
} from './destinations'
import { actsOnTheForm, addForm, asksForNewLooks, formOf, hasLooks, separateForm } from './form'
import { addLayers } from './layers'
import { moveObjects } from './move'
import { cutReferencesTo, dictAt, name } from './objects'
import { withoutPages, writeOutline } from './outline'
import { dropArticles } from './reduce'
import type { Source } from './source'
import { forgetTags } from './tags'

export type NewNames = readonly { before: string; after: string }[]
type Rename = (what: 'field' | 'attachment' | 'destination', names: NewNames) => void

const TAKEN_OVER = ['AcroForm', 'AF', 'Dests', 'Names', 'OCProperties', 'Outlines', 'Pages'].map(
  name,
)

/** Puts a file into another one, beside its pages. Gives back what each object is called there. */
export function join(
  base: Source,
  added: Source,
  rename: Rename,
): <Entry extends PDFObject>(entry: Entry) => Entry {
  const { document, destinations, gone, lose } = added
  const { catalog } = document
  const { named } = base.destinations

  dropArticles(added)
  completeAddresses(document)
  if (forgetTags(document)) lose('tags')
  const names = dictAt(catalog, 'Names')
  const hasOwnScripts = names?.has(name('JavaScript')) || catalog.has(name('AA'))
  if (dropActions(document, actsOnTheForm).size || hasOwnScripts) lose('scripts')
  if (names?.has(name('Templates'))) lose('templates')
  if (catalog.has(name('PieceInfo'))) lose('applicationData')
  if (catalog.has(name('OutputIntents'))) lose('colorProfile')
  rename('field', separateForm(document, base.document))
  rename(
    'destination',
    renameDestinations(document, destinations, (key) => named.has(key)),
  )
  writeDestinations(document, destinations.named)
  writeOutline(document, withoutPages(added.bookmarks, gone))
  for (const key of catalog.keys()) if (!TAKEN_OVER.includes(key)) catalog.delete(key)
  cutReferencesTo(document, gone)
  dropWhatNothingRefersTo(document)

  const [form, addedForm] = [formOf(base.document), formOf(document)]
  if (asksForNewLooks(form) && hasLooks(addedForm)) lose('looksOfFields')
  if (hasLooks(form) && asksForNewLooks(addedForm)) base.lose('looksOfFields')

  const moved = moveObjects(document, base.document)
  for (const [key, each] of destinations.named)
    named.set(key, { ...each, value: moved(each.value) })
  const more = moved(catalog)
  addForm(base.document, dictAt(more, 'AcroForm'))
  rename('attachment', addAttachments(base.document, more))
  addLayers(base.document, dictAt(more, 'OCProperties'))
  return moved
}
