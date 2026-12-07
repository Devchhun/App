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
    if (!drag.current) return
    setBox(fitFloat({ ...boxRef.current, x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }))
  }
  const up = (): void => {
    if (!drag.current) return
    drag.current = null
    keep(boxRef.current)
  }

  return createPortal(
    <div
      ref={frame}
      className="gemini-router-float"
      role="dialog"
      aria-label="Gemini router"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <GeminiRouterScreen embedded onClose={onClose} />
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
export function GeminiRouterScreen({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }): JSX.Element {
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
