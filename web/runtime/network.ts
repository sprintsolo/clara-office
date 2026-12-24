/**
 * Keeps the worker on its own site. The page's content security policy does not reach a worker,
 * and a static host may not be able to send one with the worker's script.
 */
const siteFetch = globalThis.fetch.bind(globalThis)
const urlOf = (input: RequestInfo | URL): URL =>
  new URL(input instanceof Request ? input.url : input, location.href)

globalThis.fetch = async (input, init) => {
  const { origin, protocol } = urlOf(input)
  if (origin !== location.origin && protocol !== 'data:')
    throw new TypeError(`network access is off: ${origin}`)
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
