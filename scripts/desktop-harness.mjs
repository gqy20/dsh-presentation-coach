/**
 * Isolated DSH desktop launcher for local acceptance checks.
 *
 * DSH 0.3 opens a separate `welcome.html` window on a fresh Electron profile.
 * That window is the login/welcome screen; it is not the plugin UI. Hide it
 * before it is shown and call DSH's own `dshWelcome.skip()` so the main
 * `dsh-app://app` window becomes ready without a visible login prompt.
 *
 * This mirrors the harness used by dsh-figure-workbench and is tied to the
 * DSH 0.3.0-rc.1 welcome implementation. Re-check it after a host upgrade.
 */
import { _electron } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export function desktopExecutable() {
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
  const welcome = await waitForWindow(app, page => page.url().includes('welcome.html'), timeout)
  if (!welcome) return false
  await welcome.waitForFunction(() => typeof window.dshWelcome?.skip === 'function', { timeout: 15000 })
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

/** Wait for the main app window and its model selector, not the welcome page. */
export async function waitForMain(app, timeout = 60000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const main = app.windows().find(page => page.url().startsWith('dsh-app://app'))
    if (main) {
      const ready = await main.getByText('请选择模型', { exact: true }).first().isVisible().catch(() => false)
      if (ready) return main
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return app.windows().find(page => page.url().startsWith('dsh-app://app'))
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
  const app = await _electron.launch({
    executablePath: desktopExecutable(),
    cwd,
    args: ['--user-data-dir=' + userData],
    env: {
      ...process.env,
      DSH_HOME: home,
      CI: 'true',
      DSH_DESKTOP_OPEN_DEVTOOLS: '0',
      ...env,
    },
    timeout,
  })
  await hideWelcomeWindow(app)
  await skipWelcome(app)
  return app
}
