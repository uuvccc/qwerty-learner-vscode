import * as fs from 'fs'
import * as https from 'https'
import * as path from 'path'
import * as vscode from 'vscode'
import { getConfig } from '../utils'

const REPOSITORY = 'uuvccc/qwerty-learner-vscode'
const RELEASES_PAGE_URL = `https://github.com/${REPOSITORY}/releases`
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${REPOSITORY}/releases/latest`
const USER_AGENT = 'qwerty-learner-plus-vscode'
const REQUEST_TIMEOUT = 15000
// 自动检查更新时两次检查之间的最小间隔
const CHECK_INTERVAL = 24 * 60 * 60 * 1000
const LAST_CHECK_KEY = 'update.lastCheckTime'
const SKIPPED_VERSION_KEY = 'update.skippedVersion'

export type UpdateMode = 'auto' | 'notify' | 'off'

interface ReleaseInfo {
  version: string
  vsixUrl: string
  htmlUrl: string
  /** 成功获取发布信息的地址序号：0 为直连，1 起为代理 */
  sourceIndex: number
}

interface GitHubAsset {
  name?: string
  browser_download_url?: string
}

interface GitHubRelease {
  tag_name?: string
  html_url?: string
  assets?: GitHubAsset[]
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/** 去掉 v 前缀并解析为数字数组，忽略预发布后缀，例如 v0.5.6-beta.1 -> [0, 5, 6] */
function parseVersion(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((part) => parseInt(part, 10) || 0)
}

/** a 大于 b 返回正数，相等返回 0，小于返回负数 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) {
      return diff
    }
  }
  return 0
}

/** 把用户填写的代理前缀规范化为 https://host/ 的形式 */
function normalizeProxy(prefix: string): string {
  let value = prefix.trim()
  if (!value) {
    return ''
  }
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`
  }
  if (!value.endsWith('/')) {
    value += '/'
  }
  return value
}

/** 直连地址在前，代理地址（前缀 + 原始地址）依次在后 */
function proxyCandidates(url: string, proxies: string[]): string[] {
  return [url, ...proxies.map((prefix) => `${prefix}${url}`)]
}

/** 查询 GitHub 上最新的正式版本及其 .vsix 下载地址，直连失败时依次尝试代理 */
async function fetchLatestRelease(proxies: string[]): Promise<ReleaseInfo> {
  const candidates = proxyCandidates(LATEST_RELEASE_API_URL, proxies)
  const failures: string[] = []
  for (let index = 0; index < candidates.length; index++) {
    try {
      const release = await fetchRelease(candidates[index])
      return { ...release, sourceIndex: index }
    } catch (error) {
      failures.push(`${index === 0 ? '直连' : '代理'}：${errorMessage(error)}`)
    }
  }
  throw new Error(failures.join('；'))
}

/** 请求指定的发布接口地址 */
function fetchRelease(url: string): Promise<Omit<ReleaseInfo, 'sourceIndex'>> {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
        timeout: REQUEST_TIMEOUT,
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.resume()
          reject(new Error(`GitHub 返回 HTTP ${response.statusCode}`))
          return
        }
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => (body += chunk))
        response.on('end', () => {
          try {
            const release = JSON.parse(body) as GitHubRelease
            const asset = (release.assets ?? []).find((item) => typeof item.name === 'string' && item.name.endsWith('.vsix'))
            if (!release.tag_name || !asset || !asset.browser_download_url) {
              reject(new Error('发布页中没有找到 .vsix 安装包'))
              return
            }
            resolve({
              version: release.tag_name.replace(/^v/i, ''),
              vsixUrl: asset.browser_download_url,
              htmlUrl: release.html_url ?? RELEASES_PAGE_URL,
            })
          } catch (error) {
            reject(error)
          }
        })
      },
    )
    request.on('timeout', () => request.destroy(new Error('请求超时')))
    request.on('error', reject)
  })
}

/** 下载文件并跟随 GitHub Release 的跳转 */
function downloadFile(url: string, destination: string, redirects = 5): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: REQUEST_TIMEOUT }, (response) => {
      const status = response.statusCode ?? 0
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume()
        if (redirects <= 0) {
          reject(new Error('下载跳转次数过多'))
          return
        }
        downloadFile(new URL(response.headers.location, url).toString(), destination, redirects - 1).then(resolve, reject)
        return
      }
      if (status !== 200) {
        response.resume()
        reject(new Error(`下载失败 (HTTP ${status})`))
        return
      }
      const file = fs.createWriteStream(destination)
      response.pipe(file)
      file.on('finish', () => file.close(() => resolve()))
      file.on('error', (error) => {
        file.close()
        reject(error)
      })
      response.on('error', reject)
    })
    request.on('timeout', () => request.destroy(new Error('下载超时')))
    request.on('error', reject)
  })
}

export default class Updater implements vscode.Disposable {
  private readonly context: vscode.ExtensionContext
  private autoCheckTimer: NodeJS.Timeout | undefined
  private checking = false

  constructor(context: vscode.ExtensionContext) {
    this.context = context
  }

  get currentVersion(): string {
    return String(this.context.extension.packageJSON.version)
  }

  /** 配置中的代理前缀列表，留空表示禁用代理回退 */
  private get proxies(): string[] {
    const value = getConfig('updateProxy')
    if (typeof value !== 'string' || !value.trim()) {
      return []
    }
    return value
      .split(',')
      .map(normalizeProxy)
      .filter((prefix) => prefix !== '')
  }

  /** 激活后延迟检查，避免影响插件启动 */
  scheduleAutoCheck(delay = 5000) {
    if (this.context.extensionMode !== vscode.ExtensionMode.Production) {
      return
    }
    this.autoCheckTimer = setTimeout(() => void this.check(false), delay)
    this.autoCheckTimer.unref()
  }

  /** manual 为 true 时忽略开关、检查间隔与跳过记录，并给出检查结果提示 */
  async check(manual: boolean) {
    if (this.checking || this.context.extensionMode !== vscode.ExtensionMode.Production) {
      return
    }
    const mode = getConfig('autoUpdate') as UpdateMode
    if (!manual && mode === 'off') {
      return
    }
    const lastCheck = this.context.globalState.get<number>(LAST_CHECK_KEY, 0)
    if (!manual && Date.now() - lastCheck < CHECK_INTERVAL) {
      return
    }

    this.checking = true
    try {
      const release = await fetchLatestRelease(this.proxies)
      await this.context.globalState.update(LAST_CHECK_KEY, Date.now())
      if (compareVersions(release.version, this.currentVersion) <= 0) {
        if (manual) {
          vscode.window.showInformationMessage(`Qwerty Learner Plus 已是最新版本 v${this.currentVersion}。`)
        }
        return
      }
      const skippedVersion = this.context.globalState.get<string>(SKIPPED_VERSION_KEY)
      if (!manual && skippedVersion === release.version) {
        return
      }
      if (manual || mode === 'notify') {
        await this.promptInstall(release)
      } else {
        await this.downloadAndInstall(release)
      }
    } catch (error) {
      if (manual) {
        const action = await vscode.window.showWarningMessage(`检查更新失败：${errorMessage(error)}`, '打开发布页')
        if (action) {
          void vscode.env.openExternal(vscode.Uri.parse(RELEASES_PAGE_URL))
        }
      }
    } finally {
      this.checking = false
    }
  }

  private async promptInstall(release: ReleaseInfo) {
    const action = await vscode.window.showInformationMessage(
      `Qwerty Learner Plus 有新版本 v${release.version}（当前 v${this.currentVersion}）`,
      '立即更新',
      '本次跳过',
      '稍后',
    )
    if (action === '立即更新') {
      await this.downloadAndInstall(release)
    } else if (action === '本次跳过') {
      await this.context.globalState.update(SKIPPED_VERSION_KEY, release.version)
    }
  }

  private async downloadAndInstall(release: ReleaseInfo) {
    const vsixPath = path.join(
      this.context.globalStorageUri.fsPath,
      'updates',
      `qwerty-learner-plus-${release.version}.vsix`,
    )
    const candidates = proxyCandidates(release.vsixUrl, this.proxies)
    // 发布信息是从哪个地址拿到的，就优先用哪个地址下载
    const order = Array.from(new Set([release.sourceIndex, ...candidates.map((_, index) => index)]))
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `正在下载 Qwerty Learner Plus v${release.version}` },
        async () => {
          await fs.promises.mkdir(path.dirname(vsixPath), { recursive: true })
          const failures: string[] = []
          for (const index of order) {
            try {
              await downloadFile(candidates[index], vsixPath)
              return
            } catch (error) {
              failures.push(`${index === 0 ? '直连' : '代理'}：${errorMessage(error)}`)
            }
          }
          throw new Error(failures.join('；'))
        },
      )
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(vsixPath))
      void fs.promises.unlink(vsixPath).catch(() => undefined)
      const action = await vscode.window.showInformationMessage(
        `Qwerty Learner Plus 已更新至 v${release.version}，重新加载窗口后生效。`,
        '重新加载窗口',
      )
      if (action) {
        await vscode.commands.executeCommand('workbench.action.reloadWindow')
      }
    } catch (error) {
      void fs.promises.unlink(vsixPath).catch(() => undefined)
      const action = await vscode.window.showErrorMessage(
        `更新 Qwerty Learner Plus 失败：${errorMessage(error)}`,
        '打开发布页',
      )
      if (action) {
        void vscode.env.openExternal(vscode.Uri.parse(release.htmlUrl))
      }
    }
  }

  dispose() {
    if (this.autoCheckTimer) {
      clearTimeout(this.autoCheckTimer)
      this.autoCheckTimer = undefined
    }
  }
}
