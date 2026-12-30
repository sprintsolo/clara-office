import { resolveTarget } from '../../../packages/pptx-engine/src/zip'

type Relationship = { id: string; target: string; targetMode?: string | null }
type Parts = {
  names: Iterable<string>
  has(name: string): boolean
  textOf(name: string): string | null | undefined
  linksOf(name: string): ReadonlyMap<string, Relationship>
}
export type Link = { part: string; id: string }

const IDS = /\br:(?:id|embed|link|pict|dm|lo|qs|cs)="([^"]+)"/g

export function partOf(
  from: string,
  { target, targetMode }: Omit<Relationship, 'id'>,
): string | undefined {
  const [path] = target.split('#')
  return targetMode === 'External' || !path ? undefined : resolveTarget(from, path)
}

export function brokenLinks(
  { names, has, textOf, linksOf }: Parts,
  withReferences: Pick<RegExp, 'test'>,
): Link[] {
  const broken: Link[] = []
  for (const name of names) {
    const [, folder, file] = /^(.*?)_rels\/([^/]+)\.rels$/.exec(name) ?? []
    if (folder === undefined || !file) continue
    const part = folder + file
    const links = linksOf(part)
    for (const link of links.values()) {
      const path = partOf(part, link)
      if (path && !has(path)) broken.push({ part, id: link.id })
    }
    if (!withReferences.test(part)) continue
    for (const [, id] of textOf(part)?.matchAll(IDS) ?? [])
      if (!links.has(id!)) broken.push({ part, id: id! })
  }
  return broken
}

export function newlyBroken(
  before: readonly Link[],
  after: readonly Link[],
): { part: string; reason: string } | undefined {
  const link = after.find(
    ({ part, id }) => !before.some((known) => known.part === part && known.id === id),
  )
  if (!link) return
  const { part, id } = link
  return { part, reason: `${part} refers to something that is not in the new file (${id}).` }
}
