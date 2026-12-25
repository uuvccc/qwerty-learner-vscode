import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { CustomDictionaryStore } from '../../dictionaries/CustomDictionaryStore'
import { DictionaryCatalog } from '../../dictionaries/DictionaryCatalog'
import { parseDictionary } from '../../dictionaries/parser'
import { dictionaries } from '../../resource/dictionary'

let failures = 0

export function test(name: string, run: () => void) {
  try {
    run()
    console.log(`PASS ${name}`)
  } catch (error) {
    failures += 1
    console.error(`FAIL ${name}`)
    console.error(error)
  }
}

process.on('exit', () => {
  if (failures > 0) {
    process.exitCode = 1
  }
})

test('解析 Qwerty JSON、BOM 和可选字段', () => {
  const words = parseDictionary(
    '\uFEFF[{"name":" apple ","trans":["苹果"],"usphone":"us","ukphone":"uk","ignored":true},{"name":"banana"}]',
    'fruit.json',
  )
  assert.deepStrictEqual(words, [
    { name: 'apple', trans: ['苹果'], usphone: 'us', ukphone: 'uk' },
    { name: 'banana', trans: [] },
  ])
})

test('拒绝非法 JSON 和词条结构', () => {
  assert.throws(() => parseDictionary('{bad', 'bad.json'), /JSON 格式错误/)
  assert.throws(() => parseDictionary('{}', 'bad.json'), /顶层必须是数组/)
  assert.throws(() => parseDictionary('[]', 'bad.json'), /未找到有效词条/)
  assert.throws(() => parseDictionary('[{"name":" "}]', 'bad.json'), /第 1 个词条名称不能为空/)
  assert.throws(() => parseDictionary('[{"name":"a","trans":"翻译"}]', 'bad.json'), /trans 必须是字符串数组/)
  assert.throws(() => parseDictionary('[{"name":"a","usphone":1}]', 'bad.json'), /usphone 必须是字符串/)
})

test('解析纯单词和制表符 TXT', () => {
  const words = parseDictionary('\uFEFFapple\n\nbanana\t香蕉\nphrase\t翻译\t保留', 'words.txt')
  assert.deepStrictEqual(words, [
    { name: 'apple', trans: [] },
    { name: 'banana', trans: ['香蕉'] },
    { name: 'phrase', trans: ['翻译\t保留'] },
  ])
  assert.throws(() => parseDictionary('\t翻译', 'words.txt'), /第 1 行名称不能为空/)
  assert.throws(() => parseDictionary('\n\r\n', 'words.txt'), /未找到有效词条/)
})

test('解析带表头、引号和 CRLF 的 CSV', () => {
  const words = parseDictionary(
    'translation,word,ukphone,usphone\r\n"苹果, 水果",apple,uk,us\r\n香蕉,banana,,\r\n',
    'fruit.csv',
  )
  assert.deepStrictEqual(words, [
    { name: 'apple', trans: ['苹果, 水果'], usphone: 'us', ukphone: 'uk' },
    { name: 'banana', trans: ['香蕉'] },
  ])
})

test('解析无表头 CSV 和转义引号', () => {
  const words = parseDictionary('apple,苹果,us,uk\nsay,"He said ""hello""",,', 'words.csv')
  assert.deepStrictEqual(words, [
    { name: 'apple', trans: ['苹果'], usphone: 'us', ukphone: 'uk' },
    { name: 'say', trans: ['He said "hello"'] },
  ])
})

test('拒绝错误 CSV 和不支持的格式', () => {
  assert.throws(() => parseDictionary('trans,usphone\n苹果,us', 'bad.csv'), /表头缺少名称列/)
  assert.throws(() => parseDictionary('apple,"未闭合', 'bad.csv'), /第 1 行引号未闭合/)
  assert.throws(() => parseDictionary('a,b,c,d,e', 'bad.csv'), /第 1 行列数超过 4/)
  assert.throws(() => parseDictionary(',翻译', 'bad.csv'), /第 1 行名称不能为空/)
  assert.throws(() => parseDictionary('apple', 'words.md'), /仅支持 .json、.txt、.csv/)
})

function withTempDirectory(run: (directory: string) => void) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qwerty-dictionaries-'))
  try {
    run(directory)
  } finally {
    const rmSync = (fs as unknown as {
      rmSync?: (directory: string, options: { recursive: boolean; force: boolean }) => void
    }).rmSync
    if (rmSync) {
      rmSync(directory, { recursive: true, force: true })
    } else {
      fs.rmdirSync(directory, { recursive: true })
    }
  }
}

test('保存、重新打开、重名编号、读取和删除自定义词典', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const first = store.add('My Words', [{ name: 'apple', trans: ['苹果'] }], ['CET-4'])
    const second = store.add('My Words', [{ name: 'banana', trans: ['香蕉'] }], [])
    assert.strictEqual(first.name, 'My Words')
    assert.strictEqual(second.name, 'My Words (2)')
    assert.notStrictEqual(first.id, second.id)
    assert.deepStrictEqual(store.read(first.id), [{ name: 'apple', trans: ['苹果'] }])

    const reopened = new CustomDictionaryStore(directory)
    assert.strictEqual(reopened.list().length, 2)
    assert.strictEqual(reopened.get(second.id)?.name, 'My Words (2)')
    assert.strictEqual(reopened.remove(first.id), true)
    assert.strictEqual(reopened.get(first.id), undefined)
    assert.strictEqual(fs.existsSync(path.join(directory, 'custom-dictionaries', first.url)), false)
    assert.strictEqual(reopened.remove('custom-missing'), false)
  })
})

test('重名时同时避开内置词典名称', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const dictionary = store.add('CET-4', [{ name: 'apple', trans: [] }], ['cet-4'])
    assert.strictEqual(dictionary.name, 'CET-4 (2)')
  })
})

test('索引损坏时保留文件并阻止覆盖', () => {
  withTempDirectory((directory) => {
    const storageDirectory = path.join(directory, 'custom-dictionaries')
    fs.mkdirSync(storageDirectory, { recursive: true })
    const indexPath = path.join(storageDirectory, 'index.json')
    fs.writeFileSync(indexPath, '{broken', 'utf8')
    const store = new CustomDictionaryStore(directory)
    assert.ok(store.initializationError !== null)
    assert.deepStrictEqual(store.list(), [])
    assert.throws(() => store.add('Words', [{ name: 'apple', trans: [] }], []), /存储不可用/)
    assert.strictEqual(fs.readFileSync(indexPath, 'utf8'), '{broken')
  })
})

test('新增时索引写入失败保留已有索引和词典', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const existing = store.add('Existing', [{ name: 'apple', trans: ['苹果'] }], [])
    const storageDirectory = path.join(directory, 'custom-dictionaries')
    const indexPath = path.join(storageDirectory, 'index.json')
    const originalIndex = fs.readFileSync(indexPath, 'utf8')
    const renameSync = fs.renameSync
    fs.renameSync = (oldPath, newPath) => {
      if (path.resolve(String(newPath)) === path.resolve(indexPath)) {
        throw new Error('模拟索引写入失败')
      }
      renameSync(oldPath, newPath)
    }
    try {
      assert.throws(() => store.add('New', [{ name: 'banana', trans: ['香蕉'] }], []), /模拟索引写入失败/)
    } finally {
      fs.renameSync = renameSync
    }

    assert.strictEqual(fs.readFileSync(indexPath, 'utf8'), originalIndex)
    assert.deepStrictEqual(store.list(), [existing])
    assert.deepStrictEqual(store.read(existing.id), [{ name: 'apple', trans: ['苹果'] }])
    assert.deepStrictEqual(fs.readdirSync(storageDirectory).sort(), ['index.json', existing.url].sort())
  })
})

test('删除时索引写入失败保留已有索引和词典文件', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const existing = store.add('Existing', [{ name: 'apple', trans: ['苹果'] }], [])
    const storageDirectory = path.join(directory, 'custom-dictionaries')
    const indexPath = path.join(storageDirectory, 'index.json')
    const dictionaryPath = path.join(storageDirectory, existing.url)
    const originalIndex = fs.readFileSync(indexPath, 'utf8')
    const renameSync = fs.renameSync
    fs.renameSync = (oldPath, newPath) => {
      if (path.resolve(String(newPath)) === path.resolve(indexPath)) {
        throw new Error('模拟索引写入失败')
      }
      renameSync(oldPath, newPath)
    }
    try {
      assert.throws(() => store.remove(existing.id), /模拟索引写入失败/)
    } finally {
      fs.renameSync = renameSync
    }

    assert.strictEqual(fs.readFileSync(indexPath, 'utf8'), originalIndex)
    assert.deepStrictEqual(store.list(), [existing])
    assert.strictEqual(fs.existsSync(dictionaryPath), true)
    assert.deepStrictEqual(new CustomDictionaryStore(directory).read(existing.id), [{ name: 'apple', trans: ['苹果'] }])
  })
})

test('删除词典文件失败时回滚索引', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const existing = store.add('Existing', [{ name: 'apple', trans: ['苹果'] }], [])
    const storageDirectory = path.join(directory, 'custom-dictionaries')
    const indexPath = path.join(storageDirectory, 'index.json')
    const dictionaryPath = path.join(storageDirectory, existing.url)
    const originalIndex = fs.readFileSync(indexPath, 'utf8')
    const unlinkSync = fs.unlinkSync
    fs.unlinkSync = (filePath) => {
      if (path.resolve(String(filePath)) === path.resolve(dictionaryPath)) {
        throw new Error('模拟词典文件删除失败')
      }
      unlinkSync(filePath)
    }
    try {
      assert.throws(() => store.remove(existing.id), /模拟词典文件删除失败/)
    } finally {
      fs.unlinkSync = unlinkSync
    }

    assert.strictEqual(fs.readFileSync(indexPath, 'utf8'), originalIndex)
    assert.deepStrictEqual(store.list(), [existing])
    assert.strictEqual(fs.existsSync(dictionaryPath), true)
    assert.deepStrictEqual(new CustomDictionaryStore(directory).read(existing.id), [{ name: 'apple', trans: ['苹果'] }])
  })
})

test('所有内置词典均可从真实资源加载且包含词条', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const catalog = new DictionaryCatalog(store, path.resolve('assets/dicts'))
    assert.ok(dictionaries.length > 0)
    for (const dictionary of dictionaries) {
      const loaded = catalog.load(dictionary.id)
      assert.strictEqual(loaded.fellBack, false, `${dictionary.id} 不应触发回退`)
      assert.ok(loaded.words.length > 0, `${dictionary.id} (${dictionary.url}) 未加载到词条`)
    }
  })
})

test('统一列出并读取内置与自定义词典', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const catalog = new DictionaryCatalog(store, path.resolve('assets/dicts'))
    const custom = store.add('Custom', [{ name: 'custom-word', trans: ['自定义'] }], [])
    assert.ok(catalog.list().some((dictionary) => dictionary.id === 'cet4'))
    assert.ok(catalog.list().some((dictionary) => dictionary.id === custom.id))
    const loaded = catalog.load(custom.id)
    assert.strictEqual(loaded.fellBack, false)
    assert.deepStrictEqual(loaded.words, [{ name: 'custom-word', trans: ['自定义'] }])
  })
})

test('当前自定义词典丢失时回退到 CET-4', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const catalog = new DictionaryCatalog(store, path.resolve('assets/dicts'))
    const custom = store.add('Broken', [{ name: 'broken', trans: [] }], [])
    fs.unlinkSync(path.join(directory, 'custom-dictionaries', custom.url))
    const loaded = catalog.loadWithFallback(custom.id)
    assert.strictEqual(loaded.fellBack, true)
    assert.strictEqual(loaded.dict.id, 'cet4')
    assert.ok(loaded.words.length > 0)
    assert.ok(loaded.error instanceof Error)
  })
})

test('PluginState 仅在启动回退时重置并持久化章节和单词进度', () => {
  withTempDirectory((directory) => {
    const store = new CustomDictionaryStore(directory)
    const catalog = new DictionaryCatalog(store, path.resolve('assets/dicts'))
    const custom = store.add('Broken', [{ name: 'broken', trans: [] }], [])
    fs.unlinkSync(path.join(directory, 'custom-dictionaries', custom.url))

    const fallbackSaved = { dictKey: custom.id, chapter: 999, order: 10 }
    const normalSaved = { dictKey: 'cet4', chapter: 2, order: 3 }
    const createGlobalState = (values: Record<string, unknown>) => ({
      setKeysForSync: () => undefined,
      get: (key: string, defaultValue: unknown) =>
        Object.prototype.hasOwnProperty.call(values, key) ? values[key] : defaultValue,
      update: (key: string, value: unknown) => {
        values[key] = value
        return Promise.resolve()
      },
    })

    const moduleLoader = require('module')
    const originalLoad = moduleLoader._load as (request: string, parent: unknown, isMain: boolean) => unknown
    const vscodeMock = {
      workspace: {
        getConfiguration: () => ({ chapterLength: 20, placeholder: '-' }),
      },
      window: {
        showWarningMessage: () => undefined,
      },
    }
    moduleLoader._load = (request: string, parent: unknown, isMain: boolean) => {
      return request === 'vscode' ? vscodeMock : originalLoad(request, parent, isMain)
    }

    try {
      const pluginStateModule = require('../../utils/PluginState')
      const fallbackState = new pluginStateModule.default({ globalState: createGlobalState(fallbackSaved) }, catalog)
      const normalState = new pluginStateModule.default({ globalState: createGlobalState(normalSaved) }, catalog)

      assert.strictEqual(normalState.dictKey, 'cet4')
      assert.strictEqual(normalState.chapter, 2)
      assert.strictEqual(normalState.order, 3)
      assert.strictEqual(normalSaved.chapter, 2)
      assert.strictEqual(normalSaved.order, 3)

      assert.strictEqual(fallbackState.dictKey, 'cet4')
      assert.strictEqual(fallbackSaved.dictKey, 'cet4')
      assert.strictEqual(fallbackState.chapter, 0)
      assert.strictEqual(fallbackState.order, 0)
      assert.strictEqual(fallbackSaved.chapter, 0)
      assert.strictEqual(fallbackSaved.order, 0)

      assert.strictEqual(
        normalState.getInitialTranslationBarContent(),
        normalState.currentWord.trans.join('; '),
        '默认应显示当前单词的中文翻译',
      )
      normalState.toggleTranslation()
      assert.strictEqual(normalState.getInitialTranslationBarContent(), '[显示翻译]', '隐藏后应显示切换提示')
    } finally {
      moduleLoader._load = originalLoad
    }
  })
})
