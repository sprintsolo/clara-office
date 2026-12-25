/** GenOffice removes the same words from the end of a name to find the family. */
const WEIGHT =
  /\s+(?:\d+\s+)?(?:(?:ultra|extra|semi|demi)[- ]?(?:light|bold)|thin|hairline|light|book|roman|regular|normal|medium|black|heavy)$/i

export const withoutWeight = (name: string) => name.replace(WEIGHT, '')

/** One face of an installed family, such as `Noto Sans KR Medium`, which needs no permission. */
export function localFace(name: string): FontFace {
  const family = withoutWeight(name)
  const weight = name.slice(family.length)
  // On a Korean Mac the full name of a font of Apple is Korean, and only the PostScript name is not.
  const postScriptName = `${family}-${weight}`.replaceAll(' ', '')
  const names = [name, postScriptName].map((each) => `local(${JSON.stringify(each)})`)
  return new FontFace(name, names.join(', '))
}
