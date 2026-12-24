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
