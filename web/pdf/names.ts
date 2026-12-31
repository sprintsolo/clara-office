import { PDFName } from 'pdf-lib'

/** pdf-lib reads `#2F` in a name, takes `#2f` for three letters, and writes another name than it has read. */
const { of } = PDFName
PDFName.of = (name) => of(name.replace(/#[\da-f]{2}/gi, (code) => code.toUpperCase()))
