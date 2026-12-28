import * as vscode from 'vscode'
import path from 'path'
import { range } from 'lodash'
import { getConfig } from './utils'
import { soundPlayer } from './sound'
import { voicePlayer } from './resource/voice'
import PluginState from './utils/PluginState'
import EditorPracticeView, { TypedInput } from './editor/EditorPracticeView'
import { CustomDictionaryStore } from './dictionaries/CustomDictionaryStore'
import { DictionaryCatalog } from './dictionaries/DictionaryCatalog'
import { parseDictionary } from './dictionaries/parser'
import Updater from './update/Updater'

const PLAY_VOICE_COMMAND = 'qwerty-learner-plus.playVoice'
const PREV_WORD_COMMAND = 'qwerty-learner-plus.prevWord'
const NEXT_WORD_COMMAND = 'qwerty-learner-plus.nextWord'
const TOGGLE_TRANSLATION_COMMAND = 'qwerty-learner-plus.toggleTranslation'
const TOGGLE_DIC_NAME_COMMAND = 'qwerty-learner-plus.toggleDicName'
const TOGGLE_PRACTICE_TEXT_COMMAND = 'qwerty-learner-plus.togglePracticeText'
const SHUFFLE_DICT_COMMAND = 'qwerty-learner-plus.shuffleDictionary'
const PRACTICE_RUNNING_CONTEXT = 'qwertyLearnerPracticeRunning'

type DictionaryPickItem = vscode.QuickPickItem & {
  action?: 'import'
  dictionaryId?: string
}

let editorPracticeView: EditorPracticeView | undefined

export function deactivate() {
  return editorPracticeView?.hide()
}

export function activate(context: vscode.ExtensionContext) {
  const customDictionaryStore = new CustomDictionaryStore(context.globalStorageUri.fsPath)
  const dictionaryCatalog = new DictionaryCatalog(customDictionaryStore, path.join(context.extensionPath, 'assets', 'dicts'))
  const pluginState = new PluginState(context, dictionaryCatalog)
  if (customDictionaryStore.initializationError) {
    vscode.window.showWarningMessage(customDictionaryStore.initializationError)
  }

  const practiceView = new EditorPracticeView()
  editorPracticeView = practiceView
  const updater = new Updater(context)
  void vscode.commands.executeCommand('setContext', PRACTICE_RUNNING_CONTEXT, false)

  vscode.workspace.onDidChangeTextDocument((e) => {
    if (practiceView.isInternalEdit || !pluginState.isStart || practiceView.isHidden) {
      return
    }

    if (pluginState.readOnlyMode) {
      return
    }

    const { uri } = e.document
    // 避免破坏配置文件
    if (uri.scheme.indexOf('vscode') !== -1) {
      return
    }

    const { range, text, rangeLength } = e.contentChanges[0]
    // 忽略删除、换行与多段替换
    if (text === '' || text.includes('\n') || rangeLength > 1) {
      return
    }
    // 自动闭合引号/括号时可能一次插入多个字符，需要一起删除
    const typedInput: TypedInput = {
      range: new vscode.Range(range.start, new vscode.Position(range.start.line, range.start.character + text.length)),
      text,
    }
    if (pluginState.hasWrong) {
      void practiceView.discardTypedInput(typedInput)
      return
    }
    soundPlayer('click')
    // 多字符插入（如自动闭合的引号）只取第一个字符作为实际输入
    const inputContent = pluginState.getCurrentInputBarContent(text[0])
    const compareResult = pluginState.compareResult
    if (compareResult === -2) {
      // 用户完成单词输入
      soundPlayer('success')
      pluginState.finishWord()
      initializePractice(typedInput)
    } else if (compareResult >= 0) {
      renderPractice(inputContent, pluginState.highlightWrongColor, typedInput)
      pluginState.wrongInput()
      soundPlayer('wrong')
      setTimeout(() => {
        pluginState.clearWrong()
        initializePractice()
      }, pluginState.highlightWrongDelay)
    } else {
      renderPractice(inputContent, undefined, typedInput)
    }
  })

  vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('qwerty-learner-plus.placeholder')) {
      pluginState.placeholder = getConfig('placeholder')
      initializePractice()
    }

    if (event.affectsConfiguration('qwerty-learner-plus.chapterLength')) {
      pluginState.chapterLength = getConfig('chapterLength')
      initializePractice()
    }
  })

  vscode.window.onDidChangeActiveTextEditor((editor) => {
    if (!pluginState.isStart) {
      return
    }
    if (!editor) {
      void practiceView.hide()
      return
    }
    renderPractice()
  })

  vscode.workspace.onWillSaveTextDocument((event) => {
    if (pluginState.isStart) {
      event.waitUntil(practiceView.beforeSave(event.document))
    }
  })

  vscode.workspace.onDidSaveTextDocument((document) => {
    if (pluginState.isStart) {
      void practiceView.afterSave(document)
    }
  })

  vscode.workspace.onDidCloseTextDocument((document) => {
    if (pluginState.isStart && practiceView.containsDocument(document)) {
      void practiceView.hide()
    }
  })

  // 注册 vscode commands
  context.subscriptions.push(
    updater,
    vscode.commands.registerCommand('qwerty-learner-plus.checkUpdates', () => updater.check(true)),
    ...[
      vscode.commands.registerCommand('qwerty-learner-plus.start', () => {
        pluginState.isStart = !pluginState.isStart
        if (pluginState.isStart && !vscode.window.activeTextEditor) {
          pluginState.isStart = false
          vscode.window.showWarningMessage('请先打开一个文本编辑器，再开始打字练习。')
          return
        }
        void vscode.commands.executeCommand('setContext', PRACTICE_RUNNING_CONTEXT, pluginState.isStart)
        if (pluginState.isStart) {
          initializePractice()
          if (pluginState.readOnlyMode) {
            setUpReadOnlyInterval()
          }
        } else {
          removeReadOnlyInterval()
          void practiceView.hide()
        }
      }),
      vscode.commands.registerCommand('qwerty-learner-plus.changeChapter', async () => {
        const inputChapter = await vscode.window.showQuickPick(
          range(1, pluginState.totalChapters + 1).map((i) => i.toString()),
          { placeHolder: `当前章节: ${pluginState.chapter + 1}   共 ${pluginState.totalChapters}章节` },
        )
        if (inputChapter !== undefined) {
          pluginState.chapter = parseInt(inputChapter) - 1
          initializePractice()
        }
      }),
      vscode.commands.registerCommand('qwerty-learner-plus.changeDict', showDictionaryPicker),
      vscode.commands.registerCommand('qwerty-learner-plus.importDictionary', importDictionary),
      vscode.commands.registerCommand(SHUFFLE_DICT_COMMAND, () => {
        pluginState.shuffleDictionary()
        if (pluginState.isStart) {
          initializePractice()
        }
        vscode.window.showInformationMessage(`已重新随机「${pluginState.dict.name}」的单词顺序，并从第一章开始练习。`)
      }),
      vscode.commands.registerCommand('qwerty-learner-plus.toggleWordVisibility', () => {
        pluginState.wordVisibility = !pluginState.wordVisibility
        initializePractice()
      }),
      vscode.commands.registerCommand('qwerty-learner-plus.toggleReadOnlyMode', () => {
        pluginState.readOnlyMode = !pluginState.readOnlyMode
        if (pluginState.readOnlyMode) {
          setUpReadOnlyInterval()
        } else {
          removeReadOnlyInterval()
        }
      }),
      vscode.commands.registerCommand(PLAY_VOICE_COMMAND, playVoice),
      vscode.commands.registerCommand(TOGGLE_TRANSLATION_COMMAND, () => {
        pluginState.toggleTranslation()
        initializePractice()
      }),
      vscode.commands.registerCommand(TOGGLE_DIC_NAME_COMMAND, () => {
        pluginState.toggleDictName()
        renderPractice()
      }),
      vscode.commands.registerCommand(TOGGLE_PRACTICE_TEXT_COMMAND, () => {
        if (!pluginState.isStart) {
          return
        }
        const hidden = !practiceView.isHidden
        practiceView.setHidden(hidden)
        if (!hidden) {
          renderPractice()
        }
      }),
      vscode.commands.registerCommand(PREV_WORD_COMMAND, () => {
        pluginState.prevWord()
        initializePractice()
      }),
      vscode.commands.registerCommand(NEXT_WORD_COMMAND, () => {
        pluginState.nextWord()
        initializePractice()
      }),
      vscode.commands.registerCommand('qwerty-learner-plus.toggleChapterCycleMode', () => {
        pluginState.chapterCycleMode = !pluginState.chapterCycleMode
        if (pluginState.chapterCycleMode) {
          vscode.window.showInformationMessage('章节循环模式已开启')
        } else {
          vscode.window.showInformationMessage('章节循环模式已关闭')
        }
      }),
      vscode.languages.registerHoverProvider('*', {
        provideHover(document, position) {
          const hoverRange = practiceView.getHoverRange(document, position)
          if (!hoverRange) {
            return undefined
          }
          const actions = new vscode.MarkdownString(
            `[上一词](command:${PREV_WORD_COMMAND})  |  [播放发音](command:${PLAY_VOICE_COMMAND})  |  ` +
              `[下一词](command:${NEXT_WORD_COMMAND})\n\n[显示/隐藏翻译](command:${TOGGLE_TRANSLATION_COMMAND})  |  ` +
              `[显示/隐藏词典名](command:${TOGGLE_DIC_NAME_COMMAND})  |  [重排单词顺序](command:${SHUFFLE_DICT_COMMAND})`,
          )
          actions.isTrusted = true
          return new vscode.Hover(actions, hoverRange)
        },
      }),
    ],
  )

  updater.scheduleAutoCheck()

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
      initializePractice()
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
        buttons: custom ? [{ iconPath: new vscode.ThemeIcon('trash'), tooltip: '删除自定义词典' }] : [],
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
          initializePractice()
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
        initializePractice()
      }
      vscode.window.showInformationMessage(`已删除自定义词典“${dictionary.name}”。`)
    } catch (error) {
      vscode.window.showErrorMessage(`删除词典失败：${errorMessage(error)}`)
    }
  }

  function initializePractice(typedInput?: TypedInput) {
    renderPractice(pluginState.getInitialInputBarContent(), undefined, typedInput)
    playVoice()
  }
  function renderPractice(input = pluginState.getInitialInputBarContent(), errorColor?: string, typedInput?: TypedInput) {
    if (!pluginState.isStart) {
      return
    }
    const translation = pluginState.getInitialTranslationBarContent()
    void practiceView.update(
      {
        word: pluginState.getInitialWordBarContent(),
        input,
        phonetic: pluginState.getInitialPlayVoiceBarContent(),
        translation,
      },
      errorColor,
      typedInput,
    )
  }
  function playVoice() {
    if (pluginState.shouldPlayVoice) {
      pluginState.voiceLock = true
      voicePlayer(pluginState.currentWord.name, () => {
        pluginState.voiceLock = false
      })
    }
  }

  function setUpReadOnlyInterval() {
    if (!pluginState.readOnlyIntervalId) {
      pluginState.readOnlyIntervalId = setInterval(() => {
        pluginState.finishWord()
        initializePractice()
      }, pluginState.readOnlyInterval)
    }
  }
  function removeReadOnlyInterval() {
    if (pluginState.readOnlyIntervalId) {
      clearInterval(pluginState.readOnlyIntervalId)
      pluginState.readOnlyIntervalId = null
    }
  }
}
