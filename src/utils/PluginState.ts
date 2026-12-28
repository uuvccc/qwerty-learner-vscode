import { DictionaryResource } from '@/typings'
import { VoiceType } from './../typings/index'
import { compareWord, getConfig, shuffleBySeed } from '.'
import * as vscode from 'vscode'
import { Word } from '@/typings'
import { DictionaryCatalog } from '../dictionaries/DictionaryCatalog'

// 词典随机重排的种子按键存储，保证重排后的顺序在重启后依然生效
const SHUFFLE_SEED_PREFIX = 'shuffleSeed:'

export default class PluginState {
  private _globalState: vscode.Memento
  private readonly catalog: DictionaryCatalog

  private _dictKey: string
  private dictWords: Word[]
  public dict: DictionaryResource
  public hideDictName: boolean

  public chapterLength: number
  private _readOnlyMode: boolean
  public readOnlyIntervalId: NodeJS.Timeout | null
  public placeholder: string

  public _wordVisibility: boolean
  private currentExerciseCount: number

  private _order: number
  private _chapter: number
  public isStart: boolean
  public hasWrong: boolean
  private curInput: string
  public chapterCycleMode: boolean

  public voiceLock: boolean
  public translationVisible: boolean

  private _wordList: {
    wordList: Word[]
    chapter: number
    dictKey: string
  }

  constructor(context: vscode.ExtensionContext, catalog: DictionaryCatalog) {
    this.catalog = catalog
    const globalState = context.globalState
    this._globalState = globalState
    globalState.setKeysForSync(['chapter', 'dictKey'])

    const savedDictKey = globalState.get('dictKey', 'cet4')
    const initialDictionary = this.catalog.loadWithFallback(savedDictKey)
    this._dictKey = initialDictionary.dict.id
    this.dict = initialDictionary.dict
    this.dictWords = this.arrangeWords(initialDictionary.words, this._dictKey)
    this._order = globalState.get('order', 0)
    this._chapter = globalState.get('chapter', 0)
    if (initialDictionary.fellBack) {
      this._order = 0
      this._chapter = 0
      globalState.update('dictKey', this._dictKey)
      globalState.update('chapter', this._chapter)
      globalState.update('order', this._order)
      vscode.window.showWarningMessage('上次使用的词典不可用，已回退到 CET-4。')
    }

    this.hideDictName = false
    this.isStart = false
    this.hasWrong = false
    this.curInput = ''
    this.currentExerciseCount = 0
    this.chapterLength = getConfig('chapterLength')
    this._readOnlyMode = false
    this.readOnlyIntervalId = null
    this.placeholder = getConfig('placeholder')
    this.chapterCycleMode = false
    this._wordVisibility = globalState.get('wordVisibility', true)
    this.voiceLock = false
    this.translationVisible = true
    this._wordList = {
      wordList: [],
      chapter: 0,
      dictKey: this._dictKey,
    }
  }

  get chapter(): number {
    return this._chapter
  }
  set chapter(value: number) {
    this._chapter = value
    this.order = 0
    this.currentExerciseCount = 0
    this._globalState.update('chapter', this._chapter)
    this._globalState.update('order', this.order)
  }

  get order(): number {
    return this._order
  }
  set order(value: number) {
    this._order = value
    this._globalState.update('order', this._order)
  }

  get dictKey(): string {
    return this._dictKey
  }
  set dictKey(value: string) {
    const loaded = this.catalog.load(value)
    this.order = 0
    this.currentExerciseCount = 0
    this.chapter = 0
    this._dictKey = value
    this.dict = loaded.dict
    this.dictWords = this.arrangeWords(loaded.words, value)
    this._globalState.update('dictKey', this._dictKey)
  }

  /** 读取词典保存的重排种子，存在时按种子打乱词序，重排结果在重启后保持一致 */
  private arrangeWords(words: Word[], dictKey: string): Word[] {
    const seed = this._globalState.get<number>(`${SHUFFLE_SEED_PREFIX}${dictKey}`)
    return typeof seed === 'number' ? shuffleBySeed(words, seed) : words
  }

  /** 重新随机打乱当前词典的词序，并回到第一章开头重新练习 */
  shuffleDictionary() {
    const seed = Math.floor(Math.random() * 0x100000000)
    this._globalState.update(`${SHUFFLE_SEED_PREFIX}${this._dictKey}`, seed)
    const loaded = this.catalog.load(this._dictKey)
    this.dictWords = this.arrangeWords(loaded.words, this._dictKey)
    this._wordList = { wordList: [], chapter: 0, dictKey: this._dictKey }
    this.chapter = 0
  }

  get wordExerciseTime(): number {
    return getConfig('wordExerciseTime')
  }
  get wordList(): Word[] {
    if (this._wordList.wordList.length > 0 && this._wordList.dictKey === this.dictKey && this._wordList.chapter === this.chapter) {
      return this._wordList.wordList
    } else {
      let wordList = this.dictWords.slice(this.chapter * this.chapterLength, (this.chapter + 1) * this.chapterLength)
      wordList.forEach((word) => {
        // API 字典会出现括号，但部分 vscode 插件会拦截括号的输入
        word.name = word.name.replace('(', '').replace(')', '')
      })

      const isRandom = getConfig('random')
      if (isRandom) {
        wordList = wordList.sort(() => Math.random() - 0.5)
      }

      this._wordList = {
        wordList,
        chapter: this.chapter,
        dictKey: this.dictKey,
      }

      return wordList
    }
  }

  get wordVisibility(): boolean {
    return this._wordVisibility
  }
  set wordVisibility(value: boolean) {
    this._wordVisibility = value
    this._globalState.update('wordVisibility', this._wordVisibility)
  }

  get totalChapters(): number {
    if (this.dictWords) {
      return Math.ceil(this.dictWords.length / this.chapterLength)
    } else {
      return 0
    }
  }

  get currentWord(): Word {
    return this.wordList[this.order]
  }
  get compareResult(): number {
    return compareWord(this.currentWord.name, this.curInput)
  }
  get highlightWrongColor(): string {
    return getConfig('highlightWrongColor')
  }
  get highlightWrongDelay(): number {
    return getConfig('highlightWrongDelay')
  }
  get readOnlyMode(): boolean {
    return this._readOnlyMode
  }
  set readOnlyMode(value: boolean) {
    this._readOnlyMode = value
    this._globalState.update('readOnlyMode', this._readOnlyMode)
  }
  get readOnlyInterval(): number {
    return getConfig('readOnlyInterval')
  }
  get voiceType(): VoiceType {
    return getConfig('voiceType')
  }
  get shouldPlayVoice(): boolean {
    return this.voiceType !== 'close' && !this.voiceLock
  }

  wrongInput() {
    this.hasWrong = true
    this.curInput = ''
  }

  clearWrong() {
    this.hasWrong = false
  }

  finishWord() {
    this.curInput = ''
    this.currentExerciseCount += 1
    if (this.currentExerciseCount >= this.wordExerciseTime) {
      this.nextWord()
    }
    this.voiceLock = false
  }

  prevWord() {
    if (this.order > 0) {
      this.order -= 1
      this.currentExerciseCount = 0
    }
  }

  nextWord() {
    if (this.order === this.wordList.length - 1) {
      //是否章节循环
      if (this.chapterCycleMode) {
      } else {
        // 结束本章节
        if (this.chapter === this.totalChapters - 1) {
          this.chapter = 0
        } else {
          this.chapter += 1
        }
      }

      this.order = 0
    } else {
      this.order += 1
    }
    this.currentExerciseCount = 0
  }
  toggleDictName() {
    this.hideDictName = !this.hideDictName
  }

  toggleTranslation() {
    this.translationVisible = !this.translationVisible
  }
  // 练习文本最大显示长度，超出时以输入位置为中心滚动显示
  static readonly MAX_DISPLAY_LENGTH = 50

  private _windowText(full: string, cursorPos: number): string {
    const max = PluginState.MAX_DISPLAY_LENGTH
    if (full.length <= max) {
      return full
    }
    let start = Math.max(0, cursorPos - 20)
    if (start + max > full.length) {
      start = full.length - max
    }
    const prefix = start > 0 ? '…' : ''
    const end = start + max
    const suffix = end < full.length ? '…' : ''
    return prefix + full.slice(start, end) + suffix
  }

  getInitialWordBarContent() {
    const name = this.hideDictName ? '' : this.dict.name
    const wordDisplay = this.wordVisibility ? this._windowText(this.currentWord.name, this.curInput.length) : ''
    return `${name} chp.${this.chapter + 1}  ${this.order + 1}/${this.wordList.length}  ${wordDisplay}`
  }

  getInitialInputBarContent() {
    let content = ''
    if (this.wordVisibility || this.placeholder === '') {
      content = ''
    } else {
      // 拼接占位符
      content = this._windowText(this.placeholder.repeat(this.currentWord.name.length), 0)
    }
    return content
  }

  getInitialPlayVoiceBarContent() {
    let content = `/${this._getCurrentWordPhonetic()}/`
    content = content.replace(/\n/g, ' ')
    return content
  }
  getInitialTranslationBarContent() {
    return this.translationVisible ? this.currentWord.trans.join('; ') : '[显示翻译]'
  }

  getCurrentInputBarContent(input: string) {
    let content = ''
    this.curInput += input
    if (this.wordVisibility || this.placeholder === '') {
      // 没有使用placeholder，不需要特殊处理
      content = this.curInput
    } else {
      // 拼接占位符 && 获取当前已经键入的值进行比较
      content = this.curInput + this.placeholder.repeat(Math.max(this.currentWord.name.length - this.curInput.length, 0))
    }
    return this._windowText(content, this.curInput.length)
  }

  private _getCurrentWordPhonetic() {
    let phonetic = ''
    switch (getConfig('phonetic')) {
      case 'us':
        phonetic = this.currentWord.usphone || ''
        break
      case 'uk':
        phonetic = this.currentWord.ukphone || ''
        break
      case 'close':
        phonetic = ''
        break
    }
    return phonetic
  }
}
