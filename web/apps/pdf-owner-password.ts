let given: string | null = null

/** GenOffice takes a password only from its own question, so the next one is answered with this. */
export const answerNextQuestionWith = (password: string): void => void (given = password)
export const isNextQuestionAnswered = (): boolean => given !== null
export function takeAnswer(): string | null {
  const answer = given
  given = null
  return answer
}
