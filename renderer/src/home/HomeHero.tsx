import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectSummary } from '@shared/project'
import { PlusIcon } from '../nav/icons'

/** The Home banner: the most recent projects one at a time, full width --
 * each one's own video playing silently behind its name (its small
 * thumbnail first, so something shows at once), arrows and dots to move
 * between them, and the next one coming up by itself every few seconds
 * unless the pointer is on the banner. Below it the page scrolls to every
 * project. */

const SLIDE_MS = 9000
/** Where in its video a project's banner starts playing (part way in: the
 * first seconds are often a title card or black). */
const START_AT = 0.3

function formatLength(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s).padStart(2, '0')}`
}

function formatDay(iso: string): string {
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
}

export function HomeHero({
  projects,
  currentId,
  busy,
  onOpen,
  onCreate
}: {
  projects: ProjectSummary[]
  currentId: string | null
  busy: boolean
  onOpen: (id: string) => void
  onCreate: () => void
}): JSX.Element | null {
  const [index, setIndex] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const count = projects.length
  const slide = projects[Math.min(index, count - 1)]

  const go = useCallback((delta: number) => setIndex((i) => (count ? (i + delta + count) % count : 0)), [count])

  // The next project by itself, unless the pointer rests on the banner.
  useEffect(() => {
    if (count < 2 || hovered) return
    const timer = window.setTimeout(() => go(1), SLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [index, count, hovered, go])

  useEffect(() => {
    if (index >= count && count > 0) setIndex(0)
  }, [index, count])

  useEffect(() => setVideoReady(false), [slide?.id])

  if (!slide) return null
  const isOpen = slide.id === currentId

  return (
    <section className="home-hero" aria-roledescription="carousel" aria-label="Recent projects" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <div className="home-hero-media" key={slide.id}>
        {slide.thumbnailUrl ? <img className="home-hero-poster" src={slide.thumbnailUrl} alt="" draggable={false} /> : <div className="home-hero-poster home-hero-poster-empty" />}
        {slide.previewVideoUrl && (
          <video
            ref={videoRef}
            className={videoReady ? 'home-hero-video home-hero-video-on' : 'home-hero-video'}
            src={slide.previewVideoUrl}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (Number.isFinite(v.duration) && v.duration > 10) v.currentTime = v.duration * START_AT
            }}
            onPlaying={() => setVideoReady(true)}
            onError={() => setVideoReady(false)}
          />
        )}
      </div>
      <div className="home-hero-shade" aria-hidden />

      <div className="home-hero-content">
        <div className="home-hero-eyebrow">{isOpen ? 'Open now' : index === 0 ? 'Last edited' : 'Recent project'}</div>
        <h2 className="home-hero-title" title={slide.name}>
          {slide.name}
        </h2>
        <div className="home-hero-meta">
          <span className="home-hero-chip">Project</span>
          {slide.durationSeconds > 0 && <span className="home-hero-chip home-hero-chip-accent">{formatLength(slide.durationSeconds)}</span>}
          <span className="home-hero-meta-text">
            {slide.clipCount} {slide.clipCount === 1 ? 'clip' : 'clips'}
          </span>
          <span className="home-hero-meta-text home-hero-date">
            <CalendarGlyph />
            {formatDay(slide.updatedAt)}
          </span>
        </div>
        <div className="home-hero-actions">
          <button className="home-hero-play" disabled={busy} onClick={() => onOpen(slide.id)}>
            <PlayGlyph />
            {isOpen ? 'Continue' : 'Open'}
          </button>
          <button className="home-hero-ghost" disabled={busy} onClick={onCreate}>
            <PlusIcon size={13} />
            New project
          </button>
        </div>
      </div>

      {count > 1 && (
        <>
          <button className="home-hero-arrow home-hero-arrow-left" title="Previous" aria-label="Previous project" onClick={() => go(-1)}>
            <ChevronGlyph flip />
          </button>
          <button className="home-hero-arrow home-hero-arrow-right" title="Next" aria-label="Next project" onClick={() => go(1)}>
            <ChevronGlyph />
          </button>
          <div className="home-hero-dots" role="tablist" aria-label="Choose a project">
            {projects.map((p, i) => (
              <button key={p.id} role="tab" aria-selected={i === index} aria-label={p.name} title={p.name} className={i === index ? 'home-hero-dot home-hero-dot-on' : 'home-hero-dot'} onClick={() => setIndex(i)} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function PlayGlyph(): JSX.Element {
  return (
    <svg width={13} height={13} viewBox="0 0 20 20" aria-hidden>
      <path d="M6 3.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2A.8.8 0 0 0 6 3.8z" fill="currentColor" />
    </svg>
  )
}

function ChevronGlyph({ flip = false }: { flip?: boolean }): JSX.Element {
  return (
    <svg width={18} height={18} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="m7.5 4 6 6-6 6" />
    </svg>
  )
}

function CalendarGlyph(): JSX.Element {
  return (
    <svg width={12} height={12} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x={3} y={4.5} width={14} height={12.5} rx={2} />
      <path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4" />
    </svg>
  )
}
