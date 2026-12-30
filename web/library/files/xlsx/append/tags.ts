import { escapeXmlAttr, escapeXmlText } from '../../../../../packages/pptx-engine/src/xml-utils'
import { decoded } from '../package'

const attributes = new Map<string, RegExp>()
function attributeOf(name: string): RegExp {
  const known = attributes.get(name)
  if (known) return known
  const own = new RegExp(`^((?:"[^"]*"|'[^']*'|[^"'])*?)\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
  attributes.set(name, own)
  return own
}

export class Tag {
  constructor(
    readonly name: string,
    public inside: string,
    public text: string | undefined,
  ) {}

  get(attribute: string): string | undefined {
    const [, , double, single] = attributeOf(attribute).exec(this.inside) ?? []
    const raw = double ?? single
    return raw === undefined ? undefined : decoded(raw)
  }
  set(attribute: string, value: string | number | undefined): void {
    const own = value === undefined ? '' : ` ${attribute}="${escapeXmlAttr(String(value))}"`
    const pattern = attributeOf(attribute)
    if (pattern.test(this.inside))
      this.inside = this.inside.replace(pattern, (_, before) => before + own)
    else this.inside = own + this.inside
  }
  change(attribute: string, to: (value: string) => string | number): void {
    const value = this.get(attribute)
    if (value === undefined) return
    const next = String(to(value))
    if (next !== value) this.set(attribute, next)
  }
}

export type Changes = Readonly<Record<string, (tag: Tag) => void>>

export function rewritten(xml: string, changes: Changes): string {
  const names = Object.keys(changes).join('|')
  if (!names) return xml
  const tags = new RegExp(
    `<((?:[\\w.-]+:)?(${names}))(?=[\\s/>])((?:"[^"]*"|'[^']*'|[^"'>])*?)(\\/?)>(?:([^<]*)(?=<\\/))?`,
    'g',
  )
  return xml.replace(
    tags,
    (whole, full: string, name: string, inside: string, end: string, raw: string | undefined) => {
      const text = end || raw === undefined ? undefined : decoded(raw)
      const tag = new Tag(name, inside, text)
      changes[name]!(tag)
      if (tag.inside === inside && tag.text === text) return whole
      const own = tag.text === text ? (raw ?? '') : escapeXmlText(tag.text ?? '')
      return `<${full}${tag.inside}${end}>${own}`
    },
  )
}

export const elementsNamed = (name: string) =>
  new RegExp(`<((?:[\\w.-]+:)?${name})(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`, 'g')
