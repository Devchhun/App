import { clipboard, ipcMain } from 'electron'
import { GEMINI_CHAT_IPC } from '@shared/geminiChat'
import {
  addGeminiChatAccount,
  listGeminiChatAccounts,
  openGeminiChatAccount,
  openGeminiChatInBrowser,
  removeGeminiChatAccount,
  renameGeminiChatAccount
} from '../ai/geminiChatAccounts'

export function registerGeminiChatIpc(): void {
  ipcMain.handle(GEMINI_CHAT_IPC.list, () => listGeminiChatAccounts())
  ipcMain.handle(GEMINI_CHAT_IPC.add, (_event, name: string) => addGeminiChatAccount(String(name ?? '')))
  ipcMain.handle(GEMINI_CHAT_IPC.rename, (_event, id: string, name: string) => renameGeminiChatAccount(String(id), String(name ?? '')))
  ipcMain.handle(GEMINI_CHAT_IPC.remove, (_event, id: string) => removeGeminiChatAccount(String(id)))
  ipcMain.handle(GEMINI_CHAT_IPC.open, (_event, id: string) => openGeminiChatAccount(String(id)))
  ipcMain.handle(GEMINI_CHAT_IPC.openInBrowser, () => openGeminiChatInBrowser())
  // The system clipboard from here: the page's own clipboard needs the window
  // focused, and a paste needs a permission Electron does not give.
  ipcMain.handle(GEMINI_CHAT_IPC.copyText, (_event, text: string) => clipboard.writeText(String(text ?? '')))
  ipcMain.handle(GEMINI_CHAT_IPC.pasteText, () => clipboard.readText())
}
