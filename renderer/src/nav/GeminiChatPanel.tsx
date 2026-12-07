import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './geminiChat.css'
import type { GeminiChatAccount } from '@shared/geminiChat'
import { BrainArt } from '@shared/geminiRouterBrain'
import {
  chatPrompt,
  partCount,
  partLines,
  readChatAnswer,
  translatedCount,
  translatedSrt,
  withTranslations,
  workspaceFromSrt,
  type ChatLine,
  type ChatWorkspace
} from '@shared/geminiChatHandoff'

const FILES_KEY = 'cae.geminiChat.files'
/** The one file the first version kept: carried over once. */
const OLD_WORKSPACE_KEY = 'cae.geminiChat.workspace'
const REFRESH_MS = 1500
const PLACE_KEY = 'cae.geminiChat.place'
const EMBEDDED_PLACE_KEY = 'cae.geminiChat.placeInPlayer'
/** How much of the panel stays on screen however far it is dragged. */
const KEEP_VISIBLE = 120

type PanelPlace = { x: number; y: number }

function readPlace(key: string): PanelPlace | null {
  try {
    const raw = localStorage.getItem(key)
    const p = raw ? (JSON.parse(raw) as PanelPlace) : null
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null
  } catch {
    return null
  }
}

function keepPlace(key: string, p: PanelPlace | null): void {
  try {
    if (p) localStorage.setItem(key, JSON.stringify(p))
    else localStorage.removeItem(key)
  } catch {
    // Only the next opening's place is lost.
  }
}

/** Keeps a part of the panel and its header within its box. */
function fitPlace(p: PanelPlace, width: number, box: { width: number; height: number }): PanelPlace {
  return {
    x: Math.min(box.width - KEEP_VISIBLE, Math.max(KEEP_VISIBLE - width, p.x)),
    y: Math.min(box.height - 60, Math.max(0, p.y))
  }
}

/** One subtitle file being translated, and where it got to. */
interface ChatFile {
  id: string
  ws: ChatWorkspace
  part: number
}

const PLACE_LABEL: Record<GeminiChatAccount['place'], string> = {
  never: 'Not opened yet',
  gemini: 'Gemini open',
  'sign-in': 'Signing in',
  elsewhere: 'Open'
}

function readFiles(): ChatFile[] {
  try {
    const raw = localStorage.getItem(FILES_KEY)
    if (raw) return JSON.parse(raw) as ChatFile[]
    const old = localStorage.getItem(OLD_WORKSPACE_KEY)
    if (old) return [{ id: `f${Date.now()}`, ws: JSON.parse(old) as ChatWorkspace, part: 0 }]
  } catch {
    // Start empty.
  }
  return []
}

function keepFiles(files: ChatFile[]): void {
  try {
    localStorage.setItem(FILES_KEY, JSON.stringify(files))
    localStorage.removeItem(OLD_WORKSPACE_KEY)
  } catch {
    // Only picking them up after a restart is lost.
  }
}

const fileState = (ws: ChatWorkspace): 'done' | 'working' | 'waiting' => {
  const done = translatedCount(ws)
  return done >= ws.lines.length ? 'done' : done > 0 ? 'working' : 'waiting'
}

const FILE_STATE_LABEL = { done: 'Done', working: 'Translating', waiting: 'Waiting' } as const

/** Card places on the stage: a gentle stair, like cards laid on a desk. */
const CARD_W = 268
const CARD_H = 64
const CARD_GAP = 14

/** Gemini Chat in the Router: the user's Google accounts, each in a window of
 * its own on Google's Gemini page, and subtitles translated there by copy and
 * paste -- the app never sends to Gemini or reads its pages. */
export function GeminiChatPanel({ onClose, embedded = false, fill = false }: { onClose: () => void; embedded?: boolean; fill?: boolean }): JSX.Element {
  const placeKey = embedded ? EMBEDDED_PLACE_KEY : PLACE_KEY
  const [accounts, setAccounts] = useState<GeminiChatAccount[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [menu, setMenu] = useState<string | null>(null)
  const [files, setFiles] = useState<ChatFile[]>(readFiles)
  const [activeId, setActiveId] = useState<string | null>(() => readFiles()[0]?.id ?? null)
  const [answer, setAnswer] = useState('')
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  /** The lines the last copied prompt held: the answer is read against them. */
  const [asked, setAsked] = useState<ChatLine[] | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  /** Where it was dragged to; null = its place beside the Router's edge. */
  const [place, setPlace] = useState<PanelPlace | null>(() => readPlace(placeKey))
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const [stageWidth, setStageWidth] = useState(720)

  useEffect(() => {
    let alive = true
    const load = (): void => {
      window.api.geminiChat
        .list()
        .then((list) => alive && setAccounts(list))
        .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    }
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setStageWidth(entry.contentRect.width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [menu])

  const run = async (job: () => Promise<GeminiChatAccount[] | void>): Promise<void> => {
    setError(null)
    try {
      const list = await job()
      if (list) setAccounts(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const saveFiles = (next: ChatFile[]): void => {
    setFiles(next)
    keepFiles(next)
  }
  const active = files.find((f) => f.id === activeId) ?? null
  const updateActive = (patch: Partial<ChatFile>): void => {
    if (!active) return
    saveFiles(files.map((f) => (f.id === active.id ? { ...f, ...patch } : f)))
  }

  const importSrt = async (picked: FileList | null): Promise<void> => {
    if (!picked?.length) return
    const added: ChatFile[] = []
    for (const file of [...picked]) {
      // A file saved from a web page can keep its URL spelling ("EP%20166").
      let base = file.name.replace(/\.srt$/i, '')
      try {
        base = decodeURIComponent(base)
      } catch {
        // Not URL-encoded after all.
      }
      const ws = workspaceFromSrt(base, await file.text())
      if (ws) added.push({ id: `f${Date.now()}${added.length}`, ws, part: 0 })
    }
    if (added.length === 0) {
      setNote({ text: 'No subtitles were found in this file.', bad: true })
      return
    }
    saveFiles([...files, ...added])
    setActiveId(added[0].id)
    setAsked(null)
    setAnswer('')
    setNote({ text: `${added.length} file${added.length === 1 ? '' : 's'} added.` })
  }

  const choose = (id: string): void => {
    setActiveId(id)
    setAsked(null)
    setAnswer('')
    setNote(null)
  }

  const copy = async (lines: ChatLine[]): Promise<void> => {
    if (!active) return
    await window.api.geminiChat.copyText(chatPrompt(active.ws, lines))
    setAsked(lines)
    setNote({ text: `Copied ${lines.length} line${lines.length === 1 ? '' : 's'}. Paste it into Gemini, then copy its whole answer back here.` })
  }

  const read = (text: string): void => {
    if (!active || !asked) return
    const result = readChatAnswer(text, asked)
    if (result.found.size === 0) {
      setNote({ text: 'No translated line was found in this answer. Copy Gemini’s whole answer (its copy button), then paste again.', bad: true })
      return
    }
    const ws = withTranslations(active.ws, result.found)
    const partDone = partLines(ws, active.part).every((line) => line.translated)
    updateActive({ ws, part: partDone && active.part + 1 < partCount(ws) ? active.part + 1 : active.part })
    setAnswer('')
    setAsked(null)
    setNote(
      result.missing.length > 0
        ? { text: `${result.found.size} lines read; ${result.missing.length} did not come back. Copy the missing lines and ask again.`, bad: true }
        : { text: `${result.found.size} lines read.` }
    )
  }

  const save = (): void => {
    if (!active) return
    const blob = new Blob([translatedSrt(active.ws)], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${active.ws.name} (${active.ws.target}).srt`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }

  const openCount = accounts.filter((a) => a.open).length
  const linesDone = files.reduce((sum, f) => sum + translatedCount(f.ws), 0)
  const counts = { done: 0, working: 0, waiting: 0 }
  for (const f of files) counts[fileState(f.ws)]++

  // The stage: the hub in the middle and the accounts on both sides of it,
  // a curve from each (like the Router's brain). Too narrow for that, the
  // cards go on the left and the hub on the right.
  // Two-sided, "Add Google Account" sits under the hub, not in a side.
  // The hub is an AI brain (as in the Router's Brain view), hubRx wide each side.
  const twoSided = stageWidth >= 2 * CARD_W + 2 * 110 + 110
  const hubRx = twoSided ? Math.min(130, Math.max(100, (stageWidth - 2 * CARD_W - 150) / 2)) : 78
  const gap = twoSided ? 22 : CARD_GAP
  const slots = twoSided ? accounts.length : accounts.length + 1
  const rows = twoSided ? Math.max(1, Math.ceil(slots / 2)) : slots
  const stageHeight = twoSided ? Math.max(440, 48 + rows * (CARD_H + gap)) : Math.max(280, 36 + rows * (CARD_H + gap))
  const hub = twoSided ? { x: stageWidth / 2, y: stageHeight / 2 - 50 } : { x: Math.max(CARD_W + 60 + hubRx * 2, stageWidth - hubRx - 30), y: stageHeight / 2 - 20 }
  const ADD_W = 230
  const labelY = hub.y + hubRx * 0.86 + 20
  const addPlace = twoSided ? { x: hub.x - ADD_W / 2, y: labelY + 56, w: ADD_W, h: 52 } : null
  /** Where account `i` goes and which side of the hub it is on (one-sided,
   * slot `accounts.length` is "Add Google Account"). */
  const cardPlace = (i: number): { x: number; y: number; right: boolean } => {
    if (!twoSided) return { x: 18 + (i % 2) * 56, y: 18 + i * (CARD_H + CARD_GAP), right: false }
    const right = i % 2 === 1
    const onSide = right ? Math.floor(slots / 2) : Math.ceil(slots / 2)
    // Level with the hub, as far as the stage lets them.
    const top = Math.max(24, Math.min(hub.y - (onSide * (CARD_H + gap) - gap) / 2, stageHeight - 24 - (onSide * (CARD_H + gap) - gap)))
    // Not further from the hub than a wire looks good at.
    const inset = Math.max(24, hub.x - hubRx - 150 - CARD_W)
    return { x: right ? stageWidth - inset - CARD_W : inset, y: top + Math.floor(i / 2) * (CARD_H + gap), right }
  }
  const add = addPlace ?? { x: cardPlace(accounts.length).x, y: cardPlace(accounts.length).y, w: CARD_W, h: CARD_H }

  const lines = active ? partLines(active.ws, active.part) : []
  const missing = lines.filter((line) => !line.translated)
  const done = active ? translatedCount(active.ws) : 0
  const total = active?.ws.lines.length ?? 0

  // Dragged by its header, like the subtitle editor; a double click puts it back.
  /** The box it moves in: the window, or the Player when it is in there. */
  const area = (): DOMRect => (embedded && panel.current?.offsetParent ? panel.current.offsetParent.getBoundingClientRect() : new DOMRect(0, 0, window.innerWidth, window.innerHeight))
  const startDrag = (e: React.PointerEvent<HTMLElement>): void => {
    if (fill || e.button !== 0 || (e.target as HTMLElement).closest('button, input, a')) return
    const box = panel.current?.getBoundingClientRect()
    if (!box) return
    const at = area()
    drag.current = { dx: e.clientX - box.left + at.left, dy: e.clientY - box.top + at.top }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const moveDrag = (e: React.PointerEvent<HTMLElement>): void => {
    if (!drag.current || !panel.current) return
    setPlace(fitPlace({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }, panel.current.offsetWidth, area()))
  }
  const endDrag = (): void => {
    if (!drag.current) return
    drag.current = null
    setPlace((p) => {
      keepPlace(placeKey, p)
      return p
    })
  }
  // Filling the Router's stage (its Gemini Chat view), it is not moved.
  const placed = fill ? null : place && panel.current ? fitPlace(place, panel.current.offsetWidth, area()) : place

  return (
    <aside
      ref={panel}
      className={`grc${fill ? ' is-fill' : embedded ? ' is-embedded' : ''}${placed ? ' is-placed' : ''}`}
      aria-label="Gemini Chat"
      style={placed ? { left: placed.x, top: placed.y, right: 'auto', bottom: 'auto', maxHeight: embedded ? `calc(100% - ${placed.y + 8}px)` : `calc(100vh - ${placed.y + 8}px)` } : undefined}
    >
      <header
        className="grc-head"
        title={fill ? undefined : 'Drag to move · double-click to put it back'}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(e) => {
          if (fill || (e.target as HTMLElement).closest('button')) return
          setPlace(null)
          keepPlace(placeKey, null)
        }}
      >
        {!fill && <span className="grc-grip" aria-hidden>⠿</span>}
        <span className="grc-logo" aria-hidden>
          <svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="6" r="2.4" /><circle cx="18" cy="18" r="2.4" /><path d="M8 11 16 7M8 13l8 4" /></svg>
        </span>
        <strong>Gemini Chat</strong>
        <span className={`grc-chip${openCount ? ' is-on' : ''}`}>
          <i />
          {openCount ? `Open · ${openCount}` : 'No window open'}
        </span>
        <span className="grc-head-gap" />
        <button className="grc-btn" onClick={() => void run(() => window.api.geminiChat.openInBrowser())}>Open in my browser</button>
        {!fill && <button className="grc-btn grc-x" onClick={onClose} aria-label="Close Gemini Chat">×</button>}
      </header>

      <div className="grc-stats">
        <span><b>{accounts.length}</b> account{accounts.length === 1 ? '' : 's'}</span>
        <span><i className="grc-led is-open" /><b>{openCount}</b> open</span>
        <span><i className="grc-led is-idle" /><b>{accounts.length - openCount}</b> ready</span>
        <span><b>{linesDone}</b> lines translated</span>
      </div>

      <div className="grc-stage" ref={stage} style={{ height: stageHeight }}>
        <svg className="grc-wires" width={stageWidth} height={stageHeight} aria-hidden>
          <defs>
            {/* In stage units: a wire level with the hub has no height, and
                a gradient sized to the wire would leave it unpainted. */}
            <linearGradient id="grc-wire-on" gradientUnits="userSpaceOnUse" x1={0} x2={hub.x} y1={0} y2={0}>
              <stop offset="0" stopColor="#22d3ee" />
              <stop offset="1" stopColor="#a78bfa" />
            </linearGradient>
            <linearGradient id="grc-wire-on-right" gradientUnits="userSpaceOnUse" x1={stageWidth} x2={hub.x} y1={0} y2={0}>
              <stop offset="0" stopColor="#22d3ee" />
              <stop offset="1" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
          {accounts.map((account, i) => {
            const p = cardPlace(i)
            const from = { x: p.right ? p.x : p.x + CARD_W, y: p.y + CARD_H / 2 }
            // Into the brain's edge, so the wire is seen to go in.
            const to = { x: p.right ? hub.x + hubRx * 0.82 : hub.x - hubRx * 0.82, y: hub.y }
            const bend = (to.x - from.x) / 2
            const d = `M${from.x},${from.y} C${from.x + bend},${from.y} ${to.x - bend},${to.y} ${to.x},${to.y}`
            return <path key={account.id} d={d} className={account.open ? 'grc-wire is-on' : 'grc-wire'} style={account.open && p.right ? { stroke: 'url(#grc-wire-on-right)' } : undefined} />
          })}
        </svg>

        {accounts.map((account, i) => {
          const p = cardPlace(i)
          return (
            <div key={account.id} className={`grc-card${account.open ? ' is-on' : ''}`} style={{ left: p.x, top: p.y, width: CARD_W, height: CARD_H }}>
              <div className="grc-card-top">
                <span className="grc-gem" aria-hidden>✦</span>
                <span className="grc-card-name">{account.name}</span>
                <button
                  className="grc-dots"
                  aria-label={`More for ${account.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setMenu(menu === account.id ? null : account.id)}
                >
                  ⋯
                </button>
              </div>
              <div className="grc-card-bottom">
                <span className={`grc-place grc-place-${account.open ? account.place : 'closed'}`}>{account.open ? PLACE_LABEL[account.place] : account.lastUsedAt ? 'Closed' : 'Not opened yet'}</span>
                <button className="grc-open" onClick={() => void run(() => window.api.geminiChat.open(account.id))}>{account.open ? 'Show' : 'Open'}</button>
              </div>
              {menu === account.id && (
                <div className="grc-menu" onPointerDown={(e) => e.stopPropagation()}>
                  <button onClick={() => { setMenu(null); void run(() => window.api.geminiChat.open(account.id)) }}>{account.open ? 'Show its window' : 'Open its window'}</button>
                  <button
                    className="is-danger"
                    onClick={() => {
                      setMenu(null)
                      if (window.confirm(`Remove "${account.name}"? Its window is signed out and closed.`)) void run(() => window.api.geminiChat.remove(account.id))
                    }}
                  >
                    Remove account
                  </button>
                </div>
              )}
            </div>
          )
        })}

        <div className="grc-card grc-card-add" style={{ width: add.w, height: add.h, left: add.x, top: add.y }}>
          {adding ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void run(() => window.api.geminiChat.add(name)).then(() => {
                  setName('')
                  setAdding(false)
                })
              }}
            >
              <input autoFocus value={name} placeholder="Name (e.g. the account's email)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
              <button className="grc-open" type="submit">Add</button>
            </form>
          ) : (
            <button className="grc-add-btn" onClick={() => setAdding(true)}>+ Add Google Account</button>
          )}
        </div>

        {/* Still and moving parts in SVGs of their own (see BrainArt). */}
        <svg className="grc-brain grc-brain-still" width={stageWidth} height={stageHeight} aria-hidden>
          <BrainArt cx={hub.x} cy={hub.y} rx={hubRx} id="grc-ba" part="still" />
        </svg>
        <svg className="grc-brain" width={stageWidth} height={stageHeight} aria-hidden>
          <BrainArt cx={hub.x} cy={hub.y} rx={hubRx} id="grc-ba-live" part="live" />
        </svg>
        <div className="grc-hub-label" style={{ left: hub.x - 80, top: labelY }}>
          <strong>Router</strong>
          <span>{openCount} open · copy &amp; paste</span>
        </div>
      </div>
      {error && <p className="grc-note is-bad">{error}</p>}
      <p className="grc-hint">Sign in to Google yourself in each window; it remembers you. Choose the model in Gemini&apos;s own menu. Nothing is sent to Gemini by the app: you paste each part there and bring the answer back.</p>

      <div className="grc-files-head">
        <strong>FILES</strong>
        <span className="grc-count">{files.length}</span>
        <small>{counts.working} translating · {counts.waiting} waiting · {counts.done} done</small>
        <span className="grc-head-gap" />
        <button className="grc-btn" onClick={() => fileInput.current?.click()}>+ Import SRT</button>
        <input ref={fileInput} type="file" accept=".srt" multiple hidden onChange={(e) => void importSrt(e.target.files).finally(() => (e.target.value = ''))} />
      </div>
      <div className="grc-files">
        {files.length === 0 && (
          <button className="grc-file grc-file-empty" onClick={() => fileInput.current?.click()}>
            Import a Chinese SRT to translate it into Khmer
          </button>
        )}
        {files.map((file) => {
          const state = fileState(file.ws)
          const fdone = translatedCount(file.ws)
          const ftotal = file.ws.lines.length
          const pct = ftotal ? Math.round((fdone / ftotal) * 100) : 0
          return (
            <button key={file.id} className={`grc-file is-${state}${file.id === activeId ? ' is-active' : ''}`} onClick={() => choose(file.id)}>
              <span className="grc-file-top">
                <span className="grc-file-name">{file.ws.name}</span>
                <b>{state === 'done' ? '✓' : `${pct}%`}</b>
              </span>
              <span className="grc-file-mid">
                <span>{FILE_STATE_LABEL[state]}</span>
                <span>{fdone} / {ftotal}</span>
              </span>
              <i className="grc-bar"><i style={{ width: `${pct}%` }} /></i>
            </button>
          )
        })}
      </div>

      {active && (
        <section className="grc-work">
          <div className="grc-work-head">
            <strong>{active.ws.name}</strong>
            <span>→ {active.ws.target}</span>
            <span className="grc-head-gap" />
            <span>{done} / {total} lines · {total ? Math.round((done / total) * 100) : 0}%</span>
            <button
              className="grc-btn"
              onClick={() => {
                if (!window.confirm(`Remove "${active.ws.name}" and its translations from this list?`)) return
                const rest = files.filter((f) => f.id !== active.id)
                saveFiles(rest)
                setActiveId(rest[0]?.id ?? null)
                setAsked(null)
              }}
            >
              Remove
            </button>
          </div>
          <div className="grc-parts" role="group" aria-label="Parts">
            {Array.from({ length: partCount(active.ws) }, (_, i) => {
              const these = partLines(active.ws, i)
              const ok = these.every((line) => line.translated)
              const some = these.some((line) => line.translated)
              return (
                <button key={i} className={`grc-part${i === active.part ? ' is-on' : ''}${ok ? ' is-done' : some ? ' is-some' : ''}`} onClick={() => { updateActive({ part: i }); setAsked(null) }}>
                  {these[0].index + 1}–{these[these.length - 1].index + 1}
                </button>
              )
            })}
          </div>
          <div className="grc-steps">
            <div className="grc-step">
              <b>1</b>
              <span>Copy lines {lines[0]?.index + 1}–{lines[lines.length - 1]?.index + 1}, paste them into Gemini</span>
              <button className="grc-open" onClick={() => void copy(lines)}>Copy {lines.length} lines</button>
              {missing.length > 0 && missing.length < lines.length && <button className="grc-btn" onClick={() => void copy(missing)}>Only the {missing.length} missing</button>}
            </div>
            <div className="grc-step">
              <b>2</b>
              <span>Copy Gemini&apos;s whole answer, then</span>
              <button className="grc-open" disabled={!asked} onClick={() => void window.api.geminiChat.pasteText().then((text) => { setAnswer(text); read(text) })}>Paste answer</button>
            </div>
            <textarea
              className="grc-answer"
              value={answer}
              disabled={!asked}
              placeholder={asked ? 'Or paste the answer here' : 'Copy the lines first'}
              onChange={(e) => setAnswer(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text')
                e.preventDefault()
                setAnswer(text)
                read(text)
              }}
            />
            {note && <p className={`grc-note${note.bad ? ' is-bad' : ''}`}>{note.text}</p>}
            <div className="grc-step">
              <b>3</b>
              <span>The {active.ws.target} SRT: same numbers, times and count</span>
              <button className="grc-open" disabled={done === 0} onClick={save}>Save SRT{done < total ? ` (${total - done} not yet)` : ''}</button>
            </div>
          </div>
          <ol className="grc-lines" start={lines[0]?.index + 1}>
            {lines.map((line) => (
              <li key={line.index} className={line.translated ? 'is-done' : ''}>
                <span>{line.text}</span>
                <span>{line.translated ?? '…'}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {!active && note && <p className={`grc-note${note.bad ? ' is-bad' : ''}`}>{note.text}</p>}
    </aside>
  )
}
