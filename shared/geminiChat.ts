// Gemini Chat in the Router: the user's own Google accounts, each signed in
// by hand in a window of its own (its own cookies, apart from the app and from
// each other), on Google's own Gemini website. Nothing is sent or read for the
// user: subtitles go there by copy and come back by paste
// (shared/geminiChatHandoff.ts).

export const GEMINI_CHAT_URL = 'https://gemini.google.com/app'

/** Where a window last was. Gemini shows a "Sign in" button on its own page
 * when no one is signed in, so being on gemini.google.com does not prove a
 * sign-in: only what the window shows does. */
export type GeminiChatPlace = 'never' | 'gemini' | 'sign-in' | 'elsewhere'

export interface GeminiChatAccount {
  id: string
  /** The name the user gave it (an email, "Work", …). */
  name: string
  createdAt: string
  /** Its window is open now. */
  open: boolean
  place: GeminiChatPlace
  /** When its window was last used (ISO). */
  lastUsedAt: string | null
}

export const GEMINI_CHAT_IPC = {
  list: 'gemini-chat:list',
  add: 'gemini-chat:add',
  rename: 'gemini-chat:rename',
  remove: 'gemini-chat:remove',
  open: 'gemini-chat:open',
  openInBrowser: 'gemini-chat:open-in-browser',
  copyText: 'gemini-chat:copy-text',
  pasteText: 'gemini-chat:paste-text'
} as const
