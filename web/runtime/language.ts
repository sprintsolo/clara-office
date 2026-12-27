/** A worker cannot read the page's address, so the page names it after its platform and its language. */
const inPage = typeof document !== 'undefined'
const [platform, ...rest] = inPage ? [] : self.name.split(' ')

export const onMac = inPage ? /mac/i.test(navigator.platform) : platform === 'mac'
export let language = inPage
  ? (new URLSearchParams(location.search).get('lang') ?? navigator.language)
  : rest.join(' ')
export const workerName = `${onMac ? 'mac' : 'other'} ${language}`

type Fetch = (language: string) => Promise<void>
const fetches: Fetch[] = []
export const fetchTextFirst = (fetch: Fetch): void => void fetches.push(fetch)

export async function changeLanguage(next: string): Promise<void> {
  if (next === language) return
  await Promise.all(fetches.map((fetch) => fetch(next)))
  language = next
}

/** Every reading of it is in the language of that moment. */
export const inChosenLanguage = <T extends object>(text: { en: T; ko: T }): T =>
  new Proxy(text.en, {
    get: (_, name) => Reflect.get(language.startsWith('ko') ? text.ko : text.en, name),
  })
