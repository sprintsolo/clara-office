/** The page names its worker after its language, because a worker cannot read the page's address. */
export const language =
  typeof document === 'undefined'
    ? self.name
    : (new URLSearchParams(location.search).get('lang') ?? navigator.language)
