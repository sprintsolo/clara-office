/** The first statement of a message and the rest. Chinese may part them with a comma, Thai does with a space. */
export const statements = (message: string) => {
  const [, first, rest] = /^(.+?)(?:(?<=[.。।])\s*|,| (?=อธิบาย|เลือก|CLI))(.+)$/.exec(message)!
  return { first: first!, rest: rest! }
}
