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
      await this.applyPracticeText(formatPracticeText(this.content), typedInput)
    })
  }

  /** 仅删除用户误输入到文档中的字符（练习文本本身不变） */
  discardTypedInput(typedInput: TypedInput): Promise<void> {
    return this.enqueue(async () => {
      const editor = this.editor
      if (this.savePendingUri || !editor) {
        return
      }
      const range = this.validTypedRange(editor.document, typedInput)
      if (!range) {
        return
      }
      if (await this.editDocument(editor, (builder) => builder.delete(range))) {
        this.renderErrorDecoration()
      }
    })
  }
  hide(): Promise<void> {
    this.content = null
    this.errorColor = undefined
    this.savePendingUri = null
    this.hidden = false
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

  private validTypedRange(document: vscode.TextDocument, typedInput: TypedInput) {
    const range = typedInput.range
    if (range.isEmpty || range.end.line >= document.lineCount) {
      return undefined
    }
    try {
      return document.getText(range) === typedInput.text ? range : undefined
    } catch {
      return undefined
    }
  }

  private async applyPracticeText(next: FormattedPracticeText | null, typedInput?: TypedInput) {
    this.clearErrorDecoration()
    const editor = this.editor
    if (!editor) {
      this.range = null
      this.formatted = null
      return
    }

    const document = editor.document
    const current = this.range && this.formatted
      ? { offset: document.offsetAt(this.range.start), text: this.formatted.text }
      : null
    const nextText = next?.text ?? ''
    const typedRange = typedInput ? this.validTypedRange(document, typedInput) : undefined
    const textUnchanged = current !== null && current.text === nextText

    if (textUnchanged && !typedRange) {
      this.renderErrorDecoration()
      return
    }

    const insertionOffset = document.offsetAt(editor.selection.active)
    const textEdit = createPracticeTextEdit(insertionOffset, current, nextText)
    const editRange = new vscode.Range(
      document.positionAt(textEdit.offset),
      document.positionAt(textEdit.offset + textEdit.length),
    )
    const writesText = !textUnchanged

    const applied = await this.editWithRetry(editor, (builder) => {
      if (typedRange) {
        builder.delete(typedRange)
      }
      if (!writesText) {
        return
      }
      if (textEdit.length > 0) {
        builder.replace(editRange, nextText)
      } else if (nextText) {
        builder.insert(editRange.start, nextText)
      }
    })

    if (!applied || !writesText) {
      this.renderErrorDecoration()
      return
    }

    if (!next) {
      this.range = null
      this.formatted = null
      return
    }

    this.range = new vscode.Range(
      document.positionAt(textEdit.offset),
      document.positionAt(textEdit.offset + next.text.length),
    )
    this.formatted = next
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
