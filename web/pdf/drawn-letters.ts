/** Text that is copied from a file name of a Mac has syllables in parts, and text of a page has letters without a shape. */
export const lettersDrawnFor = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\t/g, '    ')
    .replace(/[^\S\n\r]/g, ' ')
