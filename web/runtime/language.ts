/** A worker cannot read the page's address, so the page names it after its platform and its language. */
const inPage = typeof document !== 'undefined'
const [platform, ...rest] = inPage ? [] : self.name.split(' ')

export const onMac = inPage ? /mac/i.test(navigator.platform) : platform === 'mac'
export const language = inPage
  ? (new URLSearchParams(location.search).get('lang') ?? navigator.language)
  : rest.join(' ')
export const workerName = `${onMac ? 'mac' : 'other'} ${language}`
