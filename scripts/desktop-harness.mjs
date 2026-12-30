/**
 * Isolated DSH desktop launcher for local acceptance checks.
 *
 * DSH 0.3 opens a separate `welcome.html` window on a fresh Electron profile.
 * That window is the login/welcome screen; it is not the plugin UI. Hide it
 * before it is shown and call DSH's own `dshWelcome.skip()` so the main
 * `dsh-app://app` window becomes ready without a visible login prompt.
 *
 * Tested against the Windows DSH 0.3.0-rc.1 through rc.3 welcome bridge.
 */
import { _electron } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export function desktopExecutable() {
  if(process.env.DSH_DESKTOP_EXECUTABLE)return process.env.DSH_DESKTOP_EXECUTABLE
  if(process.platform==='darwin')return '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
  if(process.platform!=='win32')throw Error('请用 DSH_DESKTOP_EXECUTABLE 指定桌面可执行文件')
  return join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')
}

export async function hideWelcomeWindow(app) {
  await app.evaluate(({ BrowserWindow }) => {
    const show = BrowserWindow.prototype.show
    BrowserWindow.prototype.show = function (...args) {
      try {
        if (this.webContents.getURL().includes('welcome.html')) return
      } catch {
        // The window may not have a web contents yet.
      }
      return show.apply(this, args)
    }
  })
}

export async function waitForWindow(app, predicate, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const page = app.windows().find(predicate)
    if (page) return page
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return undefined
}

export async function skipWelcome(app, timeout = 15000) {
  const welcome = await waitForWindow(app, page =>
    page.url().includes('welcome.html') || page.url().startsWith('dsh-app://app'), timeout)
  if (!welcome?.url().includes('welcome.html')) return false
  await welcome.waitForFunction(() => typeof window.dshWelcome?.skip === 'function', undefined, { timeout })
  await welcome.evaluate(() => window.dshWelcome.skip())
  return true
}

export async function assertWelcomeHidden(app) {
  const visible = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some(
      win => win.webContents.getURL().includes('welcome.html') && win.isVisible(),
    ),
  )
  if (visible) throw new Error('欢迎/登录窗口仍然可见')
}

/** A configured model and a non-Chinese locale both change the model selector. */
export async function waitForMain(app, timeout = 60000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const main = app.windows().find(page => page.url().startsWith('dsh-app://app'))
    if (main) {
      const ready = await main.locator('[data-composer-input]:visible, [data-presentation-coach]:visible').first().isVisible().catch(() => false)
      if (ready) return main
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  const version = await app.evaluate(({app}) => app.getVersion())
  throw new Error(`DSH ${version} 主窗口在 ${timeout} ms 内未就绪，请检查桌面入口与插件加载状态`)
}

export async function launchDesktop({
  home,
  userData,
  cwd = process.cwd(),
  env = {},
  timeout = 45000,
} = {}) {
  if (!home || !userData) throw new Error('launchDesktop 需要 home 与 userData')
  await mkdir(home, { recursive: true })
  await mkdir(userData, { recursive: true })
  // A shell opened inside DSH inherits the parent runtime and daily profile.
  const inherited={...process.env}
  for(const key of ['ELECTRON_RUN_AS_NODE','DSH_PROFILE_DIR','DSH_PROFILE','DSH_INSTALL_DIR','DSH_NODE_EXECUTABLE','DSH_WEB_URL','DSH_SESSION_ID','DSH_SHELL'])delete inherited[key]
  const app = await _electron.launch({
    executablePath: desktopExecutable(),
    cwd,
    args: ['--user-data-dir=' + userData],
    env: {
      ...inherited,
      DSH_HOME: home,
      CI: 'true',
      DSH_DESKTOP_OPEN_DEVTOOLS: '0',
      ...env,
    },
    timeout,
  })
  try {
    await hideWelcomeWindow(app)
    await skipWelcome(app)
    return app
  } catch (error) {
    await app.close().catch(() => {})
    throw error
  }
}
