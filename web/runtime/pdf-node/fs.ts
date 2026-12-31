import { unavailable } from '../unavailable'

export * from '../node/fs'
export { default } from '../node/fs'

export const linkSync = unavailable('fs.linkSync')
