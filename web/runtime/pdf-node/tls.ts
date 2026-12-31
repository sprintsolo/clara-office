import { unavailable } from '../unavailable'

export default {
  get rootCertificates(): never {
    return unavailable('tls.rootCertificates')()
  },
}
