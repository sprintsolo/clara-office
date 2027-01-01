export type LettersOfPage = {
  said: string
  leftBottomRightTop: Float32Array
  origins: Float32Array
  leftRight: Float32Array
  isInvisible: Uint8Array
}

export const FROM_THE_RIGHT = /[\p{Script=Arabic}\p{Script=Hebrew}]/u
