const { crc32 } = require('node:zlib')

/** The sum that JSZip counts, by Node.js. JSZip compares it as a signed number. */
module.exports = (data, before = 0) =>
  data?.length
    ? crc32(typeof data === 'string' ? Buffer.from(data, 'latin1') : data, before >>> 0) | 0
    : 0
