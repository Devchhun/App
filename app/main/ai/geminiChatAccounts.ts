import { app, BrowserWindow, session, shell } from 'electron'
import { randomUUID } from 'crypto'
import { readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'
import { GEMINI_CHAT_URL, type GeminiChatAccount, type GeminiChatPlace } from '@shared/geminiChat'

/** The user's Google accounts for Gemini Chat. Each has its own browser
 * storage (an Electron partition), so signing in to one never signs in
 * another, and the app's own window never holds any of them. The user signs
 * in by hand on Google's page; nothing here reads the cookies or the pages,
 * only which site a window is on. */

interface StoredAccount {
  id: string
  name: string
  createdAt: string
  lastUsedAt: string | null
}

const FILE = (): string => join(app.getPath('userData'), 'gemini-chat-accounts.json')
const partitionOf = (id: string): string => `persist:gemini-chat-${id}`

let accounts: StoredAccount[] | null = null
const windows = new Map<string, BrowserWindow>()
const places = new Map<string, GeminiChatPlace>()

async function load(): Promise<StoredAccount[]> {
  if (accounts) return accounts
  try {
    const parsed = JSON.parse(await readFile(FILE(), 'utf-8')) as StoredAccount[]
    accounts = Array.isArray(parsed) ? parsed.filter((a) => a && typeof a.id === 'string' && /^[\w-]+$/.test(a.id)) : []
  } catch {
    accounts = []
  }
  return accounts
}

async function save(): Promise<void> {
  const tmp = `${FILE()}.tmp`
  await writeFile(tmp, JSON.stringify(accounts ?? [], null, 2), 'utf-8')
  await rename(tmp, FILE())
}

function placeOf(url: string): GeminiChatPlace {
  try {
    const host = new URL(url).hostname
    if (host === 'gemini.google.com') return 'gemini'
    if (host === 'accounts.google.com') return 'sign-in'
    return 'elsewhere'
  } catch {
    return 'elsewhere'
  }
}

/** Pages a Gemini window may show itself: Gemini and Google's own pages (the
 * sign-in passes through several, YouTube's cookie check among them). Any
 * other link opens in the user's own browser. */
function belongsInWindow(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url)
    if (protocol !== 'https:') return false
    return hostname === 'google.com' || hostname.endsWith('.google.com') || hostname === 'accounts.youtube.com'
  } catch {
    return false
  }
}

export async function listGeminiChatAccounts(): Promise<GeminiChatAccount[]> {
  return (await load()).map((a) => ({
    id: a.id,
    name: a.name,
    createdAt: a.createdAt,
    lastUsedAt: a.lastUsedAt,
    open: windows.has(a.id),
    place: places.get(a.id) ?? 'never'
  }))
}

export async function addGeminiChatAccount(name: string): Promise<GeminiChatAccount[]> {
  const list = await load()
  const clean = name.trim().slice(0, 80) || `Account ${list.length + 1}`
  list.push({ id: randomUUID(), name: clean, createdAt: new Date().toISOString(), lastUsedAt: null })
  await save()
  return listGeminiChatAccounts()
}

export async function renameGeminiChatAccount(id: string, name: string): Promise<GeminiChatAccount[]> {
  const account = (await load()).find((a) => a.id === id)
  if (account && name.trim()) {
    account.name = name.trim().slice(0, 80)
    await save()
    windows.get(id)?.setTitle(`Gemini — ${account.name}`)
  }
  return listGeminiChatAccounts()
}

/** The account gone, and everything its window kept: its sign-in with it. */
export async function removeGeminiChatAccount(id: string): Promise<GeminiChatAccount[]> {
  const list = await load()
  if (!list.some((a) => a.id === id)) return listGeminiChatAccounts()
  windows.get(id)?.destroy()
  windows.delete(id)
  places.delete(id)
  await session.fromPartition(partitionOf(id)).clearStorageData().catch(() => undefined)
  await session.fromPartition(partitionOf(id)).clearCache().catch(() => undefined)
  accounts = list.filter((a) => a.id !== id)
  await save()
  return listGeminiChatAccounts()
}

/** The account's own Gemini window: brought to the front when open. The first
 * time, Gemini shows its Sign in button; the user signs in there, and the
 * window remembers it next time. */
export async function openGeminiChatAccount(id: string): Promise<GeminiChatAccount[]> {
  const account = (await load()).find((a) => a.id === id)
  if (!account) throw new Error('This account was removed.')
  const existing = windows.get(id)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return listGeminiChatAccounts()
  }
  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    title: `Gemini — ${account.name}`,
    autoHideMenuBar: true,
    backgroundColor: '#131314',
    webPreferences: {
      partition: partitionOf(id),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  windows.set(id, win)
  // The page's own title would hide whose window this is.
  win.on('page-title-updated', (event) => event.preventDefault())
  const track = (url: string): void => {
    places.set(id, placeOf(url))
  }
  win.webContents.on('did-navigate', (_event, url) => track(url))
  win.webContents.on('did-navigate-in-page', (_event, url) => track(url))
  win.webContents.on('will-navigate', (event, url) => {
    if (!belongsInWindow(url)) {
      event.preventDefault()
      void shell.openExternal(url)
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (belongsInWindow(url)) {
      void win.loadURL(url)
    } else if (/^https?:/i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  win.on('closed', () => {
    windows.delete(id)
  })
  account.lastUsedAt = new Date().toISOString()
  await save()
  await win.loadURL(GEMINI_CHAT_URL)
  return listGeminiChatAccounts()
}

/** Gemini in the user's own browser, where Google's sign-in always works. */
export async function openGeminiChatInBrowser(): Promise<void> {
  await shell.openExternal(GEMINI_CHAT_URL)
}
