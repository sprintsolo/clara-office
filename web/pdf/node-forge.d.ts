import 'node-forge'

declare module 'node-forge' {
  namespace asn1 {
    function fromDer(bytes: util.ByteBuffer, options: { parseAllBytes: boolean }): Asn1
  }
}
