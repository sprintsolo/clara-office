/**
 * Keeps the worker on its own site. The page's content security policy does not reach a worker,
 * and a static host may not be able to send one with the worker's script.
 */
const { XMLHttpRequest: SiteRequest } = globalThis
const siteFetch = globalThis.fetch.bind(globalThis)
const urlOf = (input: RequestInfo | URL): URL =>
  new URL(input instanceof Request ? input.url : input, location.href)

function keepToSite(input: RequestInfo | URL): void {
  const { origin, protocol } = urlOf(input)
  if (origin !== location.origin && protocol !== 'data:')
    throw new TypeError(`network access is off: ${origin}`)
}

export function fetchSync(url: string): ArrayBuffer {
  keepToSite(url)
  const request = new SiteRequest()
  request.open('GET', url, false)
  request.responseType = 'arraybuffer'
  request.send()
  keepToSite(request.responseURL)
  if (request.status !== 200) throw new Error(`${url}: HTTP ${request.status}`)
  return request.response as ArrayBuffer
}

globalThis.fetch = async (input, init) => {
  keepToSite(input)
  return siteFetch(input, { ...init, redirect: 'error' })
}
for (const name of [
  'XMLHttpRequest',
  'WebSocket',
  'WebSocketStream',
  'EventSource',
  'WebTransport',
])
  Reflect.deleteProperty(globalThis, name)
