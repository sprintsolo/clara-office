let recognizeAgain = () => {}

export const goOnWith = (recognize: () => void) => void (recognizeAgain = recognize)
export const goOn = () => void setTimeout(() => recognizeAgain())
