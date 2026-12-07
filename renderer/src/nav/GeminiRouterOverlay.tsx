import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GeminiRouterSnapshot } from '@shared/geminiKeyPool'
import { GeminiRouterBoundary, GeminiRouterView } from '@shared/geminiRouterView'
import { GeminiChatPanel } from './GeminiChatPanel'

const REFRESH_MS = 1000

const FLOAT_KEY = 'cae.geminiRouter.float'
/** How much of the window stays on screen however far it is dragged. */
const FLOAT_KEEP = 140

interface FloatBox { x: number; y: number; w: number; h: number }

function readFloat(): FloatBox {
  const fallback = (): FloatBox => {
    const w = Math.min(980, window.innerWidth - 80)
    const h = Math.min(620, window.innerHeight - 120)
    return { x: Math.max(20, window.innerWidth - w - 40), y: 70, w, h }
  }
  try {
    const raw = localStorage.getItem(FLOAT_KEY)
    const box = raw ? (JSON.parse(raw) as FloatBox) : null
    return box && [box.x, box.y, box.w, box.h].every(Number.isFinite) ? box : fallback()
  } catch {
    return fallback()
  }
}

function fitFloat(box: FloatBox): FloatBox {
  const w = Math.min(Math.max(520, box.w), window.innerWidth)
  const h = Math.min(Math.max(360, box.h), window.innerHeight)
  return {
    w,
    h,
    x: Math.min(window.innerWidth - FLOAT_KEEP, Math.max(FLOAT_KEEP - w, box.x)),
    y: Math.min(window.innerHeight - 48, Math.max(0, box.y))
  }
}

/** The Router as a window of its own over the editor: dragged by its header,
 * resized from its corner, where it was left the next time it opens. The
 * editor stays usable around it. */
export function GeminiRouterFloat({ onClose }: { onClose: () => void }): JSX.Element {
  const [box, setBox] = useState<FloatBox>(() => fitFloat(readFloat()))
  const boxRef = useRef(box)
  boxRef.current = box
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  /** Dragged past the editor's edge: it is a window of its own now, which
   * follows the mouse until it is let go. */
  const [out, setOut] = useState(false)
  const outRef = useRef(false)
  /** The Router already has a window of its own: that is brought forward
   * instead of a second Router opening here. */
  const [checked, setChecked] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    let alive = true
    window.api.windowControls
      .focusRouterWindow()
      .then((open) => {
        if (!alive) return
        if (open) {
          closeRef.current()
          return
        }
        setChecked(true)
        // Its window of its own, made ready now and kept hidden: dragged out
        // it only has to be shown (a new one takes a third of a second).
        const b = boxRef.current
        window.api.windowControls.prepareRouterWindow({ x: window.screenX + b.x, y: window.screenY + b.y, w: b.w, h: b.h })
      })
      .catch(() => alive && setChecked(true))
    return () => {
      alive = false
      // Closed without being brought out: the hidden one goes too (one
      // already shown is left alone).
      window.api.windowControls.discardRouterWindow()
    }
  }, [])
  const popOut = (screenX: number, screenY: number, focus: boolean): void => {
    const b = boxRef.current
    void window.api.windowControls.openRouterWindow({ x: screenX, y: screenY, w: b.w, h: b.h }, focus)
  }
  const keep = (next: FloatBox): void => {
    try {
      localStorage.setItem(FLOAT_KEY, JSON.stringify(next))
    } catch {
      // Only the next opening's place is lost.
    }
  }

  // The corner resize (CSS) is read back here, so the size is kept too.
  useEffect(() => {
    const el = frame.current
    if (!el) return
    let timer = 0
    const watch = new ResizeObserver(() => {
      const next = { ...boxRef.current, w: el.offsetWidth, h: el.offsetHeight }
      if (next.w === boxRef.current.w && next.h === boxRef.current.h) return
      boxRef.current = next
      window.clearTimeout(timer)
      timer = window.setTimeout(() => keep(boxRef.current), 300)
    })
    watch.observe(el)
    return () => {
      watch.disconnect()
      window.clearTimeout(timer)
    }
  }, [])

  // Dragged out, every raw pointer move (as often as the mouse reports, not
  // once a frame like pointermove) tells the main process to move the
  // window to the mouse now.
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const step = (): void => {
      if (drag.current && outRef.current) window.api.windowControls.stepRouterWindow()
    }
    el.addEventListener('pointerrawupdate', step)
    return () => el.removeEventListener('pointerrawupdate', step)
  }, [])

  useEffect(() => {
    const onResize = (): void => setBox((b) => fitFloat(b))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const down = (e: React.PointerEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement
    if (e.button !== 0 || !target.closest('.grt-head') || target.closest('button, input, a')) return
    drag.current = { dx: e.clientX - boxRef.current.x, dy: e.clientY - boxRef.current.y }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const move = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d) return
    // Out already: the main process moves it, reading the mouse itself.
    if (outRef.current) {
      window.api.windowControls.stepRouterWindow()
      return
    }
    if (e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      outRef.current = true
      setOut(true)
      popOut(e.screenX - d.dx, e.screenY - d.dy, false)
      window.api.windowControls.followRouterWindow(d.dx, d.dy)
      return
    }
    // Moved straight on the element: a React update per pointer move would
    // draw the whole Router (its brain is hundreds of paths) again each time.
    const next = fitFloat({ ...boxRef.current, x: e.clientX - d.dx, y: e.clientY - d.dy })
    boxRef.current = next
    const el = frame.current
    if (el) {
      el.style.left = `${next.x}px`
      el.style.top = `${next.y}px`
    }
  }
  const up = (): void => {
    if (!drag.current) return
    drag.current = null
    if (outRef.current) {
      window.api.windowControls.dropRouterWindow()
      onClose()
      return
    }
    setBox(boxRef.current)
    keep(boxRef.current)
  }

  return createPortal(
    <div
      ref={frame}
      className="gemini-router-float"
      role="dialog"
      aria-label="Gemini router"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, visibility: out || !checked ? 'hidden' : undefined }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <GeminiRouterScreen
        embedded
        onClose={onClose}
        onPopOut={() => {
          popOut(window.screenX + boxRef.current.x, window.screenY + boxRef.current.y, true)
          onClose()
        }}
      />
    </div>,
    document.body
  )
}

/** The Router screen over the whole window. */
export function GeminiRouterOverlay({ onClose }: { onClose: () => void }): JSX.Element {
  return createPortal(
    <div className="gemini-router-overlay" role="dialog" aria-modal="true" aria-label="Gemini router">
      <GeminiRouterScreen onClose={onClose} />
    </div>,
    document.body
  )
}

/** The Router itself, filling the box it is put in: the whole window (the
 * overlay) or the Player (its Router tab). The main process holds the keys;
 * this only ever receives their masked state. */
/** The Router in a window of its own (main.tsx opens it for ?window=router):
 * dragged by its header, anywhere on the screen. */
export function GeminiRouterWindow(): JSX.Element {
  useEffect(() => {
    document.title = 'Gemini Router'
  }, [])
  return (
    <div className="gemini-router-window">
      <GeminiRouterScreen embedded onClose={() => void window.api.windowControls.closeRouterWindow()} />
    </div>
  )
}

export function GeminiRouterScreen({ onClose, embedded = false, onPopOut }: { onClose: () => void; embedded?: boolean; onPopOut?: () => void }): JSX.Element {
  const [snapshot, setSnapshot] = useState<GeminiRouterSnapshot | null>(null)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const load = (): void => {
      window.api.videoStoryNarration
        .routerStatus()
        .then((next) => {
          if (alive) setSnapshot(next)
        })
        .catch((e: unknown) => {
          if (alive) setError(e instanceof Error ? e.message : String(e))
        })
    }
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const test = async (): Promise<void> => {
    setTesting(true)
    try {
      setSnapshot(await window.api.videoStoryNarration.testRouterKeys())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  return snapshot ? (
    <GeminiRouterBoundary onClose={onClose}>
      <GeminiRouterView
        snapshot={snapshot}
        testing={testing}
        onTest={() => void test()}
        onClose={onClose}
        headerExtra={
          onPopOut && (
            <button className="grt-btn" title="A window of its own, to put anywhere -- outside the editor or on another screen. Dragging the Router past the editor's edge does the same." onClick={onPopOut}>
              Pop out
            </button>
          )
        }
        extraView={{
          label: 'Gemini Chat',
          title: 'Your Google accounts on the Gemini website, and subtitles translated there by copy and paste',
          content: <GeminiChatPanel embedded={embedded} fill onClose={() => undefined} />
        }}
      />
    </GeminiRouterBoundary>
  ) : (
    <div className="gemini-router-loading">
      {error ?? 'Loading…'}
      <button className="settings-button" onClick={onClose}>Close</button>
    </div>
  )
}
