import { BrowserWindow, ipcMain, screen, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { WINDOW_IPC, type RouterWindowBox } from '@shared/window'

/** The Gemini Router dragged out of the editor: a window of its own that can
 * go anywhere on the screen, another monitor too. There is only ever one.
 *
 * While the Router floats inside the editor, this window is already made,
 * loaded and hidden (routerPrepare): dragged past the editor's edge it only
 * has to be shown, at once, instead of a third of a second later when a new
 * window would have finished loading. */
let routerWindow: BrowserWindow | null = null

function fits(box: RouterWindowBox): Electron.Rectangle {
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.max(520, Math.round(box.w)), height: Math.max(360, Math.round(box.h)) }
}

function live(): BrowserWindow | null {
  return routerWindow && !routerWindow.isDestroyed() ? routerWindow : null
}

function createRouterWindow(box: RouterWindowBox | null, icon: string, reveal: boolean): BrowserWindow {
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
      nodeIntegration: false,
      // Kept drawn while hidden, so its first frame is ready the moment it
      // is shown.
      backgroundThrottling: false
    }
  })
  // Shown without taking the focus: the editor is still holding the drag
  // that brought it out, and moves it until the mouse is let go.
  if (reveal) {
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.showInactive()
    })
  }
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
 * case that message never comes.
 *
 * Each step reads the cursor here and moves the window to it. Steps come
 * from the editor's raw pointer moves (routerMove: as fast as the mouse
 * reports, several hundred a second) and, in case those stop, from a timer
 * -- on its own only about 70 a second on Windows, which showed as the
 * window trailing the mouse in jumps. */
let following: { timer: ReturnType<typeof setInterval>; until: number; step: () => void; lastMove: number } | null = null

function followMouse(dx: number, dy: number): void {
  stopFollowing()
  const win = live()
  if (!win) return
  // Its size is kept as it is: moving by position alone can change the size
  // by a pixel on a scaled screen, which shows as a shudder.
  const [width, height] = win.getSize()
  let lastX = NaN
  let lastY = NaN
  const step = (): void => {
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
  }
  following = {
    until: Date.now() + 60_000,
    step,
    lastMove: 0,
    timer: setInterval(() => {
      // The editor's moves are coming: the timer stays out of their way.
      if (following && Date.now() - following.lastMove < 40) return
      step()
    }, 8)
  }
  step()
}

function stopFollowing(): void {
  if (following) clearInterval(following.timer)
  following = null
}

export function closeRouterWindow(): void {
  stopFollowing()
  const win = live()
  if (win) win.close()
  routerWindow = null
}

export function registerRouterWindowIpc(icon: string): void {
  /** Made ready and hidden while the Router floats in the editor, at the
   * size it is there. */
  ipcMain.on(WINDOW_IPC.routerPrepare, (_event, box: RouterWindowBox | null) => {
    if (live()) return
    routerWindow = createRouterWindow(box, icon, false)
  })
  /** The one made ready and never brought out: closed with the float. */
  ipcMain.on(WINDOW_IPC.routerDiscard, () => {
    const win = live()
    if (win && !win.isVisible()) {
      win.close()
      routerWindow = null
    }
  })
  /** Shows it at `box` (the one made ready, else a new one), or brings the
   * one already showing forward (moved to `box` when one is given). `focus`
   * false while a drag is still going on. Answers whether it was showing
   * already. */
  ipcMain.handle(WINDOW_IPC.routerOpen, (_event, box: RouterWindowBox | null, focus: boolean) => {
    let win = live()
    const was = win !== null && win.isVisible()
    if (!win) {
      win = routerWindow = createRouterWindow(box, icon, true)
    } else if (!was) {
      if (box) win.setBounds(fits(box))
      win.showInactive()
    } else if (box) {
      win.setBounds(fits(box))
    }
    const shown = win
    if (focus) {
      if (shown.isMinimized()) shown.restore()
      if (shown.isVisible()) shown.focus()
      else shown.once('ready-to-show', () => !shown.isDestroyed() && shown.focus())
    }
    return was
  })
  // While it is being dragged out, the window follows the mouse from here.
  ipcMain.on(WINDOW_IPC.routerFollow, (_event, dx: number, dy: number) => {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    followMouse(dx, dy)
  })
  ipcMain.on(WINDOW_IPC.routerMove, () => {
    if (!following) return
    following.lastMove = Date.now()
    following.step()
  })
  ipcMain.on(WINDOW_IPC.routerDrop, () => {
    if (following) following.step()
    stopFollowing()
    const win = live()
    if (!win) return
    if (win.isVisible()) win.focus()
    else win.once('ready-to-show', () => !win.isDestroyed() && win.focus())
  })
  ipcMain.handle(WINDOW_IPC.routerFocus, () => {
    const win = live()
    if (!win || !win.isVisible()) return false
    if (win.isMinimized()) win.restore()
    win.focus()
    return true
  })
  ipcMain.handle(WINDOW_IPC.routerClose, () => closeRouterWindow())
}
