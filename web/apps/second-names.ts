import { addMarker, boxOfInstalled } from './font-ruler'
import { fontsNamedIfAllowed, mayReadFonts, onFontsAllowed, type LocalFont } from './local-fonts'

const canvas = document.createElement('canvas').getContext('2d')!
const known = new Set<string>()
let markerAdded: Promise<void> | undefined

export async function declareFontsOfOtherNames(names: string[]): Promise<void> {
  const fresh = names.filter((name) => !known.has(name))
  fresh.forEach((name) => known.add(name))
  if (await mayReadFonts()) await declareMissing(fresh)
}
void onFontsAllowed(() => void declareMissing([...known]))

async function declareMissing(names: string[]): Promise<void> {
  await (markerAdded ??= addMarker(document.fonts))
  for (const [name, fonts] of await fontsNamedIfAllowed(
    names.filter((name) => !boxOfInstalled(canvas, name)),
  )) {
    const ofStyle = (style: RegExp) => fonts.find((font) => style.test(font.style))
    await declare(name, ofStyle(/^(regular|book|roman)$/i) ?? fonts[0]!, '400')
    const bold = ofStyle(/^bold$/i)
    if (bold) await declare(name, bold, '700')
  }
}

async function declare(name: string, font: LocalFont, weight: string): Promise<void> {
  const face = new FontFace(name, `local(${JSON.stringify(font.postscriptName)})`, { weight })
  document.fonts.add(await face.load())
}
