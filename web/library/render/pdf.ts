import { drawPages } from '../pdf/draw'
import { refusalOf } from '../pdf/refusal'
import type { PagePlace, Place, RenderAnswer, RenderRequest } from './contract'
import { failed, Refusal, unsupported } from './printed'

const TEXT_WITHOUT_LETTERS = 'text in a font that the file does not have'

const isPage = (place: Place, pages: number): place is PagePlace =>
  'page' in place && Number.isInteger(place.page) && place.page >= 0 && place.page < pages

function pagesWith(places: 'all' | readonly Place[], pages: number): number[] {
  if (places === 'all') return Array.from({ length: pages }, (_, page) => page)
  const missing = places.filter((place) => !isPage(place, pages))
  if (missing.length)
    throw new Refusal(
      failed('address', 'The PDF does not have every page that was asked for.', missing),
    )
  const wanted = places.flatMap((place) => ('page' in place ? place.page : []))
  return [...new Set(wanted)].sort((a, b) => a - b)
}

export async function drawPdf({ source, password, as }: RenderRequest): Promise<RenderAnswer> {
  if (as === 'pdf') return unsupported('The file is a PDF already. Ask for pictures of its pages.')
  try {
    const drawn = await drawPages(source, password, (pages) => pagesWith(as.pictures, pages))
    const fonts = drawn.flatMap(({ substitutedFonts }) => substitutedFonts)
    return {
      status: 'done',
      format: 'pdf',
      files: drawn.map(({ page, bytes }) => ({ bytes, page, shows: [{ page }] })),
      substitutedFonts: [
        ...new Map(fonts.map((font) => [`${font.wanted}\n${font.used}`, font])).values(),
      ],
      leftOut: drawn
        .filter(({ lacksLetters }) => lacksLetters)
        .map(({ page }) => ({ place: { page }, what: TEXT_WITHOUT_LETTERS })),
    }
  } catch (error) {
    return error instanceof Refusal ? error.answer : refusalOf(error, password)
  }
}
