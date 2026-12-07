import { BrowserWindow, ipcMain, screen, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { WINDOW_IPC, type RouterWindowBox } from '@shared/window'

/** The Gemini Router dragged out of the editor: a window of its own that can
 * go anywhere on the screen, another monitor too. There is only ever one. */
let routerWindow: BrowserWindow | null = null

function fits(box: RouterWindowBox): Electron.Rectangle {
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.max(520, Math.round(box.w)), height: Math.max(360, Math.round(box.h)) }
}

function createRouterWindow(box: RouterWindowBox | null, icon: string): BrowserWindow {
  const win = new BrowserWindow({
    ...(box ? fits(box) : { width: 980, height: 620 }),
    minWidth: 520,
    minHeight: 360,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0e13',
    title: 'Gemini Router',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  // Shown without taking the focus: the editor is still holding the drag
  // that brought it out, and moves it until the mouse is let go.
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.showInactive()
  })
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1))
  win.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault()
      win.webContents.toggleDevTools()
    }
  })
  win.on('closed', () => {
    if (routerWindow === win) routerWindow = null
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?window=router`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { query: { window: 'router' } })
  return win
}

/** The drag that brought it out: the window keeps the grab point under the
 * mouse. Ends when the mouse is let go (routerDrop), or after a minute in
 * case that message never comes. */
let following: { timer: ReturnType<typeof setInterval>; until: number } | null = null

function followMouse(dx: number, dy: number): void {
  stopFollowing()
  const win = routerWindow
  if (!win || win.isDestroyed()) return
  // Its size is kept as it is: moving by position alone can change the size
  // by a pixel on a scaled screen, which shows as a shudder.
  const [width, height] = win.getSize()
  let lastX = NaN
  let lastY = NaN
  following = {
    until: Date.now() + 60_000,
    timer: setInterval(() => {
      if (!following || win.isDestroyed() || Date.now() > following.until) {
        stopFollowing()
        return
      }
      const at = screen.getCursorScreenPoint()
      const x = Math.round(at.x - dx)
      const y = Math.round(at.y - dy)
      if (x === lastX && y === lastY) return
      lastX = x
      lastY = y
      win.setBounds({ x, y, width, height })
    }, 8)
  }
}

function stopFollowing(): void {
  if (following) clearInterval(following.timer)
  following = null
}

export function closeRouterWindow(): void {
  stopFollowing()
  if (routerWindow && !routerWindow.isDestroyed()) routerWindow.close()
  routerWindow = null
}

export function registerRouterWindowIpc(icon: string): void {
  /** Opens it at `box`, or brings the one already open forward (moved to
   * `box` when one is given). `focus` false while a drag is still going on.
   * Answers whether it was open already. */
  ipcMain.handle(WINDOW_IPC.routerOpen, (_event, box: RouterWindowBox | null, focus: boolean) => {
    const was = routerWindow !== null && !routerWindow.isDestroyed()
    if (!was) routerWindow = createRouterWindow(box, icon)
    const win = routerWindow as BrowserWindow
    if (was && box) win.setBounds(fits(box))
    if (focus) {
      if (win.isMinimized()) win.restore()
      if (win.isVisible()) win.focus()
      else win.once('ready-to-show', () => !win.isDestroyed() && win.focus())
    }
    return was
  })
  // While it is being dragged out, the window follows the mouse from here,
  // every few milliseconds, reading the cursor itself: smooth whatever rate
  // the editor's pointer events and their messages arrive at.
  ipcMain.on(WINDOW_IPC.routerFollow, (_event, dx: number, dy: number) => {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    followMouse(dx, dy)
  })
  ipcMain.on(WINDOW_IPC.routerDrop, () => {
    stopFollowing()
    const win = routerWindow
    if (!win || win.isDestroyed()) return
    if (win.isVisible()) win.focus()
    else win.once('ready-to-show', () => !win.isDestroyed() && win.focus())
  })
  ipcMain.handle(WINDOW_IPC.routerFocus, () => {
    if (!routerWindow || routerWindow.isDestroyed()) return false
    if (routerWindow.isMinimized()) routerWindow.restore()
    routerWindow.focus()
    return true
  })
  ipcMain.handle(WINDOW_IPC.routerClose, () => closeRouterWindow())
}
