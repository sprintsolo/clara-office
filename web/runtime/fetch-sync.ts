import { SiteRequest } from './site-request'

export class NotLoadedError extends Error {}

export function fetchSync(url: string): ArrayBuffer {
  const request = new SiteRequest()
  request.open('GET', url, false)
  request.responseType = 'arraybuffer'
  try {
    request.send()
  } catch (cause) {
    throw new NotLoadedError(`${url}: ${cause}`, { cause })
  }
  if (new URL(request.responseURL).origin !== location.origin)
    throw new TypeError(`network access is off: ${request.responseURL}`)
  if (request.status !== 200) throw new NotLoadedError(`${url}: HTTP ${request.status}`)
  return request.response as ArrayBuffer
}
