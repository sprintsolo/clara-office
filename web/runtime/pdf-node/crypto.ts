import { unavailable } from '../unavailable'

export * from '../node/crypto'
export { default } from '../node/crypto'

export const verify = unavailable('crypto.verify')
export class X509Certificate {
  constructor() {
    unavailable('crypto.X509Certificate')()
  }
}
