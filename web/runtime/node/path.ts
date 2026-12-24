import path from 'path-browserify'

export const {
  basename,
  delimiter,
  dirname,
  extname,
  format,
  isAbsolute,
  join,
  normalize,
  parse,
  relative,
  resolve,
  sep,
} = path
export const posix = path
/** Only consulted for paths typed on Windows; there are none in the browser. */
export const win32 = path
export default path
