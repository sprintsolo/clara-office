import { CannotAppend } from '../../append/refusal'
import { withLast, type First, type Second } from './files'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  nameOf,
  parse,
  root,
  valueOf,
  write,
  type XNode,
} from './xml'

const divisionsOf = (settings: XNode[] | undefined) =>
  childrenOf(child(settings && root(settings), 'w:divs') ?? {}).filter(
    (node) => nameOf(node) === 'w:div',
  )
const idsOf = (division: XNode) => all([division], 'w:div').map((each) => attrsOf(each)['w:id'])

/** Text from a web page has the margins and borders of a division, which stands in the settings for the web. */
export function joinDivisions(first: First, second: Second): void {
  const texts = [
    ...second.stories.map((story) => second.tree(story)),
    second.treeOf('styles') ?? [],
  ]
  const used = new Set(texts.flatMap((text) => all(text, 'w:divId').map(valueOf)))
  const theirs = divisionsOf(second.treeOf('webSettings')).filter((division) =>
    idsOf(division).some((id) => used.has(id)),
  )
  if (!theirs.length) return
  const ours = divisionsOf(parse(first.textOf('webSettings') || '<w:webSettings/>'))
  const known = new Set(ours.map((division) => write([division])))
  const taken = new Set(ours.flatMap(idsOf))
  const added = theirs.filter((division) => !known.has(write([division])))
  if (added.flatMap(idsOf).some((id) => taken.has(id)))
    throw new CannotAppend(
      'a part of a web page in it has the number of another one in the first file.',
    )
  if (!added.length) return
  first.change(first.ensure('webSettings', second, 'w:webSettings'), (xml) => {
    if (/<w:divs[\s/>]/.test(xml)) return withLast(xml, 'w:divs', write(added))
    const at = xml.search(/<w:(?!webSettings\b)\w+/)
    const divisions = `<w:divs>${write(added)}</w:divs>`
    return at < 0
      ? withLast(xml, 'w:webSettings', divisions)
      : xml.slice(0, at) + divisions + xml.slice(at)
  })
}
