import assert from 'assert'
import { createPracticeTextEdit, formatPracticeText, PracticeTextEdit } from '../../editor/practiceText'

let failures = 0

function test(name: string, run: () => void) {
  try {
    run()
    console.log(`PASS ${name}`)
  } catch (error) {
    failures += 1
    console.error(`FAIL ${name}`)
    console.error(error)
  }
}

function applyEdit(source: string, edit: PracticeTextEdit) {
  return source.slice(0, edit.offset) + edit.text + source.slice(edit.offset + edit.length)
}

process.on('exit', () => {
  if (failures > 0) {
    process.exitCode = 1
  }
})

test('练习文本使用双行布局并标记当前输入区域', () => {
  const formatted = formatPracticeText({
    word: 'CET-4 chp.1  1/20  apple',
    input: 'app',
    phonetic: '/ˈæpl/',
    translation: '苹果',
  })

  assert.strictEqual(formatted.text, '< CET-4 chp.1  1/20  apple >  | app\n/ˈæpl/  苹果')
  assert.strictEqual(formatted.text.slice(formatted.inputOffset, formatted.inputOffset + formatted.inputLength), 'app')
})

test('切换单词时原位替换旧练习区且清除后恢复原文', () => {
  const source = 'const before = 1;\nconst after = 2;'
  const insertionOffset = source.indexOf('const after')
  const first = formatPracticeText({
    word: 'CET-4 chp.1  1/20  apple',
    input: 'app',
    phonetic: '/ˈæpl/',
    translation: '苹果',
  })
  const inserted = createPracticeTextEdit(insertionOffset, null, first.text)
  const withFirstWord = applyEdit(source, inserted)

  const second = formatPracticeText({
    word: 'CET-4 chp.1  2/20  banana',
    input: '',
    phonetic: '/bəˈnɑːnə/',
    translation: '香蕉',
  })
  const replaced = createPracticeTextEdit(insertionOffset, { offset: insertionOffset, text: first.text }, second.text)
  const withSecondWord = applyEdit(withFirstWord, replaced)

  assert.strictEqual(withSecondWord.includes('apple'), false)
  assert.strictEqual(withSecondWord.includes('banana'), true)
  assert.strictEqual(withSecondWord.split('chp.1').length - 1, 1)

  const removed = createPracticeTextEdit(insertionOffset, { offset: insertionOffset, text: second.text }, '')
  assert.strictEqual(applyEdit(withSecondWord, removed), source)
})
