export type FontStyle = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic'
export const KOREAN_FONT = 'Clara Sans KR'

const SAME_WIDTH_STAND_INS: Record<string, string[]> = {
  LiberationSans: ['arial', 'helvetica', 'liberationsans'],
  LiberationSerif: ['timesnewroman', 'timesroman', 'times', 'liberationserif'],
  LiberationMono: ['couriernew', 'courier', 'liberationmono'],
  Carlito: ['calibri', 'carlito'],
  Caladea: ['cambria', 'caladea'],
}

export function fileOfStandIn(family: string, style: FontStyle): string | undefined {
  const file = Object.keys(SAME_WIDTH_STAND_INS).find((each) =>
    SAME_WIDTH_STAND_INS[each]!.includes(family),
  )
  return file && `${file}-${style}.ttf`
}
