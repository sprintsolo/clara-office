import { SiteRequest } from './site-request'

export function fetchSync(url: string): ArrayBuffer {
  const request = new SiteRequest()
  request.open('GET', url, false)
  request.responseType = 'arraybuffer'
  request.send()
  if (new URL(request.responseURL).origin !== location.origin)
    throw new TypeError(`network access is off: ${request.responseURL}`)
  if (request.status !== 200) throw new Error(`${url}: HTTP ${request.status}`)
  return request.response as ArrayBuffer
}
