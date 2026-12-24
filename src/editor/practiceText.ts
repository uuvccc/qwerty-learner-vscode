export interface PracticeTextContent {
  word: string
  input: string
  phonetic: string
  translation: string
}

export interface FormattedPracticeText {
  text: string
  inputOffset: number
  inputLength: number
}

export interface CurrentPracticeText {
  offset: number
  text: string
}

export interface PracticeTextEdit {
  offset: number
  length: number
  text: string
}

export function formatPracticeText(content: PracticeTextContent): FormattedPracticeText {
  const inputPrefix = `< ${content.word} >  | `
  return {
    text: `${inputPrefix}${content.input}\n${content.phonetic}  ${content.translation}`,
    inputOffset: inputPrefix.length,
    inputLength: content.input.length,
  }
}

export function createPracticeTextEdit(
  insertionOffset: number,
  current: CurrentPracticeText | null,
  nextText: string,
): PracticeTextEdit {
  if (current) {
    return { offset: current.offset, length: current.text.length, text: nextText }
  }
  return { offset: insertionOffset, length: 0, text: nextText }
}
