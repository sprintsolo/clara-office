import type { PackageArchive } from '../../../../../packages/pptx-engine/src/zip'
import { endingOf } from '../../append/parts'
import { partOf } from '../../links'

type Archive = PackageArchive

const AFTER_LISTS =
  /<p:(?:custShowLst|photoAlbum|custDataLst|kinsoku|defaultTextStyle|modifyVerifier|extLst)\b|<\/p:presentation>/

/** Puts the list of fonts or of custom shows after the sizes. What stands before those can have an extLst of its own. */
export function withList(presentation: string, list: string): string {
  const from = Math.max(0, presentation.search(/<p:(?:sldSz|notesSz)\b/))
  const [before, rest] = [presentation.slice(0, from), presentation.slice(from)]
  return before + rest.replace(AFTER_LISTS, (next) => list + next)
}

export function sameParts(
  here: { archive: Archive; part: string },
  there: { archive: Archive; part: string; textOf: (part: string) => string },
): ReadonlyMap<string, string> | undefined {
  const pairs = new Map<string, string>()
  const waiting: [string, string][] = [[there.part, here.part]]
  for (let pair = waiting.pop(); pair; pair = waiting.pop()) {
    const [theirs, ours] = pair
    if (pairs.has(theirs)) {
      if (pairs.get(theirs) !== ours) return
      continue
    }
    pairs.set(theirs, ours)
    if (!sameContent(here.archive, ours, there, theirs)) return
    const [a, b] = [here.archive.readRels(ours), there.archive.readRels(theirs)]
    if (a.size !== b.size) return
    for (const link of b.values()) {
      const other = a.get(link.id)
      if (other?.type !== link.type || other.targetMode !== link.targetMode) return
      if (link.type.endsWith('/slide')) return
      const [target, otherTarget] = [partOf(theirs, link), partOf(ours, other)]
      if (target && otherTarget) waiting.push([target, otherTarget])
      else if (link.target !== other.target) return
    }
  }
  return pairs
}

function sameContent(
  archive: Archive,
  ours: string,
  there: { archive: Archive; textOf: (part: string) => string },
  theirs: string,
): boolean {
  const [a, b] = [archive.readBytes(ours), there.archive.readBytes(theirs)]
  if (!a || !b || endingOf(ours) !== endingOf(theirs)) return false
  return endingOf(ours) === 'xml'
    ? withoutNumbers(archive.readText(ours)!) === withoutNumbers(there.textOf(theirs))
    : Buffer.compare(a, b) === 0
}
/** The numbers of layouts are of the file, not of the look. */
const withoutNumbers = (xml: string) => xml.replace(/(<p:sldLayoutId\b[^>]*?\sid=")\d+"/g, '$1"')
