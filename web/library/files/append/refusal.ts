export class CannotAppend extends Error {
  constructor(reason: string) {
    super(`The second file cannot be appended: ${reason}`)
  }
}
