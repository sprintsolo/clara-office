/** Stands in for a call the browser cannot serve: it fails, and says which one it was. */
export const unavailable = (name: string) => (): never => {
  throw new Error(`${name} is not available in the browser`)
}
