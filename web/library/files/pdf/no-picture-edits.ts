const notHere = (name: string) => (): never => {
  throw new Error(`${name}: this version does not edit pictures`)
}
/** GenOffice puts pictures in with Electron. */
export const applyImageEdits = notHere('applyImageEdits')
export const verifyImageEdits = notHere('verifyImageEdits')
