/** Stands in for GenOffice's image download. The size limit also applies to `data:` URLs. */
export const MAX_REMOTE_IMAGE_BYTES = 50 * 1024 * 1024
export class ResponseTooLargeError extends Error {}
/** GenOffice's commands report a picture they could not download; here that is every one. */
export const fetchRemoteImage = async (): Promise<Response | null> => null
export const readBodyCapped = async (response: Response): Promise<Uint8Array> =>
  new Uint8Array(await response.arrayBuffer())
