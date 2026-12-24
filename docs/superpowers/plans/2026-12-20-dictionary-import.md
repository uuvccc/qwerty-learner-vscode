# 本地词典导入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Qwerty Learner Plus 增加 JSON、TXT、CSV 本地词典导入、持久化、切换和删除能力。

**Architecture:** 纯解析器负责格式转换与校验；`CustomDictionaryStore` 负责扩展私有目录中的元数据和规范化 JSON；`DictionaryCatalog` 统一内置与自定义词典的查询、读取及回退；VS Code 原生命令和 Quick Pick 只负责交互。存储与目录读取均不依赖 `vscode` 模块，以便直接运行 Node 单元测试。

**Tech Stack:** TypeScript 4.1、VS Code Extension API、Node.js `fs/path/crypto/assert`、Yarn、ESLint、Webpack。

---

## 文件结构

- 新建 `src/dictionaries/parser.ts`：JSON、TXT、CSV 解析及统一 `Word[]` 校验。
- 新建 `src/dictionaries/CustomDictionaryStore.ts`：自定义词典索引、规范化文件、重名、读取和删除。
- 新建 `src/dictionaries/DictionaryCatalog.ts`：合并内置和自定义词典，并提供 `CET-4` 回退。
- 新建 `src/test/unit/dictionaryImport.test.ts`：不依赖 VS Code 运行时的 Node 单元测试。
- 修改 `src/utils/PluginState.ts`：通过 `DictionaryCatalog` 原子切换词典并处理启动回退。
- 修改 `src/index.ts`：注册导入命令、文件选择器、名称输入、自定义词典 Quick Pick 和删除按钮。
- 修改 `src/utils/index.ts`：移除迁移后不再使用的内置词典读取函数。
- 修改 `src/typings/index.ts`：移除被新 Quick Pick 类型替代的 `DictPickItem`。
- 修改 `package.json`：注册命令、激活事件和 `test:unit` 脚本。

### Task 1: 建立测试入口并实现三种格式解析器

**Files:**
- Create: `src/test/unit/dictionaryImport.test.ts`
- Create: `src/dictionaries/parser.ts`
- Modify: `package.json`

- [ ] **Step 1: 安装锁定版本依赖**

Run: `yarn install --frozen-lockfile`

Expected: 依赖安装完成，`yarn.lock` 不发生变化。

- [ ] **Step 2: 添加独立单元测试命令**

在 `package.json` 的 `scripts` 中加入：

```json
"test:unit": "yarn test-compile && node ./out/test/unit/dictionaryImport.test.js"
```

- [ ] **Step 3: 编写解析器失败测试**

创建 `src/test/unit/dictionaryImport.test.ts`：

```typescript
import assert from 'assert'
import { parseDictionary } from '../../dictionaries/parser'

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
```

- [ ] **Step 4: 运行测试并确认因模块缺失而失败**

Run: `yarn test:unit`

Expected: FAIL，TypeScript 报告找不到 `../../dictionaries/parser`。

- [ ] **Step 5: 实现完整解析器**

创建 `src/dictionaries/parser.ts`：

```typescript
import path from 'path'
import { Word } from '../typings'

type CsvRow = {
  cells: string[]
  line: number
}

function withoutBom(content: string) {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content
}

function ensureWords(words: Word[], fileName: string) {
  if (words.length === 0) {
    throw new Error(`${fileName}: 未找到有效词条`)
  }
  return words
}

function parseJson(content: string, fileName: string): Word[] {
  let value: unknown
  try {
    value = JSON.parse(withoutBom(content))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`${fileName}: JSON 格式错误：${detail}`)
  }
  if (!Array.isArray(value)) {
    throw new Error(`${fileName}: JSON 顶层必须是数组`)
  }

  const words = value.map((entry, index): Word => {
    const position = `第 ${index + 1} 个词条`
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`${fileName}: ${position}必须是对象`)
    }
    const candidate = entry as Record<string, unknown>
    if (typeof candidate.name !== 'string' || candidate.name.trim() === '') {
      throw new Error(`${fileName}: ${position}名称不能为空`)
    }
    if (candidate.trans !== undefined && (!Array.isArray(candidate.trans) || candidate.trans.some((item) => typeof item !== 'string'))) {
      throw new Error(`${fileName}: ${position}的 trans 必须是字符串数组`)
    }
    for (const key of ['usphone', 'ukphone']) {
      if (candidate[key] !== undefined && typeof candidate[key] !== 'string') {
        throw new Error(`${fileName}: ${position}的 ${key} 必须是字符串`)
      }
    }

    const word: Word = {
      name: candidate.name.trim(),
      trans: candidate.trans === undefined ? [] : (candidate.trans as string[]).slice(),
    }
    if (candidate.usphone !== undefined) {
      word.usphone = candidate.usphone as string
    }
    if (candidate.ukphone !== undefined) {
      word.ukphone = candidate.ukphone as string
    }
    return word
  })
  return ensureWords(words, fileName)
}

function parseTxt(content: string, fileName: string): Word[] {
  const words: Word[] = []
  withoutBom(content)
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (line.trim() === '') {
        return
      }
      const separator = line.indexOf('\t')
      const name = (separator === -1 ? line : line.slice(0, separator)).trim()
      if (name === '') {
        throw new Error(`${fileName}: 第 ${index + 1} 行名称不能为空`)
      }
      const translation = separator === -1 ? '' : line.slice(separator + 1).trim()
      words.push({ name, trans: translation === '' ? [] : [translation] })
    })
  return ensureWords(words, fileName)
}

function parseCsvRows(content: string, fileName: string): CsvRow[] {
  const rows: CsvRow[] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let afterQuote = false
  let line = 1
  let rowLine = 1

  const pushField = () => {
    row.push(field)
    field = ''
    afterQuote = false
  }
  const pushRow = () => {
    pushField()
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push({ cells: row, line: rowLine })
    }
    row = []
  }

  for (let index = 0; index < content.length; index++) {
    const char = content[index]
    if (inQuotes) {
      if (char === '"') {
        if (content[index + 1] === '"') {
          field += '"'
          index++
        } else {
          inQuotes = false
          afterQuote = true
        }
      } else if (char === '\r') {
        if (content[index + 1] === '\n') {
          index++
        }
        field += '\n'
        line++
      } else {
        field += char
        if (char === '\n') {
          line++
        }
      }
      continue
    }

    if (afterQuote) {
      if (char === ',') {
        pushField()
        continue
      }
      if (char === '\r' || char === '\n') {
        pushRow()
        if (char === '\r' && content[index + 1] === '\n') {
          index++
        }
        line++
        rowLine = line
        continue
      }
      if (char === ' ' || char === '\t') {
        continue
      }
      throw new Error(`${fileName}: 第 ${line} 行引号后存在非法字符`)
    }

    if (char === '"') {
      if (field !== '') {
        throw new Error(`${fileName}: 第 ${line} 行引号位置错误`)
      }
      inQuotes = true
    } else if (char === ',') {
      pushField()
    } else if (char === '\r' || char === '\n') {
      pushRow()
      if (char === '\r' && content[index + 1] === '\n') {
        index++
      }
      line++
      rowLine = line
    } else {
      field += char
    }
  }

  if (inQuotes) {
    throw new Error(`${fileName}: 第 ${rowLine} 行引号未闭合`)
  }
  pushRow()
  return rows
}

function parseCsv(content: string, fileName: string): Word[] {
  const rows = parseCsvRows(withoutBom(content), fileName)
  if (rows.length === 0) {
    return ensureWords([], fileName)
  }

  const knownHeaders = ['name', 'word', 'trans', 'translation', 'usphone', 'ukphone']
  const normalizedFirstRow = rows[0].cells.map((cell) => cell.trim().toLowerCase())
  const hasHeader = normalizedFirstRow.some((cell) => knownHeaders.indexOf(cell) !== -1)
  let nameIndex = 0
  let transIndex = 1
  let usphoneIndex = 2
  let ukphoneIndex = 3
  let dataRows = rows
  let maximumColumns = 4

  if (hasHeader) {
    const headers = normalizedFirstRow
    const findColumn = (aliases: string[]) => headers.findIndex((header) => aliases.indexOf(header) !== -1)
    nameIndex = findColumn(['name', 'word'])
    transIndex = findColumn(['trans', 'translation'])
    usphoneIndex = findColumn(['usphone'])
    ukphoneIndex = findColumn(['ukphone'])
    if (nameIndex === -1) {
      throw new Error(`${fileName}: CSV 表头缺少名称列 name/word`)
    }
    dataRows = rows.slice(1)
    maximumColumns = headers.length
  }

  const words = dataRows.map((row): Word => {
    if (row.cells.length > maximumColumns) {
      throw new Error(`${fileName}: 第 ${row.line} 行列数超过 ${maximumColumns}`)
    }
    const valueAt = (columnIndex: number) => (columnIndex < 0 ? '' : (row.cells[columnIndex] || '').trim())
    const name = valueAt(nameIndex)
    if (name === '') {
      throw new Error(`${fileName}: 第 ${row.line} 行名称不能为空`)
    }
    const translation = valueAt(transIndex)
    const usphone = valueAt(usphoneIndex)
    const ukphone = valueAt(ukphoneIndex)
    const word: Word = { name, trans: translation === '' ? [] : [translation] }
    if (usphone !== '') {
      word.usphone = usphone
    }
    if (ukphone !== '') {
      word.ukphone = ukphone
    }
    return word
  })
  return ensureWords(words, fileName)
}

export function parseDictionary(content: string, fileName: string): Word[] {
  switch (path.extname(fileName).toLowerCase()) {
    case '.json':
      return parseJson(content, fileName)
    case '.txt':
      return parseTxt(content, fileName)
    case '.csv':
      return parseCsv(content, fileName)
    default:
      throw new Error(`${fileName}: 仅支持 .json、.txt、.csv 词典文件`)
  }
}
```

- [ ] **Step 6: 运行解析器测试**

Run: `yarn test:unit`

Expected: 所有现有测试输出 `PASS`，进程退出码为 0。

- [ ] **Step 7: 提交解析器**

```bash
git add package.json src/dictionaries/parser.ts src/test/unit/dictionaryImport.test.ts
git commit -m "feat: add local dictionary parsers"
```

### Task 2: 实现自定义词典持久化存储

**Files:**
- Create: `src/dictionaries/CustomDictionaryStore.ts`
- Modify: `src/test/unit/dictionaryImport.test.ts`

- [ ] **Step 1: 添加存储失败测试**

在测试文件顶部增加：

```typescript
import fs from 'fs'
import os from 'os'
import path from 'path'
import { CustomDictionaryStore } from '../../dictionaries/CustomDictionaryStore'
```

在测试文件末尾增加：

```typescript
function withTempDirectory(run: (directory: string) => void) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qwerty-dictionaries-'))
  try {
    run(directory)
  } finally {
    fs.rmdirSync(directory, { recursive: true })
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
```

- [ ] **Step 2: 运行测试并确认存储模块缺失**

Run: `yarn test:unit`

Expected: FAIL，TypeScript 报告找不到 `CustomDictionaryStore`。

- [ ] **Step 3: 实现存储模块**

创建 `src/dictionaries/CustomDictionaryStore.ts`：

```typescript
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
```

- [ ] **Step 4: 运行存储测试**

Run: `yarn test:unit`

Expected: 解析器和存储测试全部输出 `PASS`，退出码为 0。

- [ ] **Step 5: 提交存储模块**

```bash
git add src/dictionaries/CustomDictionaryStore.ts src/test/unit/dictionaryImport.test.ts
git commit -m "feat: persist custom dictionaries"
```

### Task 3: 统一词典目录并接入练习状态

**Files:**
- Create: `src/dictionaries/DictionaryCatalog.ts`
- Modify: `src/utils/PluginState.ts:1-106,306-308`
- Modify: `src/utils/index.ts:1-28`
- Modify: `src/test/unit/dictionaryImport.test.ts`

- [ ] **Step 1: 添加目录合并、读取和回退失败测试**

在测试文件顶部增加：

```typescript
import { DictionaryCatalog } from '../../dictionaries/DictionaryCatalog'
```

在测试文件末尾增加：

```typescript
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
```

- [ ] **Step 2: 运行测试并确认目录模块缺失**

Run: `yarn test:unit`

Expected: FAIL，TypeScript 报告找不到 `DictionaryCatalog`。

- [ ] **Step 3: 实现统一词典目录**

创建 `src/dictionaries/DictionaryCatalog.ts`：

```typescript
import fs from 'fs'
import path from 'path'
import { dictionaries } from '../resource/dictionary'
import { DictionaryResource, Word } from '../typings'
import { CustomDictionaryStore } from './CustomDictionaryStore'
import { parseDictionary } from './parser'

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
      : parseDictionary(fs.readFileSync(path.join(this.builtInDirectory, dict.url), 'utf8'), dict.url)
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
```

- [ ] **Step 4: 让 PluginState 使用目录并原子切换词典**

将 `src/utils/PluginState.ts` 的导入替换为：

```typescript
import { DictionaryResource } from '@/typings'
import { VoiceType } from './../typings/index'
import { compareWord, getConfig } from '.'
import * as vscode from 'vscode'
import { Word } from '@/typings'
import { DictionaryCatalog } from '../dictionaries/DictionaryCatalog'
```

在类字段中增加：

```typescript
private readonly catalog: DictionaryCatalog
```

用以下完整构造函数替换原构造函数：

```typescript
constructor(context: vscode.ExtensionContext, catalog: DictionaryCatalog) {
  this.catalog = catalog
  const globalState = context.globalState
  this._globalState = globalState
  globalState.setKeysForSync(['chapter', 'dictKey'])

  const savedDictKey = globalState.get('dictKey', 'cet4')
  const initialDictionary = this.catalog.loadWithFallback(savedDictKey)
  this._dictKey = initialDictionary.dict.id
  this.dict = initialDictionary.dict
  this.dictWords = initialDictionary.words
  if (initialDictionary.fellBack) {
    globalState.update('dictKey', this._dictKey)
    vscode.window.showWarningMessage('上次使用的词典不可用，已回退到 CET-4。')
  }

  this.hideDictName = false
  this._order = globalState.get('order', 0)
  this._chapter = globalState.get('chapter', 0)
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
```

用以下 setter 替换原 `dictKey` setter：

```typescript
set dictKey(value: string) {
  const loaded = this.catalog.load(value)
  this.order = 0
  this.currentExerciseCount = 0
  this.chapter = 0
  this._dictKey = value
  this.dict = loaded.dict
  this.dictWords = loaded.words
  this._globalState.update('dictKey', this._dictKey)
}
```

删除类末尾不再使用的 `loadDict()`：

```typescript
private loadDict() {
  this.dictWords = getDictFile(this.dict.url)
}
```

将 `src/utils/index.ts` 精简为以下内容，移除不再使用的 `fs`、`path` 和 `getDictFile`：

```typescript
import * as vscode from 'vscode'

/**
 * 错误返回错误索引，正确返回-2，未完成输入且无错误返回-1
 */
export function compareWord(word: string, input: string) {
  for (let i = 0; i < word.length; i++) {
    if (typeof input[i] !== 'undefined') {
      if (word[i] !== input[i]) {
        return i
      }
    } else {
      return -1
    }
  }
  return -2
}

export function getConfig(key: string) {
  return vscode.workspace.getConfiguration('qwerty-learner-plus')[key]
}
```

- [ ] **Step 5: 运行目录和状态相关检查**

Run: `yarn test:unit && yarn lint && yarn compile`

Expected: 单元测试全部通过；`PluginState` 不再引用 `idDictionaryMap` 或 `getDictFile`；Lint 和 Webpack 编译成功。

- [ ] **Step 6: 提交目录和状态集成**

```bash
git add src/dictionaries/DictionaryCatalog.ts src/utils/PluginState.ts src/utils/index.ts src/test/unit/dictionaryImport.test.ts
git commit -m "feat: integrate custom dictionaries with practice state"
```

### Task 4: 添加原生导入命令、切换列表和删除操作

**Files:**
- Modify: `src/index.ts:1-17,138-148,189-215`
- Modify: `src/typings/index.ts:1-6`
- Modify: `package.json:30-73`

- [ ] **Step 1: 注册导入命令和激活事件**

在 `package.json` 的 `activationEvents` 中、现有 `changeDict` 后增加：

```json
"onCommand:qwerty-learner-plus.importDictionary",
```

在 `contributes.commands` 中、现有 `changeDict` 后增加：

```json
{
  "command": "qwerty-learner-plus.importDictionary",
  "title": "Qwerty Learner Plus: Import Dictionary"
},
```

- [ ] **Step 2: 更新扩展入口依赖和初始化**

将 `src/index.ts` 顶部导入替换为：

```typescript
import * as vscode from 'vscode'
import path from 'path'
import { range } from 'lodash'
import { getConfig } from './utils'
import { soundPlayer } from './sound'
import { voicePlayer } from './resource/voice'
import PluginState from './utils/PluginState'
import { CustomDictionaryStore } from './dictionaries/CustomDictionaryStore'
import { DictionaryCatalog } from './dictionaries/DictionaryCatalog'
import { parseDictionary } from './dictionaries/parser'
```

在 `activate` 开头用以下代码替换 `const pluginState = new PluginState(context)`：

```typescript
const customDictionaryStore = new CustomDictionaryStore(context.globalStorageUri.fsPath)
const dictionaryCatalog = new DictionaryCatalog(customDictionaryStore, path.join(context.extensionPath, 'assets', 'dicts'))
const pluginState = new PluginState(context, dictionaryCatalog)
if (customDictionaryStore.initializationError) {
  vscode.window.showWarningMessage(customDictionaryStore.initializationError)
}
```

在命令常量后增加 Quick Pick 条目类型：

```typescript
type DictionaryPickItem = vscode.QuickPickItem & {
  action?: 'import'
  dictionaryId?: string
}
```

- [ ] **Step 3: 替换词典切换命令并注册导入命令**

把原 `changeDict` 注册块替换为：

```typescript
vscode.commands.registerCommand('qwerty-learner-plus.changeDict', showDictionaryPicker),
vscode.commands.registerCommand('qwerty-learner-plus.importDictionary', importDictionary),
```

- [ ] **Step 4: 实现完整导入、Quick Pick 和删除函数**

在 `activate` 内、`initializeBar()` 前加入以下函数：

```typescript
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function importDictionary() {
  try {
    const selected = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      openLabel: '导入词典',
      filters: { 词典文件: ['json', 'txt', 'csv'] },
    })
    if (!selected || selected.length === 0) {
      return
    }

    const uri = selected[0]
    const fileName = path.basename(uri.fsPath)
    const content = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8')
    const words = parseDictionary(content, fileName)
    const defaultName = path.basename(fileName, path.extname(fileName))
    const inputName = await vscode.window.showInputBox({
      prompt: '请输入词典名称',
      value: defaultName,
      validateInput: (value) => (value.trim() === '' ? '词典名称不能为空' : null),
    })
    if (inputName === undefined) {
      return
    }

    const reservedNames = dictionaryCatalog.list().map((dictionary) => dictionary.name)
    const dictionary = customDictionaryStore.add(inputName, words, reservedNames)
    try {
      pluginState.dictKey = dictionary.id
    } catch (error) {
      customDictionaryStore.remove(dictionary.id)
      throw error
    }
    initializeBar()
    vscode.window.showInformationMessage(`已导入“${dictionary.name}”，共 ${words.length} 个词条。`)
  } catch (error) {
    vscode.window.showErrorMessage(`导入词典失败：${errorMessage(error)}`)
  }
}

function showDictionaryPicker() {
  const quickPick = vscode.window.createQuickPick<DictionaryPickItem>()
  quickPick.placeholder = `当前词典：${pluginState.dict.name}`
  quickPick.matchOnDescription = true
  quickPick.matchOnDetail = true

  const importItem: DictionaryPickItem = { label: '$(add) 导入词典…', action: 'import', alwaysShow: true }
  const dictionaryItems = dictionaryCatalog.list().map((dictionary): DictionaryPickItem => {
    const custom = customDictionaryStore.get(dictionary.id)
    return {
      label: dictionary.name,
      description: custom ? `自定义 · ${dictionary.length} 词` : `${dictionary.length} 词`,
      detail: dictionary.description,
      dictionaryId: dictionary.id,
      buttons: custom
        ? [{ iconPath: new vscode.ThemeIcon('trash'), tooltip: '删除自定义词典' }]
        : [],
    }
  })
  quickPick.items = [importItem].concat(dictionaryItems)

  quickPick.onDidAccept(async () => {
    const selected = quickPick.selectedItems[0]
    quickPick.hide()
    if (!selected) {
      return
    }
    if (selected.action === 'import') {
      await importDictionary()
      return
    }
    if (selected.dictionaryId) {
      try {
        pluginState.dictKey = selected.dictionaryId
        initializeBar()
      } catch (error) {
        vscode.window.showErrorMessage(`切换词典失败：${errorMessage(error)}`)
      }
    }
  })

  quickPick.onDidTriggerItemButton(async (event) => {
    const id = event.item.dictionaryId
    if (!id || !customDictionaryStore.get(id)) {
      return
    }
    quickPick.hide()
    await removeCustomDictionary(id)
  })
  quickPick.onDidHide(() => quickPick.dispose())
  quickPick.show()
}

async function removeCustomDictionary(id: string) {
  const dictionary = customDictionaryStore.get(id)
  if (!dictionary) {
    return
  }
  const confirmed = await vscode.window.showWarningMessage(
    `确定删除自定义词典“${dictionary.name}”吗？`,
    { modal: true, detail: '只会删除扩展保存的副本，不会修改源文件。' },
    '删除',
  )
  if (confirmed !== '删除') {
    return
  }

  const wasCurrent = pluginState.dictKey === id
  try {
    if (wasCurrent) {
      pluginState.dictKey = 'cet4'
    }
    customDictionaryStore.remove(id)
    if (wasCurrent) {
      initializeBar()
    }
    vscode.window.showInformationMessage(`已删除自定义词典“${dictionary.name}”。`)
  } catch (error) {
    vscode.window.showErrorMessage(`删除词典失败：${errorMessage(error)}`)
  }
}
```

- [ ] **Step 5: 删除旧选择项类型**

从 `src/typings/index.ts` 删除以下已不再引用的类型，保留 `Word` 和其余类型：

```typescript
export type DictPickItem = {
  label: string
  path: string
  key: string
  detail: string
}
```

- [ ] **Step 6: 运行全部静态检查和单元测试**

Run: `yarn test:unit && yarn lint && yarn compile && yarn test-compile`

Expected: 所有命令退出码为 0；没有 `DictPickItem`、`getDictFile` 或旧 `PluginState(context)` 调用残留。

- [ ] **Step 7: 提交用户界面接入**

```bash
git add package.json src/index.ts src/typings/index.ts
git commit -m "feat: add native dictionary import commands"
```

### Task 5: 完整回归和原生交互验证

**Files:**
- Verify: `src/dictionaries/parser.ts`
- Verify: `src/dictionaries/CustomDictionaryStore.ts`
- Verify: `src/dictionaries/DictionaryCatalog.ts`
- Verify: `src/index.ts`
- Verify: `src/utils/PluginState.ts`

- [ ] **Step 1: 准备三种手动测试文件**

在系统临时目录创建 `qwerty-import-json.json`：

```json
[
  { "name": "apple", "trans": ["苹果"], "usphone": "ˈæpəl", "ukphone": "ˈæpəl" },
  { "name": "banana", "trans": ["香蕉"] }
]
```

创建 `qwerty-import-txt.txt`：

```text
alpha
beta	第二个希腊字母
```

创建 `qwerty-import-csv.csv`：

```text
name,trans,usphone,ukphone
hello,"你好, 打招呼",həˈləʊ,həˈləʊ
world,世界,,
```

另创建 `broken.csv`：

```text
name,trans
"unclosed,value
```

- [ ] **Step 2: 启动扩展开发宿主并验证命令入口**

Run: 在 VS Code 中按 `F5` 启动 Extension Development Host。

执行 `Qwerty Learner Plus: Import Dictionary`，分别选择三个有效样本。

Expected: 系统原生文件选择器打开；名称可编辑；每次成功提示正确词条数并自动切换；翻译、音标和发音行为与内置词典一致。

- [ ] **Step 3: 验证取消、错误、重名和持久化**

重复导入同一个 JSON；用空名称尝试输入；取消文件选择和名称输入；导入 `broken.csv`；关闭并重新启动扩展开发宿主。

Expected: 重名生成 ` (2)`；空名称被输入框阻止；取消无提示且不改变状态；损坏 CSV 显示文件和行号且不留下新词典；重启后三个有效自定义词典仍在。

- [ ] **Step 4: 验证列表入口和删除行为**

执行 `Qwerty Learner Plus Change Dictionary`，从列表顶部导入一个词典；分别删除当前自定义词典和非当前自定义词典，再取消一次删除确认。

Expected: 当前词典删除后回退到 `CET-4`；非当前删除不改变练习状态；取消不删除；内置词典没有删除按钮；源样本文件内容和时间戳不变。

- [ ] **Step 5: 验证核心练习回归**

使用内置 `CET-4` 和一个自定义词典分别执行开始/暂停、输入、错误输入、上一词、下一词、章节切换、章节循环、隐藏单词和发音。

Expected: 与修改前行为一致，没有新增快捷键或界面窗口。

- [ ] **Step 6: 执行最终自动检查**

Run: `yarn test:unit && yarn lint && yarn compile && yarn test-compile && git diff --check`

Expected: 全部退出码为 0，没有空白错误。

- [ ] **Step 7: 检查最终变更范围**

Run: `git status --short && git diff --stat`

Expected: 只包含本计划列出的实现、测试和设计/计划文档；没有 `assets/dicts` 内置词典改动，没有临时样本、缓存或调试文件进入仓库。
