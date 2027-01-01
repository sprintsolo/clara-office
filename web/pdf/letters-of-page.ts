export type LettersOfPage = {
  /** One code point for each letter. */
  said: string
  /** Four numbers for each letter: left, bottom, right, top. */
  boxes: Float32Array
  /** 1 for each letter that nobody sees, like those that lie over a scan. */
  unseen: Uint8Array
}
