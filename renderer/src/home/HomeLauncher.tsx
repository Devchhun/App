import { useState, type ReactNode } from 'react'
import type { ProjectSummary } from '@shared/project'
import type { LicenseState } from '@shared/license'
import type { SettingsCategoryId } from '../nav/settingsSections'
import { GeminiRouterOverlay } from '../nav/GeminiRouterOverlay'
import { useLicense } from '../license/LicenseContext'
import { ChipIcon, GlobeIcon, GridViewIcon, MicrophoneIcon, PlusIcon, SettingsIcon, ShieldCheckIcon, SparkleIcon, TranscriptIcon, TrashIcon, UpdateIcon, VideoTrackIcon } from '../nav/icons'

/** The top of Home, as a launcher: the app's name in the middle over a
 * dark page with a warm light behind it, one big button to carry on with
 * the last project, quick actions down the left and the app's tools down
 * the right, and a strip at the bottom to switch between Projects and
 * Trash. The project list follows below it. */

function formatLength(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s).padStart(2, '0')}`
}

interface Item {
  key: string
  label: string
  icon: ReactNode
  onClick: () => void
  /** A small red dot: something there wants a look. */
  dot?: boolean
  disabled?: boolean
}

const TOOLS: Array<{ id: SettingsCategoryId; label: string; icon: ReactNode }> = [
  { id: 'apiKeys', label: 'AI API keys', icon: <SparkleIcon size={15} /> },
  { id: 'voice', label: 'Voice engine', icon: <MicrophoneIcon size={15} /> },
  { id: 'transcription', label: 'Transcription', icon: <TranscriptIcon size={15} /> },
  { id: 'aiEditing', label: 'Learn my editing', icon: <ChipIcon size={15} /> },
  { id: 'updates', label: 'Updates', icon: <UpdateIcon size={15} /> },
  { id: 'license', label: 'License', icon: <ShieldCheckIcon size={15} /> }
]

export function HomeLauncher({
  projects,
  trashCount,
  view,
  currentId,
  busy,
  onOpen,
  onCreate,
  onContinue,
  onView,
  onSettings
}: {
  projects: ProjectSummary[]
  trashCount: number
  view: 'projects' | 'trash'
  currentId: string | null
  busy: boolean
  onOpen: (id: string) => void
  onCreate: () => void
  /** Back to the project open in the editor. */
  onContinue: (() => void) | null
  /** Shows Projects or Trash and brings the list into view. */
  onView: (view: 'projects' | 'trash') => void
  onSettings: (category?: SettingsCategoryId) => void
}): JSX.Element {
  const { status } = useLicense()
  const [routerOpen, setRouterOpen] = useState(false)
  // The project last worked on: the one open now, else the newest.
  const last = projects.find((p) => p.id === currentId) ?? projects[0] ?? null
  const isOpen = last !== null && last.id === currentId

  const quick: Item[] = [
    ...(onContinue ? [{ key: 'continue', label: 'Continue editing', icon: <VideoTrackIcon size={15} />, onClick: onContinue }] : []),
    { key: 'projects', label: 'All projects', icon: <GridViewIcon size={15} />, onClick: () => onView('projects') },
    { key: 'trash', label: 'Trash', icon: <TrashIcon size={15} />, onClick: () => onView('trash'), dot: trashCount > 0 },
    { key: 'router', label: 'Gemini Router', icon: <GlobeIcon size={15} />, onClick: () => setRouterOpen(true) }
  ]

  return (
    <section className="home-launch" aria-label="Start">
      <div className="home-launch-glow" aria-hidden />

      <nav className="home-launch-side home-launch-left" aria-label="Quick start">
        <div className="home-launch-side-title">Quick start</div>
        {quick.map((item) => (
          <button key={item.key} className="home-launch-item" disabled={item.disabled} onClick={item.onClick}>
            <span className="home-launch-icon">{item.icon}</span>
            <span className="home-launch-label">{item.label}</span>
            {item.dot && <i className="home-launch-dot" aria-label="Has items" />}
          </button>
        ))}
      </nav>

      <div className="home-launch-center">
        <h1 className="home-launch-title">Creative AI Editor</h1>
        <p className="home-launch-sub">
          {status?.appVersion ? `Version ${status.appVersion}` : 'Video editor'} · {projects.length} {projects.length === 1 ? 'project' : 'projects'}
        </p>
        <div className="home-launch-actions">
          <div className="home-launch-pill">
            <button
              className="home-launch-go"
              disabled={busy}
              title={last ? `Open "${last.name}"` : 'Start a new project'}
              onClick={() => (last ? (isOpen && onContinue ? onContinue() : onOpen(last.id)) : onCreate())}
            >
              <PlayGlyph />
              {last ? (isOpen ? 'Continue editing' : 'Open last project') : 'New project'}
            </button>
            <button className="home-launch-gear" title="Settings" aria-label="Settings" onClick={() => onSettings()}>
              <SettingsIcon size={15} />
            </button>
          </div>
          {last && (
            <button className="home-launch-new" disabled={busy} onClick={onCreate}>
              <PlusIcon size={14} />
              New project
            </button>
          )}
        </div>
        {last && (
          <p className="home-launch-last" title={last.name}>
            <span className="home-launch-last-name">{last.name}</span>
            {last.durationSeconds > 0 && <span>{formatLength(last.durationSeconds)}</span>}
            <span>
              {last.clipCount} {last.clipCount === 1 ? 'clip' : 'clips'}
            </span>
          </p>
        )}
      </div>

      <nav className="home-launch-side home-launch-right" aria-label="Tools">
        <div className="home-launch-side-title">Tools</div>
        {TOOLS.map((tool, i) => (
          <button key={tool.id} className={`home-launch-item${i === 2 || i === 4 ? ' home-launch-item-break' : ''}`} onClick={() => onSettings(tool.id)}>
            <span className="home-launch-label">{tool.label}</span>
            <span className="home-launch-icon">{tool.icon}</span>
          </button>
        ))}
      </nav>

      <footer className="home-launch-bar">
        <span className="home-launch-bar-side">
          <ShieldCheckIcon size={12} />
          {licenseText(status?.license)}
        </span>
        <div className="home-launch-tabs" role="tablist" aria-label="Show">
          <button role="tab" aria-selected={view === 'projects'} className={view === 'projects' ? 'home-launch-tab home-launch-tab-on' : 'home-launch-tab'} onClick={() => onView('projects')}>
            Projects
          </button>
          <button role="tab" aria-selected={view === 'trash'} className={view === 'trash' ? 'home-launch-tab home-launch-tab-on' : 'home-launch-tab'} onClick={() => onView('trash')}>
            Trash
            {trashCount > 0 && <i className="home-launch-dot" aria-hidden />}
          </button>
        </div>
        <span className="home-launch-bar-side home-launch-bar-right" />
      </footer>

      {routerOpen && <GeminiRouterOverlay onClose={() => setRouterOpen(false)} />}
    </section>
  )
}

/** The bottom strip's word on the license: active (with the days left when
 * it runs out), or just "License" for anything that needs a look. */
function licenseText(license: LicenseState | undefined): string {
  if (!license || (license.state !== 'valid' && license.state !== 'device-approved')) return 'License'
  return license.daysLeft !== null ? `License active · ${license.daysLeft} days left` : 'License active'
}

function PlayGlyph(): JSX.Element {
  return (
    <svg width={13} height={13} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" aria-hidden>
      <path d="M6 3.8v12.4l10.2-6.2z" />
    </svg>
  )
}
