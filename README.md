<div align=center>
<img src="docs/logo.png" width="200px"/>
</div>

<h1 align="center">Qwerty Learner Plus</h1>

<p align="center">
  Memorize words and build English muscle memory without leaving your editor — the VS Code slacking-off edition 🐟
</p>

<p align="center">
  <a href="https://github.com/uuvccc/qwerty-learner-vscode/blob/master/LICENSE"><img src="https://img.shields.io/github/license/uuvccc/qwerty-learner-vscode" alt="License"></a>
  <img src="https://img.shields.io/badge/version-0.5.7-blue" alt="Version">
  <a href="https://github.com/uuvccc/qwerty-learner-vscode/pulls"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs welcome"></a>
  <img src="https://img.shields.io/badge/Powered%20by-VS%20Code-blue" alt="Powered by VS Code">
</p>

<div align=center>
<img src="docs/Screenshot.png"/>
</div>

**Qwerty Learner Plus** is a fork of [Qwerty Learner for VS Code](https://github.com/Kaiyiwing/qwerty-learner-vscode), which in turn is the editor edition of [Qwerty Learner](https://github.com/Kaiyiwing/qwerty-learner). Practice happens directly inside the file you are editing: a small practice block shows the current word, and everything you type is captured and removed automatically.

## Features

- **Practice in any editor** — the practice block is inserted at your caret and cleaned up automatically.
- **183 built-in dictionaries** — Chinese and international exams, school textbooks, programming APIs, Japanese/German and more.
- **Import your own dictionaries** — JSON, TXT or CSV, stored as reusable custom dictionaries.
- **Inline controls** — hover the practice block for previous/next word, pronunciation, translation, dictionary name and shuffle actions.
- **Word visibility / dictation mode** — hide the word and type from memory, with a configurable placeholder.
- **Read-only mode** — auto-advance words on a timer without capturing any input.
- **Chapter cycle mode** — repeat the current chapter instead of moving on.
- **Random word order** — shuffle within a chapter, or permanently reshuffle a whole dictionary with a new seed each time.
- **Pronunciation and key sounds** — US/UK phonetics, online pronunciation audio and key sound effects.
- **Automatic updates** — checks GitHub Releases daily, with optional proxy fallback for restricted networks.

## Install

1. Open VS Code, run **Extensions: Install from VSIX...** from the command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
2. Select the latest `qwerty-learner-plus-*.vsix` from the [Releases page](https://github.com/uuvccc/qwerty-learner-vscode/releases).
3. Reload the window.

The original (non-Plus) extension is still available on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Kaiyi.qwerty-learner).

## Quick start

Open any text document, then press:

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Start / pause practice | `Shift+Alt+Q` or `Ctrl+Shift+Q` | `Ctrl+Shift+Q` |
| Toggle chapter cycle mode | `Shift+Alt+C` | `Ctrl+Shift+C` |
| Hide / show practice text (while practicing) | `Esc` | `Esc` |

A practice block like this appears at your caret:

```text
< CET-4 chp.1  1/20  abandon >  | abandon
/əˈbændən/  v. 放弃；抛弃
```

Put the caret in a text editor first (the extension warns if no editor is open). Type the displayed word — your keystrokes appear after `|` and are removed automatically, so your file content never changes. Use `Esc` to hide the block without stopping the session.

> **Tip:** turn off any Chinese/Japanese IME while practicing — the extension relies on raw document changes and cannot handle IME composition reliably.

## Commands

Open the command palette and filter by `Qwerty`:

| Command | Description |
| --- | --- |
| Start / Pause | Toggle the practice session (same as the shortcut). |
| Change Chapter | Jump to any chapter of the current dictionary. |
| Change Dictionary | Pick a dictionary, import a new one, or delete a custom one. |
| Import Dictionary | Import a `.json`, `.txt` or `.csv` file as a custom dictionary. |
| Shuffle Word Order | Randomly reshuffle the current dictionary and restart from chapter 1. |
| Toggle Word Visibility | Hide the word (dictation mode) or show it again. |
| Toggle Read Only Mode | Auto-advance words on a timer without typing. |
| Toggle Chapter Cycle Mode | Keep repeating the current chapter. |
| Previous Word / Next Word | Move through the word list manually. |
| Play Voice | Replay the pronunciation of the current word. |
| Toggle Translation | Show or hide the translation line. |
| Toggle Dictionary Name | Show or hide the dictionary name in the practice block. |
| Show / Hide Practice Text | Temporarily hide the block (`Esc`). |
| Check Updates | Check GitHub Releases for a newer version. |

### Inline controls

While practicing, hovering the practice block shows clickable links for **previous word**, **play pronunciation**, **next word**, **show/hide translation**, **show/hide dictionary name**, and **shuffle word order**. The same actions for navigation, pronunciation, translation and dictionary name are also available as editor title buttons.

## Dictionaries

### Built-in dictionaries

The extension ships with **183 dictionaries** covering:

- **China exams** — CET-4/6, postgraduate entrance exam (考研), TEM-4/8, Gaokao 3500, PETS, self-study exams, and related word lists.
- **International exams** — IELTS, TOEFL, GRE, GMAT, SAT, PTE, TOEIC, BEC and business English.
- **School textbooks** — PEP, WaiYanShe, BeiShi, EF levels and other primary/junior/senior collections.
- **Programming** — JavaScript, Python, Java, Go, C#, SQL, Node.js, Linux commands and general IT vocabulary.
- **Other languages** — Japanese (JLPT N1–N5) and German.
- **Sentence and vocabulary lists** — New Concept English, Oxford 5000, 4000 Essential English Words and more.

Dictionary data lives in [`assets/dicts`](assets/dicts) and follows the same format as the original Qwerty Learner, so the word lists can be shared between the web app and the extension.

### Import a custom dictionary

Run **Qwerty Learner Plus: Import Dictionary** (or use the import item at the top of the dictionary picker). Supported formats:

**JSON** — top-level array of objects; `name` is required, `trans`, `usphone` and `ukphone` are optional:

```json
[
  {
    "name": "abandon",
    "trans": ["v. 放弃；抛弃"],
    "usphone": "əˈbændən",
    "ukphone": "əˈbændən"
  }
]
```

**TXT** — one word per line, optionally followed by a tab and a translation:

```text
abandon	v. 放弃；抛弃
ability	n. 能力
```

**CSV** — with or without a header row. Recognized headers are `name`/`word`, `trans`/`translation`, `usphone` and `ukphone`; without a header the column order is `word, translation, usphone, ukphone`. Quoted fields are supported.

Imported dictionaries are copied into the extension's global storage and appear in the picker as **自定义 (custom)** dictionaries. To remove one, open the dictionary picker and click the trash button next to it — only the stored copy is deleted, never your source file. Duplicate names are automatically suffixed, e.g. `My Words (2)`.

### Reshuffle a dictionary

**Shuffle Word Order** generates a new random seed for the current dictionary, reorders all of its words, and restarts from chapter 1. The seed is saved in global state, so the shuffled order survives window reloads and restarts until you shuffle again. To get a random order *inside each chapter* without reordering the whole book, enable `qwerty-learner-plus.random` instead.

## Configuration

Search for `Qwerty` in Settings, or edit `settings.json` directly. All keys are prefixed with `qwerty-learner-plus.`.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `keySound` | boolean | `true` | Play a sound for keystrokes, mistakes and completed words. |
| `phonetic` | `us` \| `uk` \| `close` | `close` | Which phonetic transcription to show. |
| `voiceType` | `us` \| `uk` \| `close` | `us` | Which pronunciation to play; `close` disables audio. |
| `chapterLength` | integer (1–100) | `20` | Number of words per chapter. |
| `wordExerciseTime` | integer (1–100) | `1` | How many times each word must be typed before advancing. |
| `highlightWrongColor` | string | `#EE3D11` | Color used for wrong input. |
| `highlightWrongDelay` | number | `400` | Delay (ms) before clearing wrong input. |
| `readOnlyInterval` | number | `5000` | Word switching interval (ms) in read-only mode. |
| `placeholder` | `_` \| `*` \| `-` \| `""` | `-` | Placeholder for untyped letters; only used when the word is hidden. |
| `random` | boolean | `false` | Randomize word order inside each chapter. |
| `autoUpdate` | `auto` \| `notify` \| `off` | `notify` | Download and install updates automatically, only notify, or disable automatic checks. |
| `updateProxy` | string | `https://gh-proxy.com/` | Proxy prefix(es) used when GitHub is unreachable, comma-separated. The original URL is appended after the prefix. |

For example:

```json
{
  "qwerty-learner-plus.chapterLength": 30,
  "qwerty-learner-plus.random": true,
  "qwerty-learner-plus.placeholder": "_"
}
```

## How it works

VS Code does not expose a global keypress callback, so the extension listens for `onDidChangeTextDocument` instead. It writes a practice block at your caret, watches the inserted characters, and deletes them in the same edit transaction. Because of that design:

- The practice block is **anchored where it was inserted** and does not follow the cursor afterwards.
- Before saving, the block is removed; it is re-inserted after the save completes, so saved files never contain practice text.
- Documents whose URI contains `vscode` (settings, keybindings, etc.) and input containing newlines are ignored on purpose.
- Keypresses are inferred from document changes, so a fast typist or an IME can occasionally leave characters behind — delete any leftovers manually.

## Development

```bash
yarn install        # install dependencies
yarn compile        # webpack development build
yarn watch          # rebuild on change
yarn lint           # eslint
yarn test:unit      # compile and run the unit tests
yarn vsce:publish   # package the extension into a .vsix
```

Press `F5` in VS Code to launch an Extension Development Host with the local build.

## Credits and license

Built on top of [Qwerty Learner](https://github.com/Kaiyiwing/qwerty-learner) and [qwerty-learner-vscode](https://github.com/Kaiyiwing/qwerty-learner-vscode). Dictionary data is shared with the original project.

[MIT](LICENSE)
