import { SaxesParser } from 'saxes'

export type Element = {
  /** Without its prefix, as programs differ in the ones that they write. */
  name: string
  attributes: Readonly<Record<string, string>>
  inside: (Element | string)[]
}

const RELATIONSHIPS = /\/officeDocument(?:\/2006)?\/relationships$/

/** `take` gets each element with its name as soon as it ends, and the tree does not keep it. */
export function elementOf(
  xml: string,
  take: Partial<Record<string, (element: Element) => void>> = {},
) {
  const parser = new SaxesParser({ xmlns: true, position: false })
  const top: Element = { name: '', attributes: {}, inside: [] }
  const open = [top]
  parser.on('opentag', ({ local, attributes }) => {
    const element: Element = {
      name: local,
      attributes: Object.fromEntries(
        Object.values(attributes).map(({ prefix, local, uri, value }) => [
          RELATIONSHIPS.test(uri) ? `r:${local}` : prefix === 'xmlns' ? `xmlns:${local}` : local,
          value,
        ]),
      ),
      inside: [],
    }
    if (!take[local]) open.at(-1)!.inside.push(element)
    open.push(element)
  })
  const addText = (text: string) => void open.at(-1)!.inside.push(text)
  parser.on('text', addText)
  parser.on('cdata', addText)
  parser.on('closetag', ({ local }) => {
    const element = open.pop()!
    take[local]?.(element)
  })
  parser.write(xml).close()
  return top.inside.find((each) => typeof each !== 'string')!
}

export const elementsIn = ({ inside }: Element): Element[] =>
  inside.filter((each) => typeof each !== 'string')
export const childOf = (element: Element, name: string) =>
  elementsIn(element).find((each) => each.name === name)
export const childrenOf = (element: Element, name: string) =>
  elementsIn(element).filter((each) => each.name === name)
export const allIn = (element: Element, names: ReadonlySet<string>): Element[] =>
  elementsIn(element).flatMap((each) => (names.has(each.name) ? each : allIn(each, names)))
export const textOf = (element: Element | undefined): string =>
  element?.inside.map((each) => (typeof each === 'string' ? each : textOf(each))).join('') ?? ''
