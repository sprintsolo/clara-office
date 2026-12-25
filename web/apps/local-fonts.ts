/** Finds a font by a name that the browser does not know, in the fonts the user let the page read. */
import { CJK_FAMILY_ALIASES } from '@genoffice/i18n'
import { familyNamesIn } from './font-names'

export interface LocalFont {
  family: string
  postscriptName: string
  style: string
  blob(): Promise<Blob>
}
const browser = window as { queryLocalFonts?: () => Promise<readonly LocalFont[]> }
const query = browser.queryLocalFonts?.bind(window)

const permission = query
  ? navigator.permissions.query({ name: 'local-fonts' as PermissionName })
  : undefined

let listed: Promise<Map<string, LocalFont[]>> | undefined
async function listFonts(): Promise<Map<string, LocalFont[]>> {
  const byFamily = new Map<string, LocalFont[]>()
  for (const font of await query!())
    byFamily.set(font.family, [...(byFamily.get(font.family) ?? []), font])
  return byFamily
}

/** Reading every font of a Mac takes 2 s, so the names are kept until the fonts change. */
const KEPT_NAMES = 'clara-office:font-names'
let read: Promise<Map<string, string>> | undefined
async function readNames(fonts: Map<string, LocalFont[]>): Promise<Map<string, string>> {
  const families = [...fonts.keys()].join('\n')
  const kept = JSON.parse(localStorage.getItem(KEPT_NAMES) ?? 'null')
  if (kept?.families === families) return new Map(kept.names)
  const names = new Map<string, string>()
  for (const [family, [font]] of fonts) {
    const file = await (await font!.blob()).arrayBuffer()
    for (const name of familyNamesIn(file, family)) names.set(name.toLowerCase(), family)
  }
  localStorage.setItem(KEPT_NAMES, JSON.stringify({ families, names: [...names] }))
  return names
}

export const mayReadFonts = async () => (await permission)?.state === 'granted'

/** The fonts behind the names, by name. It is empty, and asks the user nothing, when the page may not read fonts. */
export async function fontsNamed(names: readonly string[]): Promise<Map<string, LocalFont[]>> {
  if (!(await mayReadFonts())) return new Map()
  const fonts = await (listed ??= listFonts())
  const found = new Map<string, LocalFont[]>()
  for (const name of names) {
    const spellings = Object.entries(CJK_FAMILY_ALIASES)
      .map(([spelling, others]) => [spelling, ...others])
      .find((group) => group.includes(name))
    const family = spellings
      ? spellings.find((spelling) => fonts.has(spelling))
      : (await (read ??= readNames(fonts))).get(name.toLowerCase())
    if (family) found.set(name, fonts.get(family)!)
  }
  return found
}

/** Calls back once when the user lets the page read fonts. */
export async function whenAllowed(callback: () => void): Promise<void> {
  const status = await permission
  if (status && status.state !== 'granted')
    status.addEventListener('change', () => status.state === 'granted' && callback())
}
