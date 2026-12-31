/** The name of a file of a Mac has its syllables in parts, and so has text that is copied from it. */
export const inWholeSyllables = (text: string): string => text.normalize('NFC')

export const lettersDrawnFor = (text: string): string =>
  inWholeSyllables(text)
    .replace(/\p{Cf}/gu, '')
    .replace(/\t/g, '    ')
    .replace(/[^\S\n\r]/g, ' ')
