import fs from 'fs'
import path from 'path'
import { dictionaries } from '../resource/dictionary'
import { DictionaryResource, Word } from '../typings'
import { CustomDictionaryStore } from './CustomDictionaryStore'

export type DictionaryLoadResult = {
  dict: DictionaryResource
  words: Word[]
  fellBack: boolean
  error?: Error
}

export class DictionaryCatalog {
  constructor(private readonly customStore: CustomDictionaryStore, private readonly builtInDirectory: string) {}

  list(): DictionaryResource[] {
    return dictionaries.concat(this.customStore.list())
  }

  get(id: string): DictionaryResource | undefined {
    return this.customStore.get(id) || dictionaries.find((dictionary) => dictionary.id === id)
  }

  load(id: string): DictionaryLoadResult {
    const dict = this.get(id)
    if (!dict) {
      throw new Error(`找不到词典：${id}`)
    }
    const custom = this.customStore.get(id)
    const words = custom
      ? this.customStore.read(id)
      : (JSON.parse(fs.readFileSync(path.join(this.builtInDirectory, dict.url), 'utf8')) as Word[])
    return { dict, words, fellBack: false }
  }

  loadWithFallback(id: string): DictionaryLoadResult {
    try {
      return this.load(id)
    } catch (error) {
      if (id === 'cet4') {
        throw error
      }
      const fallback = this.load('cet4')
      return {
        ...fallback,
        fellBack: true,
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }
}
