import { CJK_FAMILY_ALIASES } from '@genoffice/i18n'
import { FONT_NAMES } from '../runtime/kept'
import { familyNamesInBlob } from './font-names'

export interface LocalFont {
  family: string
  postscriptName: string
  style: string
  blob(): Promise<Blob>
}
const browser = window as { queryLocalFonts?: () => Promise<readonly LocalFont[]> }
const query = browser.queryLocalFonts?.bind(window)

let listed: Promise<readonly LocalFont[]> | undefined
async function listOnce(): Promise<readonly LocalFont[]> {
  try {
    const fonts = await (listed ??= query!())
    if (fonts.length === 0) listed = undefined
    return fonts
  } catch (refusal) {
    listed = undefined
    throw refusal
  }
}
if (query) browser.queryLocalFonts = listOnce

const permission = query
  ? navigator.permissions.query({ name: 'local-fonts' as PermissionName })
  : undefined

function byFamily(fonts: readonly LocalFont[]): Map<string, LocalFont[]> {
  const families = new Map<string, LocalFont[]>()
  for (const font of fonts) families.set(font.family, [...(families.get(font.family) ?? []), font])
  return families
}

let read: Promise<Map<string, string>> | undefined
async function readNames(fonts: Map<string, LocalFont[]>): Promise<Map<string, string>> {
  const families = [...fonts.keys()].join('\n')
  const kept = JSON.parse(localStorage.getItem(FONT_NAMES) ?? 'null')
  if (kept?.families === families) return new Map(kept.names)
  const names = new Map<string, string>()
  let isComplete = true
  for (const [family, [font]] of fonts) {
    try {
      const file = await font!.blob()
      for (const name of await familyNamesInBlob(file, family))
        names.set(name.toLowerCase(), family)
    } catch (error) {
      isComplete = false
      console.warn(`the names of ${family} cannot be read`, error)
    }
  }
  if (isComplete) localStorage.setItem(FONT_NAMES, JSON.stringify({ families, names: [...names] }))
  return names
}

export const mayReadFonts = async () => (await permission)?.state === 'granted'

export async function fontsNamedIfAllowed(
  names: readonly string[],
): Promise<Map<string, LocalFont[]>> {
  if (!(await mayReadFonts())) return new Map()
  const fonts = byFamily(await listOnce())
  const byLower = new Map([...fonts.keys()].map((family) => [family.toLowerCase(), family]))
  const found = new Map<string, LocalFont[]>()
  for (const name of names) {
    const spellings = Object.entries(CJK_FAMILY_ALIASES)
      .map(([spelling, others]) => [spelling, ...others])
      .find((group) => group.includes(name))
    const family = spellings
      ? spellings.find((spelling) => fonts.has(spelling))
      : (byLower.get(name.toLowerCase()) ??
        (await (read ??= readNames(fonts))).get(name.toLowerCase()))
    if (family) found.set(name, fonts.get(family)!)
  }
  return found
}

export async function onFontsAllowed(callback: () => void): Promise<void> {
  const status = await permission
  if (status && status.state !== 'granted')
    status.addEventListener('change', () => status.state === 'granted' && callback())
}
