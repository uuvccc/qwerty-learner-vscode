import * as vscode from 'vscode'
import {
  createPracticeTextEdit,
  formatPracticeText,
  FormattedPracticeText,
  PracticeTextContent,
} from './practiceText'

export default class EditorPracticeView {
  private editor: vscode.TextEditor | null = null
  private range: vscode.Range | null = null
  private formatted: FormattedPracticeText | null = null
  private content: PracticeTextContent | null = null
  private errorColor: string | undefined
  private errorDecoration: vscode.TextEditorDecorationType | null = null
  private queue: Promise<void> = Promise.resolve()
  private internalEdit = false
  private documentVersion = -1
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

  update(content: PracticeTextContent, errorColor?: string): Promise<void> {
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
      await this.applyPracticeText(formatPracticeText(this.content))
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
      this.documentVersion = -1
    })
  }

  handleSelectionChange(event: vscode.TextEditorSelectionChangeEvent): Promise<void> {
    if (
      this.internalEdit ||
      this.savePendingUri ||
      !this.content ||
      this.hidden ||
      !this.editor ||
      !this.range ||
      event.textEditor !== this.editor ||
      this.range.contains(event.selections[0].active)
    ) {
      return Promise.resolve()
    }

    // 文档版本变化说明选区移动来自输入或编辑，而不是手动移动光标。
    if (event.textEditor.document.version !== this.documentVersion) {
      this.documentVersion = event.textEditor.document.version
      return Promise.resolve()
    }

    return this.enqueue(async () => {
      if (vscode.window.activeTextEditor !== event.textEditor || !this.content) {
        return
      }
      await this.applyPracticeText(null)
      this.editor = event.textEditor
      await this.applyPracticeText(formatPracticeText(this.content))
    })
  }

  noteDocumentChange(document: vscode.TextDocument) {
    if (this.editor && this.editor.document.uri.toString() === document.uri.toString()) {
      this.documentVersion = document.version
    }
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
        const message = error instanceof Error ? error.message : String(error)
        vscode.window.showErrorMessage(`更新编辑器练习文本失败：${message}`)
      })
    return this.queue
  }

  private async applyPracticeText(next: FormattedPracticeText | null) {
    this.clearErrorDecoration()
    if (!this.editor) {
      this.range = null
      this.formatted = null
      return
    }

    const editor = this.editor
    const document = editor.document
    const current = this.range && this.formatted
      ? { offset: document.offsetAt(this.range.start), text: this.formatted.text }
      : null
    const insertionOffset = document.offsetAt(editor.selection.active)
    const nextText = next?.text ?? ''
    if (current && current.text === nextText) {
      this.renderErrorDecoration()
      return
    }

    const textEdit = createPracticeTextEdit(insertionOffset, current, nextText)
    const editRange = new vscode.Range(
      document.positionAt(textEdit.offset),
      document.positionAt(textEdit.offset + textEdit.length),
    )
    const edit = new vscode.WorkspaceEdit()
    edit.replace(document.uri, editRange, nextText)
    if (!await vscode.workspace.applyEdit(edit)) {
      throw new Error('VS Code 拒绝了文本编辑')
    }

    this.documentVersion = document.version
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
