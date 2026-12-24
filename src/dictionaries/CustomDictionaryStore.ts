import { randomBytes } from 'crypto'
import fs from 'fs'
import path from 'path'
import { DictionaryResource, Word } from '../typings'
import { parseDictionary } from './parser'

export type CustomDictionaryResource = DictionaryResource & {
  isCustom: true
}

export class CustomDictionaryStore {
  public initializationError: string | null = null
  private readonly directory: string
  private readonly indexPath: string
  private dictionaries: CustomDictionaryResource[] = []

  constructor(storageRoot: string) {
    this.directory = path.join(storageRoot, 'custom-dictionaries')
    this.indexPath = path.join(this.directory, 'index.json')
    try {
      fs.mkdirSync(this.directory, { recursive: true })
      this.dictionaries = this.readIndex()
    } catch (error) {
      this.initializationError = `自定义词典存储不可用：${error instanceof Error ? error.message : String(error)}`
    }
  }

  list(): CustomDictionaryResource[] {
    return this.dictionaries.slice()
  }

  get(id: string): CustomDictionaryResource | undefined {
    return this.dictionaries.find((dictionary) => dictionary.id === id)
  }

  read(id: string): Word[] {
    const dictionary = this.get(id)
    if (!dictionary) {
      throw new Error(`找不到自定义词典：${id}`)
    }
    const filePath = path.join(this.directory, dictionary.url)
    return parseDictionary(fs.readFileSync(filePath, 'utf8'), `${dictionary.name}.json`)
  }

  add(name: string, words: Word[], reservedNames: readonly string[]): CustomDictionaryResource {
    this.ensureWritable()
    const normalizedName = name.trim()
    if (normalizedName === '') {
      throw new Error('词典名称不能为空')
    }
    const id = `custom-${Date.now()}-${randomBytes(4).toString('hex')}`
    const dictionary: CustomDictionaryResource = {
      id,
      name: this.uniqueName(normalizedName, reservedNames),
      description: '自定义词典',
      category: '自定义',
      tags: ['自定义'],
      url: `${id}.json`,
      length: words.length,
      language: 'en',
      languageCategory: 'en',
      isCustom: true,
    }
    const filePath = path.join(this.directory, dictionary.url)
    this.writeJsonAtomic(filePath, words)
    try {
      this.writeIndex(this.dictionaries.concat(dictionary))
    } catch (error) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
      }
      throw error
    }
    this.dictionaries = this.dictionaries.concat(dictionary)
    return dictionary
  }

  remove(id: string): boolean {
    this.ensureWritable()
    const dictionary = this.get(id)
    if (!dictionary) {
      return false
    }
    const remaining = this.dictionaries.filter((item) => item.id !== id)
    this.writeIndex(remaining)
    const filePath = path.join(this.directory, dictionary.url)
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
      }
    } catch (error) {
      this.writeIndex(this.dictionaries)
      throw error
    }
    this.dictionaries = remaining
    return true
  }

  private ensureWritable() {
    if (this.initializationError !== null) {
      throw new Error(this.initializationError)
    }
  }

  private uniqueName(baseName: string, reservedNames: readonly string[]) {
    const usedNames = new Set(
      reservedNames.concat(this.dictionaries.map((dictionary) => dictionary.name)).map((name) => name.toLowerCase()),
    )
    if (!usedNames.has(baseName.toLowerCase())) {
      return baseName
    }
    let suffix = 2
    while (usedNames.has(`${baseName} (${suffix})`.toLowerCase())) {
      suffix++
    }
    return `${baseName} (${suffix})`
  }

  private readIndex(): CustomDictionaryResource[] {
    if (!fs.existsSync(this.indexPath)) {
      return []
    }
    const value: unknown = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
    if (!Array.isArray(value) || value.some((item) => !this.isCustomDictionary(item))) {
      throw new Error('自定义词典索引结构无效')
    }
    return value as CustomDictionaryResource[]
  }

  private isCustomDictionary(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return false
    }
    const item = value as Record<string, unknown>
    return (
      typeof item.id === 'string' &&
      /^custom-\d+-[0-9a-f]{8}$/.test(item.id) &&
      typeof item.name === 'string' &&
      item.name.trim() !== '' &&
      item.url === `${item.id}.json` &&
      typeof item.description === 'string' &&
      typeof item.category === 'string' &&
      Array.isArray(item.tags) &&
      item.tags.every((tag) => typeof tag === 'string') &&
      typeof item.length === 'number' &&
      typeof item.language === 'string' &&
      typeof item.languageCategory === 'string' &&
      item.isCustom === true
    )
  }

  private writeIndex(dictionaries: CustomDictionaryResource[]) {
    this.writeJsonAtomic(this.indexPath, dictionaries)
  }

  private writeJsonAtomic(filePath: string, value: unknown) {
    const temporaryPath = `${filePath}.${process.pid}.tmp`
    try {
      fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8')
      fs.renameSync(temporaryPath, filePath)
    } catch (error) {
      if (fs.existsSync(temporaryPath)) {
        fs.unlinkSync(temporaryPath)
      }
      throw error
    }
  }
}
