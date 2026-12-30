const { decode } = require('jszip/lib/base64')

/** JSZip makes the text of a picture from single characters, and Node.js makes it at once. */
exports.encode = (data) =>
  (typeof data === 'string' ? Buffer.from(data, 'latin1') : Buffer.from(data)).toString('base64')
exports.decode = decode
