import type { Lang } from '@genoffice/i18n'

const arrivals: ((lang: Lang) => void)[] = []
/** The Word page fetches the text of a language when the language is chosen. */
export const whenTextArrives = (act: (lang: Lang) => void): void => void arrivals.push(act)
export const textArrived = (lang: Lang): void => arrivals.forEach((act) => act(lang))
export function changeText<S>(
  table: Partial<Record<Lang, S>>,
  change: (strings: S, lang: Lang) => void,
): void {
  const changeIn = (lang: Lang) => change(table[lang]!, lang)
  for (const lang of Object.keys(table) as Lang[]) changeIn(lang)
  whenTextArrives(changeIn)
}
