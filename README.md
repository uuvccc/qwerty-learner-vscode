<div align=center>
<img  src="docs/logo.png" width="200px"/>
</div>

<h1 align="center">
 Qwerty Learner VSCode
</h1>

<p align="center">
  A word-memorization and English muscle-memory training app for keyboard workers — the VSCode slacking-off edition 🐟
</p>
<p align="center">
  <a href="https://github.com/Kaiyiwing/qwerty-learner-vscode/blob/master/LICENSE"><img src="https://img.shields.io/github/license/KaiyiWing/qwerty-learner-vscode" alt="License"></a>
  <a><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg"/></a>
  <a><img src="https://img.shields.io/badge/Powered%20by-VSCode-blue"/></a>
</p>

<div align=center>
<img  src="docs/Screenshot.png"/>
</div>

## 💡 Demo

<div align=center>
<img  src="docs/typing.gif"/>
</div>

## 📸 Install

[VSCode Plugin Market](https://marketplace.visualstudio.com/items?itemName=Kaiyi.qwerty-learner)

<br/>

This project is the VSCode extension version of [Qwerty Learner](https://github.com/Kaiyiwing/qwerty-learner); visit the original project for a better experience.

## ✨ How it works

Since VSC does not provide a Keypress callback, the implementation takes a somewhat clever approach: it listens for changes to the document the user is currently typing in, then deletes what the user typed. You can start the app on any code or document page to practice English typing; the extension automatically deletes the text you type, so it does not affect the document's content.

Known bug: when the user types quickly (especially pressing multiple keys at once), deletion may be incomplete — just delete the leftover input yourself.

## 🎛 Usage

### One-click start

**Mac** `Control + Shift + Q`

**Win** `Shift + Alt + Q` or `Control + Shift + Q`

You can start it with the shortcut in any document. Once started, the extension blocks your input to the document; just focus on the word in the status bar.

**⚠️ Remember to turn off the Chinese input method** — there is currently a bug when the Chinese input method is enabled, which will be fixed later.

### Selecting chapters and dictionaries

Open the VSCode command palette and filter by the "Qwerty" prefix to find the extension's built-in commands.

<div align=center>
<img  src="docs/command.png"/>
</div>

- Change Chapter — switch chapters
- Change Dictionary — switch dictionaries
- Start/Pause — toggle the extension on/off; equivalent to the one-click start shortcut
- Toggle Word Visibility — toggle whether the word is shown (dictation mode)
- Toggle Read Only Mode — toggle read-only mode
- Toggle Chapter Cycle Mode — chapter cycle mode
- Shuffle Word Order — randomly reorder the words of the current dictionary and restart from the first chapter

Command palette shortcut  
Mac: `cmd + shift + p`  
Win: `ctrl + shift + p`

### Quick configuration

Here are the shortcut configurations for enabling/disabling chapter cycle mode. Chapter cycle mode is disabled by default.

- **Mac**: use `Control + Shift + C` to enable/disable chapter cycle mode.
- **Win**: use `Shift + Alt + C` to enable/disable chapter cycle mode.

### Advanced configuration

Search for the keyword "Qwerty" in the settings panel to modify settings.

```json
"qwerty-learner.highlightWrongColor": {
  "type": "string",
  "default": "#EE3D11",
  "description": "Color of the word when input is wrong"
},
"qwerty-learner.highlightWrongDelay": {
  "type": "number",
  "default": 400,
  "description": "Delay before clearing input on error"
},
"qwerty-learner.keySound": {
  "type": "boolean",
  "default": true,
  "description": "Whether to enable key sounds"
},
"qwerty-learner.phonetic": {
  "type": "string",
  "enum": [
    "us",
    "uk",
    "close"
  ],
  "default": "close",
  "description": "Whether to show phonetics"
},
"qwerty-learner.chapterLength": {
  "type": "integer",
  "default": 20,
  "minimum": 1,
  "maximum": 100,
  "description": "Number of words per chapter"
},
"qwerty-learner.wordExerciseTime": {
  "type": "integer",
  "default": 1,
  "minimum": 1,
  "maximum": 100,
  "description": "Number of practice repetitions per word"
},
"qwerty-learner.readOnlyInterval": {
  "type": "number",
  "default": 5000,
  "description": "Word switching interval in read-only mode (ms)"
},
"qwerty-learner.voiceType": {
  "type": "string",
  "enum": [
    "us",
    "uk",
    "close"
  ],
  "default": "us",
  "description": "Whether to enable pronunciation"
},
"qwerty-learner.placeholder": {
  "type": "string",
  "enum": [
    "_",
    "*",
    "-",
    ""
  ],
  "default": "-",
  "description": "Placeholder when nothing is typed; empty means no placeholder (only effective when wordVisibility === true)"
},
"qwerty-learner.random": {
  "type": "boolean",
  "default": false,
  "description": "Whether to randomize word order within a chapter"
},
"qwerty-learner.chapterCycle": {
  "type": "boolean",
  "default": false,
  "description": "Whether to cycle chapters"
}
```

## 📕 Dictionary list

- CET-4
- CET-6
- GMAT
- GRE
- IELTS
- Postgraduate Entrance Exam (考研)
- TEM-4 (专四)
- TEM-8 (专八)
- Gaokao 3500 Words (高考 3500 词)
- SAT
- TOEFL
- Business English (商务英语)
- BEC
- Coder Dict
- JS: Array
- JS: Date
- JS: Global
- JS: Map & Set
- JS: Math
- JS: Number
- JS: Object
- JS: Promise
- JS: String
- Python: Built-in
- Python: array
- Python: date
- Python: file
- Python: class
- Python: set
- Python: math
- Python: string
- Python: system
- Java: ArrayList
- Java: Character
- Java: Hashmap
- Java: LinkedList
- Java: String
- Java: StringBuffer
- Linux
- C#: List API
- New Concept English 1 (新概念英语-1)
- New Concept English 2 (新概念英语-2)
- New Concept English 3 (新概念英语-3)
- New Concept English 4 (新概念英语-4)
- SAT en-en
- Essential Words
- Essential Words
- suffix word
- word roots1
- ...

## 🌟 Stargazers over time

[![Stargazers over time](https://starchart.cc/Kaiyiwing/qwerty-learner-vscode)](https://starchart.cc/Kaiyiwing/qwerty-learner-vscode)
