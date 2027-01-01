import type { TextEditInput } from '../../apps/pdf/src/shared/ipc'

/** A new text that the page shows as a save writes it. GenOffice takes the old one off the page, and lays its own picture of the new one over it. */
export type TextAsSaved = TextEditInput & { isAsSaved: true }
export const isAsSaved = (edit: TextEditInput): edit is TextAsSaved => 'isAsSaved' in edit

/** An edit that is checked together with those that are saved with it. */
export type EditBesideOthers = TextEditInput & { others?: TextEditInput[] }
