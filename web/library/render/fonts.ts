import { CJK_FAMILY_ALIASES } from '@genoffice/i18n'
import type { Page } from 'playwright-core'
import type { Rendered } from './contract'
import fontWithEveryLetter from '../../apps/missing-marker.otf'

export type Lettering = {
  wanted: string
  family: string
  bold: boolean
  italic: boolean
  text: string
}

const EAST_ASIAN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
export const isEastAsian = (text: string) => EAST_ASIAN.test(text)

const MARKER = 'Missing Marker'

export const plain = (name: string) => name.normalize('NFKC').toLowerCase()
const SPELLINGS = Object.entries(CJK_FAMILY_ALIASES).map(([name, others]) =>
  [name, ...others].map(plain),
)

const TRANSLATES_NO_NAME = /^noto /i
const withoutSpaces = (name: string) => plain(name).replaceAll(' ', '')

/** Fontconfig lets Chromium find one font by the name of another, so the names are compared too. */
function isSameFont(used: string, wanted: string, isFoundByName: boolean): boolean {
  const spellings = SPELLINGS.find((names) => names.includes(plain(wanted)))
  if ((spellings ?? [plain(wanted)]).includes(plain(used))) return true
  if (!isFoundByName) return false
  if (withoutSpaces(wanted).startsWith(withoutSpaces(used))) return true
  const isTranslated = isEastAsian(wanted) !== isEastAsian(used) && !TRANSLATES_NO_NAME.test(used)
  return isTranslated && !spellings
}

function groupLetters(all: readonly Lettering[]): Lettering[] {
  const groups = new Map<string, Lettering & { letters: Set<string> }>()
  for (const { text, ...style } of all)
    for (const letter of text.replace(/\s/gu, '')) {
      const key = JSON.stringify([style, isEastAsian(letter)])
      const group = groups.get(key) ?? { ...style, text, letters: new Set<string>() }
      groups.set(key, group)
      group.letters.add(letter)
    }
  return [...groups.values()].map(({ letters, ...group }) => ({
    ...group,
    text: [...letters].join(''),
  }))
}

async function fontsDrawnFor(page: Page, letterings: readonly Lettering[]): Promise<string[][]> {
  await page.evaluate(
    async ({ all, marker, address }) => {
      document.fonts.add(await new FontFace(marker, `url(${address})`).load())
      const holder = document.createElement('div')
      holder.id = 'clara-lettering'
      for (const { family, bold, italic, text } of all) {
        const line = document.createElement('p')
        line.style.cssText = `font-weight: ${bold ? 700 : 400}; font-style: ${italic ? 'italic' : 'normal'}`
        line.style.fontFamily = family
        line.textContent = text
        holder.append(line)
      }
      document.body.append(holder)
      holder.getBoundingClientRect()
      await document.fonts.ready
    },
    { all: letterings, marker: MARKER, address: fontWithEveryLetter },
  )
  const chromium = await page.context().newCDPSession(page)
  await chromium.send('DOM.enable')
  await chromium.send('CSS.enable')
  const { root } = await chromium.send('DOM.getDocument')
  const { nodeIds } = await chromium.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: '#clara-lettering > p',
  })
  const drawn: string[][] = []
  for (const nodeId of nodeIds) {
    const { fonts } = await chromium.send('CSS.getPlatformFontsForNode', { nodeId })
    drawn.push(fonts.map(({ familyName }) => familyName))
  }
  await chromium.detach()
  return drawn
}

const withoutFallback = (lettering: Lettering): Lettering => ({
  ...lettering,
  family: `${JSON.stringify(lettering.wanted)}, "${MARKER}"`,
})

export async function findSubstitutes(
  page: Page,
  letterings: readonly Lettering[],
): Promise<Rendered['substitutedFonts']> {
  const groups = groupLetters(letterings)
  const drawn = await fontsDrawnFor(page, [...groups, ...groups.map(withoutFallback)])
  const pairs = groups.flatMap(({ wanted }, index) => {
    const foundByName = drawn[groups.length + index]!
    return drawn[index]!.map((used) => ({
      wanted,
      used,
      isWanted: isSameFont(used, wanted, foundByName.includes(used)),
    }))
  })
  const installed = new Set(pairs.flatMap(({ wanted, isWanted }) => (isWanted ? [wanted] : [])))
  const substitutes = pairs
    .filter(({ wanted }) => !installed.has(wanted))
    .map(({ wanted, used }) => ({ wanted, used }))
  return [...new Map(substitutes.map((pair) => [JSON.stringify(pair), pair])).values()]
}
