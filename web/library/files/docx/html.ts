import { written } from '../rules'

const INLINE = 'strong b em i u s del strike a br span formula img'.split(' ')
const BLOCKS = 'h1 h2 h3 h4 h5 h6 p ul ol table pre blockquote formula'.split(' ')
/** What GenOffice reads inside each tag. It drops the rest, or keeps the words without the tag. */
const INSIDE: Readonly<Record<string, readonly string[]>> = {
  body: BLOCKS,
  ul: ['li', 'ul', 'ol'],
  ol: ['li', 'ul', 'ol'],
  li: [...INLINE, 'ul', 'ol'],
  table: ['thead', 'tbody', 'tr'],
  thead: ['tr'],
  tbody: ['tr'],
  tr: ['th', 'td'],
  th: ['br', 'p'],
  td: ['br', 'p'],
  pre: ['code'],
  code: [],
  formula: [],
}
const ATTRIBUTES: Readonly<Record<string, string>> = { a: 'href', img: 'src', span: 'data-tab' }
const HOLDS_NO_TEXT = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tr'])
const NEEDS_CONTENT = new Set(['p', 'pre', 'blockquote', 'formula', 'a'])
const MOST_LEVELS = 5
const PICTURE = /^doc:(\d+)\.(\d+)$/

export type PictureNow = (block: number, picture: number) => string

function problemInside(parent: Element, inCell = false): string | undefined {
  const name = parent.tagName.toLowerCase()
  const allowed = inCell && name === 'p' ? ['br'] : (INSIDE[name] ?? INLINE)
  if (NEEDS_CONTENT.has(name) && !parent.hasChildNodes()) return `an empty <${name}> makes nothing.`
  for (const node of parent.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (HOLDS_NO_TEXT.has(name) && node.textContent!.trim())
        return `the text ${written(node.textContent!.trim().slice(0, 80))} stands in a <${name}>, outside its items.`
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const child = node as Element
    const tag = child.tagName.toLowerCase()
    if (!allowed.includes(tag))
      return `<${tag}> in a <${name}> is not taken over. There, GenOffice reads ${allowed.map((each) => `<${each}>`).join(' ') || 'text only'}.`
    const known = ATTRIBUTES[tag]
    const other = [...child.attributes].find((attribute) => attribute.name !== known)
    if (other)
      return `"${other.name}" of <${tag}> is not taken over. Fonts, colours and paragraphs have edits of their own, such as setFont.`
    if (known && !child.getAttribute(known) && known !== 'data-tab')
      return `<${tag}> needs "${known}".`
    if (tag === 'span' && !child.hasAttribute('data-tab'))
      return 'a <span> without "data-tab" is not taken over.'
    const inside = problemInside(child, name === 'td' || name === 'th')
    if (inside) return inside
  }
}

export function settledHtml(html: string, pictureNow: PictureNow): string | { problem: string } {
  if (html.includes('```')) return { problem: '"html" takes no code fence: use <pre>.' }
  if (!/<[a-z][\s\S]*>/i.test(html))
    return /&(?:#\d+|#x[\da-f]+|\w+);/i.test(html)
      ? { problem: '"html" without a tag is taken as it stands, with its "&". Put it in a <p>.' }
      : html
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const problem = problemInside(body)
  if (problem) return { problem: `"html": ${problem}` }
  if (
    body.querySelector(
      Array(MOST_LEVELS + 1)
        .fill(':is(ul, ol)')
        .join(' '),
    )
  )
    return { problem: `"html": GenOffice has ${MOST_LEVELS} levels of a list.` }
  const pictures = [...body.querySelectorAll('img')]
  for (const picture of pictures) {
    const [, block, index] = PICTURE.exec(picture.getAttribute('src')!) ?? []
    if (block === undefined)
      return {
        problem:
          '"html": <img> takes a picture of the file, as "doc:3.0" for the first one of block 3. A new one goes in with insert_picture.',
      }
    picture.setAttribute('src', pictureNow(Number(block), Number(index)))
  }
  return pictures.length ? body.innerHTML : html
}
