import * as vscode from 'vscode'
import {
  createPracticeTextEdit,
  formatPracticeText,
  FormattedPracticeText,
  PracticeTextContent,
} from './practiceText'

export interface TypedInput {
  range: vscode.Range
  text: string
}

export default class EditorPracticeView {
  private editor: vscode.TextEditor | null = null
  private range: vscode.Range | null = null
  private formatted: FormattedPracticeText | null = null
  private content: PracticeTextContent | null = null
  private errorColor: string | undefined
  private errorDecoration: vscode.TextEditorDecorationType | null = null
  private queue: Promise<void> = Promise.resolve()
  private internalEdit = false
  private savePendingUri: string | null = null
  private hidden = false
  private pendingTyped = ''
  private lastTyped: TypedInput | null = null

  get isInternalEdit() {
    return this.internalEdit
  }

  get isHidden() {
    return this.hidden
  }

  /** 临时隐藏练习文本（保留练习状态），hidden 为 false 时由调用方重新渲染 */
  setHidden(hidden: boolean) {
    if (this.hidden === hidden) {
      return
    }
    this.hidden = hidden
    if (hidden) {
      void this.enqueue(async () => {
        await this.applyPracticeText(null)
      })
    }
  }

  update(content: PracticeTextContent, errorColor?: string, typedInput?: TypedInput): Promise<void> {
    this.content = content
    this.errorColor = errorColor
    this.trackTypedInput(typedInput)
    return this.enqueue(async () => {
      if (this.savePendingUri || !this.content || this.hidden) {
        return
      }
      const editor = vscode.window.activeTextEditor
      if (!editor) {
        await this.applyPracticeText(null)
        this.editor = null
        return
      }
      if (this.editor && this.editor !== editor) {
        await this.applyPracticeText(null)
      }
      this.editor = editor
      await this.applyPracticeText(formatPracticeText(this.content))
    })
  }

  /** 仅删除用户误输入到文档中的字符（练习文本本身不变） */
  discardTypedInput(typedInput: TypedInput): Promise<void> {
    this.trackTypedInput(typedInput)
    return this.enqueue(async () => {
      if (this.savePendingUri || !this.editor) {
        return
      }
      await this.applyPracticeText(this.formatted)
    })
  }

  hide(): Promise<void> {
    this.content = null
    this.errorColor = undefined
    this.savePendingUri = null
    this.hidden = false
    this.pendingTyped = ''
    this.lastTyped = null
    return this.enqueue(async () => {
      await this.applyPracticeText(null)
      this.editor = null
    })
  }

  containsDocument(document: vscode.TextDocument) {
    return this.editor !== null && this.editor.document.uri.toString() === document.uri.toString()
  }

  getHoverRange(document: vscode.TextDocument, position: vscode.Position) {
    if (!this.range || this.savePendingUri || !this.containsDocument(document) || !this.range.contains(position)) {
      return undefined
    }
    return this.range
  }

  beforeSave(document: vscode.TextDocument): Promise<readonly vscode.TextEdit[]> {
    if (!this.content || this.hidden) {
      return Promise.resolve([])
    }
    const uri = document.uri.toString()
    const currentUri = this.editor?.document.uri.toString()
    const activeUri = vscode.window.activeTextEditor?.document.uri.toString()
    if (currentUri !== uri && activeUri !== uri) {
      return Promise.resolve([])
    }

    this.savePendingUri = uri
    return this.queue.then(() => {
      if (!this.range || !this.containsDocument(document)) {
        return []
      }
      const edit = vscode.TextEdit.delete(this.range)
      this.range = null
      this.formatted = null
      this.clearErrorDecoration()
      return [edit]
    })
  }

  afterSave(document: vscode.TextDocument): Promise<void> {
    if (this.savePendingUri !== document.uri.toString()) {
      return Promise.resolve()
    }
    return this.enqueue(async () => {
      this.savePendingUri = null
      if (!this.content || this.hidden) {
        this.editor = null
        return
      }
      const editor = vscode.window.activeTextEditor
      if (!editor) {
        this.editor = null
        return
      }
      this.editor = editor
      await this.applyPracticeText(formatPracticeText(this.content))
    })
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        this.internalEdit = true
        try {
          await operation()
        } finally {
          this.internalEdit = false
        }
      })
      .catch((error: unknown) => {
        console.error('[qwerty-learner-plus] 更新编辑器练习文本失败', error)
      })
    return this.queue
  }

  /** 把一次文本变更和“删除误输入字符”合并到同一个编辑器编辑中，避免并发编辑被 VS Code 拒绝 */
  private editDocument(editor: vscode.TextEditor, plan: (builder: vscode.TextEditorEdit) => void): Promise<boolean> {
    return Promise.resolve(
      editor.edit(plan, { undoStopBefore: false, undoStopAfter: false }),
    ).then(
      (applied) => applied,
      () => false,
    )
  }

  /** 偶发的编辑拒绝重试一次，仍失败则等下一次按键重新渲染 */
  private async editWithRetry(editor: vscode.TextEditor, plan: (builder: vscode.TextEditorEdit) => void) {
    if (await this.editDocument(editor, plan)) {
      return true
    }
    return this.editDocument(editor, plan)
  }

  private trackTypedInput(typedInput?: TypedInput) {
    if (!typedInput) {
      return
    }
    this.pendingTyped += typedInput.text
    this.lastTyped = typedInput
  }

  /**
   * 计算仍需从文档中删除的误输入字符。
   * 优先按“练习文本末尾 + 累计输入”定位，避免快速输入时旧范围失效后字符残留。
   */
  private resolvePendingRange(editor: vscode.TextEditor, current: { offset: number; text: string } | null) {
    const pending = this.pendingTyped
    if (!pending || pending.includes('\n')) {
      return undefined
    }
    const document = editor.document
    const start = current ? current.offset + current.text.length : document.offsetAt(editor.selection.active)
    try {
      const range = new vscode.Range(document.positionAt(start), document.positionAt(start + pending.length))
      if (!range.isEmpty && document.getText(range) === pending) {
        return range
      }
    } catch {
      // 偏移越界时退回到记录的原始位置
    }

    const last = this.lastTyped
    if (last) {
      try {
        if (!last.range.isEmpty && document.getText(last.range) === last.text) {
          return last.range
        }
      } catch {
        // 忽略失效范围
      }
    }
    return undefined
  }

  /** 从文档读取当前练习文本的真实内容，避免记录长度与实际内容不一致 */
  private readCurrentBlock(document: vscode.TextDocument) {
    if (!this.range) {
      return null
    }
    try {
      const text = document.getText(this.range)
      return text ? { offset: document.offsetAt(this.range.start), text } : null
    } catch {
      return null
    }
  }

  private mergeIntervals(intervals: Array<[number, number]>) {
    const sorted = intervals.slice().sort((a, b) => a[0] - b[0])
    const merged: Array<[number, number]> = []
    for (const interval of sorted) {
      const last = merged[merged.length - 1]
      if (last && interval[0] <= last[1]) {
        last[1] = Math.max(last[1], interval[1])
      } else {
        merged.push([interval[0], interval[1]])
      }
    }
    return merged
  }

  private async applyPracticeText(next: FormattedPracticeText | null) {
    this.clearErrorDecoration()
    const editor = this.editor
    if (!editor) {
      this.range = null
      this.formatted = null
      return
    }

    const document = editor.document
    const current = this.readCurrentBlock(document)
    // VS Code 会把插入文本的换行统一成文档自身的 EOL，这里先归一化，避免长度与实际内容不一致
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'
    const nextText = next ? next.text.replace(/\n/g, eol) : ''
    const writesText = current === null || current.text !== nextText

    const textEdit = createPracticeTextEdit(document.offsetAt(editor.selection.active), current, nextText)
    let editStart = textEdit.offset
    let editEnd = textEdit.offset + textEdit.length

    const removals: Array<[number, number]> = []
    const typedRange = this.resolvePendingRange(editor, current)
    if (typedRange) {
      removals.push([document.offsetAt(typedRange.start), document.offsetAt(typedRange.end)])
    }
    let caretRegionUsed = false
    if (current && this.pendingTyped) {
      // 光标紧跟在练习文本之后时，光标前的内容就是刚敲进的字符
      const blockEnd = current.offset + current.text.length
      const caret = document.offsetAt(editor.selection.active)
      if (caret > blockEnd && caret - blockEnd <= 16) {
        const gap = document.getText(new vscode.Range(document.positionAt(blockEnd), document.positionAt(caret)))
        if (gap && !gap.includes('\n')) {
          removals.push([blockEnd, caret])
          caretRegionUsed = true
        }
      }
    }

    // 落在练习文本内部的误输入需要合并进替换区间，避免重叠编辑被拒绝
    const inner = removals.filter(([start, end]) => start < editEnd && end > editStart)
    if (inner.length > 0) {
      editStart = Math.min(editStart, ...inner.map(([start]) => start))
      editEnd = Math.max(editEnd, ...inner.map(([, end]) => end))
      inner.forEach((interval) => removals.splice(removals.indexOf(interval), 1))
    }

    if (!writesText && removals.length === 0) {
      this.renderErrorDecoration()
      return
    }

    const deleteRanges = this.mergeIntervals(removals).map(
      ([start, end]) => new vscode.Range(document.positionAt(start), document.positionAt(end)),
    )

    const applied = await this.editWithRetry(editor, (builder) => {
      deleteRanges.forEach((range) => builder.delete(range))
      if (!writesText) {
        return
      }
      if (editEnd > editStart) {
        builder.replace(new vscode.Range(document.positionAt(editStart), document.positionAt(editEnd)), nextText)
      } else if (nextText) {
        builder.insert(document.positionAt(editStart), nextText)
      }
    })

    if (!applied) {
      this.renderErrorDecoration()
      return
    }

    if (typedRange || caretRegionUsed || !this.pendingTyped) {
      this.pendingTyped = ''
      this.lastTyped = null
    }

    if (!writesText) {
      this.renderErrorDecoration()
      return
    }

    if (!next) {
      this.range = null
      this.formatted = null
      return
    }

    this.range = new vscode.Range(
      document.positionAt(editStart),
      document.positionAt(editStart + nextText.length),
    )
    this.formatted = { ...next, text: nextText }
    if (vscode.window.activeTextEditor === editor) {
      editor.selection = new vscode.Selection(this.range.end, this.range.end)
    }
    this.renderErrorDecoration()
  }

  private renderErrorDecoration() {
    if (!this.errorColor || !this.editor || !this.range || !this.formatted || this.formatted.inputLength === 0) {
      return
    }
    const document = this.editor.document
    const practiceOffset = document.offsetAt(this.range.start)
    const inputRange = new vscode.Range(
      document.positionAt(practiceOffset + this.formatted.inputOffset),
      document.positionAt(practiceOffset + this.formatted.inputOffset + this.formatted.inputLength),
    )
    this.errorDecoration = vscode.window.createTextEditorDecorationType({ color: this.errorColor })
    this.editor.setDecorations(this.errorDecoration, [inputRange])
  }

  private clearErrorDecoration() {
    this.errorDecoration?.dispose()
    this.errorDecoration = null
  }
}
