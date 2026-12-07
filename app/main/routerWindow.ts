import { BrowserWindow, ipcMain, shell } from 'electron'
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

export function closeRouterWindow(): void {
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
  ipcMain.on(WINDOW_IPC.routerMove, (_event, x: number, y: number) => {
    if (routerWindow && !routerWindow.isDestroyed() && Number.isFinite(x) && Number.isFinite(y)) routerWindow.setPosition(Math.round(x), Math.round(y))
  })
  ipcMain.handle(WINDOW_IPC.routerFocus, () => {
    if (!routerWindow || routerWindow.isDestroyed()) return false
    if (routerWindow.isMinimized()) routerWindow.restore()
    routerWindow.focus()
    return true
  })
  ipcMain.handle(WINDOW_IPC.routerClose, () => closeRouterWindow())
}
