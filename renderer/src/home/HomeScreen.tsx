import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ProjectSummary } from '@shared/project'
import { useProject } from '../project/ProjectContext'
import { useConfirm } from '../ui/ConfirmDialog'
import { useTheme } from '../nav/ThemeContext'
import { WindowControls } from '../nav/Titlebar'
import { SparkleIcon, PlusIcon, TrashIcon, GridViewIcon, ListViewIcon, MenuDotsIcon, SunIcon, MoonIcon, SettingsIcon, VideoTrackIcon, HamburgerIcon } from '../nav/icons'
import { useUiState } from '../nav/UiStateContext'
import { markHomeSeen } from './homeSession'
import { HomeHero } from './HomeHero'

/** The screen the app opens on: a big "Create project" and every project
 * on this machine, newest edit first -- the CapCut home, in this app's
 * own chrome. Opening a project other than the one already loaded writes
 * it as the project to reopen and reloads the window: every provider
 * hydrates from the startup project at mount (see ProjectContext.tsx),
 * so a reload is the one path that loads a different project completely
 * and cleanly. A pending autosave is flushed first, so the edit that was
 * being made never loses its last three seconds. */

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatEdited(iso: string): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const minutes = Math.round((Date.now() - then) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days} d ago`
  return new Date(iso).toLocaleDateString()
}

function formatSize(bytes: number): string {
  if (!(bytes > 0)) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

type View = 'projects' | 'trash'
type Layout = 'grid' | 'list'

export function HomeScreen(): JSX.Element {
  const { projectId, switchProject } = useProject()
  const { closeHome, openSettings } = useUiState()
  const { theme, toggleTheme } = useTheme()
  const confirm = useConfirm()
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [trashed, setTrashed] = useState<ProjectSummary[]>([])
  const [view, setView] = useState<View>('projects')
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      return localStorage.getItem('cae-home-layout') === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [search, setSearch] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  /** The side menu (Home, Trash, Continue editing) is hidden until the
   * menu button opens it; it slides out over the page. */
  const [menuOpen, setMenuOpen] = useState(false)
  /** Select mode: a click ticks a card instead of opening it, and the
   * header acts on every ticked project at once. */
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const renameInputRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    const [list, bin] = await Promise.all([window.api.project.list(), window.api.project.listTrash()])
    setProjects(list)
    setTrashed(bin)
  }, [])

  // Also re-read once the startup project has loaded: on a first launch
  // that project is created by ProjectContext a moment after this mounts,
  // and the list fetched before then would not include it.
  useEffect(() => {
    void refresh()
  }, [refresh, projectId])

  useEffect(() => {
    if (renaming) renameInputRef.current?.select()
  }, [renaming])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // Any click outside a card menu closes it.
  useEffect(() => {
    if (!menuFor) return
    const close = (): void => setMenuFor(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [menuFor])

  const chooseLayout = (next: Layout): void => {
    setLayout(next)
    try {
      localStorage.setItem('cae-home-layout', next)
    } catch {
      // Per-viewer convenience only.
    }
  }

  const shown = useMemo(() => {
    const source = view === 'trash' ? trashed : (projects ?? [])
    const q = search.trim().toLowerCase()
    return q ? source.filter((p) => p.name.toLowerCase().includes(q)) : source
  }, [view, projects, trashed, search])

  /** The banner: the latest projects that have something to show. */
  const heroProjects = useMemo(() => (projects ?? []).filter((p) => p.clipCount > 0 && (p.thumbnailUrl || p.previewVideoUrl)).slice(0, 7), [projects])
  const showHero = view === 'projects' && !search.trim() && !selecting && heroProjects.length > 0

  /** The open project is in use (and autosave would write it straight
   * back), so it is never part of a batch move to Trash. */
  const selectable = useMemo(() => shown.filter((p) => !(view === 'projects' && p.id === projectId)), [shown, view, projectId])
  const ticked = useMemo(() => selectable.filter((p) => selected.has(p.id)), [selectable, selected])
  const allTicked = selectable.length > 0 && ticked.length === selectable.length

  const stopSelecting = useCallback((): void => {
    setSelecting(false)
    setSelected(new Set())
  }, [])

  // Another view starts with nothing ticked; Escape leaves Select mode.
  useEffect(() => {
    setSelected(new Set())
  }, [view])
  useEffect(() => {
    if (!selecting) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') stopSelecting()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selecting, stopSelecting])

  const toggleTicked = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const tickAll = (): void => setSelected(allTicked ? new Set() : new Set(selectable.map((p) => p.id)))

  const countLabel = (n: number): string => `${n} project${n === 1 ? '' : 's'}`

  const trashTicked = async (): Promise<void> => {
    if (ticked.length === 0) return
    const ok = await confirm({
      title: `Move ${countLabel(ticked.length)} to Trash?`,
      message: 'They stay in Trash until you delete them forever, so this can be undone. Media files on disk are never touched.',
      confirmLabel: 'Move to Trash',
      danger: true
    })
    if (!ok) return
    for (const p of ticked) await window.api.project.trash(p.id)
    stopSelecting()
    await refresh()
  }

  const restoreTicked = async (): Promise<void> => {
    if (ticked.length === 0) return
    for (const p of ticked) await window.api.project.restore(p.id)
    stopSelecting()
    await refresh()
  }

  const deleteTickedForever = async (): Promise<void> => {
    if (ticked.length === 0) return
    const ok = await confirm({
      title: `Delete ${countLabel(ticked.length)} forever?`,
      message: 'The project files are removed and cannot be brought back. Media files on disk are never touched.',
      confirmLabel: 'Delete forever',
      danger: true
    })
    if (!ok) return
    for (const p of ticked) await window.api.project.deleteForever(p.id)
    stopSelecting()
    await refresh()
  }

  const openProject = async (id: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      if (id === projectId) {
        markHomeSeen()
        closeHome()
        return
      }
      await switchProject(id)
    } finally {
      setBusy(false)
    }
  }

  const createProject = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await switchProject('new')
    } finally {
      setBusy(false)
    }
  }

  const commitRename = async (): Promise<void> => {
    if (!renaming) return
    const name = renaming.name.trim()
    setRenaming(null)
    if (!name) return
    await window.api.project.rename(renaming.id, name)
    await refresh()
  }

  const trashProject = async (p: ProjectSummary): Promise<void> => {
    const ok = await confirm({
      title: `Move "${p.name}" to Trash?`,
      message: 'The project stays in Trash until you delete it forever, so this can be undone.',
      confirmLabel: 'Move to Trash',
      danger: true
    })
    if (!ok) return
    await window.api.project.trash(p.id)
    await refresh()
  }

  const deleteForever = async (p: ProjectSummary): Promise<void> => {
    const ok = await confirm({
      title: `Delete "${p.name}" forever?`,
      message: 'The project file is removed. Media files on disk are never touched.',
      confirmLabel: 'Delete forever',
      danger: true
    })
    if (!ok) return
    await window.api.project.deleteForever(p.id)
    await refresh()
  }

  const restore = async (p: ProjectSummary): Promise<void> => {
    await window.api.project.restore(p.id)
    await refresh()
  }

  // Grid: posters of the projects that have something in them, then the
  // empty ones in a smaller row of their own. List and Trash: one list.
  const homeSections: Array<{ key: string; title: string; small: boolean; items: ProjectSummary[] }> =
    layout === 'list' || view !== 'projects'
      ? [{ key: 'all', title: '', small: false, items: shown }]
      : [
          { key: 'filled', title: '', small: false, items: shown.filter((p) => p.clipCount > 0) },
          { key: 'empty', title: 'Empty projects', small: true, items: shown.filter((p) => p.clipCount === 0) }
        ].filter((section) => section.items.length > 0)

  return (
    <div className="home">
      <header className="home-titlebar">
        <button className={menuOpen ? 'titlebar-icon-button home-menu-button home-menu-button-on' : 'titlebar-icon-button home-menu-button'} title="Menu" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
          <HamburgerIcon size={18} />
        </button>
        <span className="titlebar-logo" aria-hidden="true">
          <SparkleIcon size={16} />
        </span>
        <span className="titlebar-name">Creative AI Editor</span>
        <span className="home-titlebar-spacer" />
        <button className="titlebar-icon-button" title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
          {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
        </button>
        <button className="titlebar-icon-button" title="Settings" onClick={() => openSettings()}>
          <SettingsIcon size={16} />
        </button>
        <WindowControls />
      </header>

      <div className="home-body">
        {menuOpen && <div className="home-sidebar-backdrop" aria-hidden onClick={() => setMenuOpen(false)} />}
        <nav className={menuOpen ? 'home-sidebar home-sidebar-open' : 'home-sidebar'} aria-hidden={!menuOpen}>
          <button
            className={view === 'projects' ? 'home-nav-item home-nav-item-active' : 'home-nav-item'}
            onClick={() => {
              setView('projects')
              setMenuOpen(false)
            }}
          >
            <HomeGlyph />
            Home
          </button>
          <button
            className={view === 'trash' ? 'home-nav-item home-nav-item-active' : 'home-nav-item'}
            onClick={() => {
              setView('trash')
              setMenuOpen(false)
            }}
          >
            <TrashIcon size={16} />
            Trash
            {trashed.length > 0 && <span className="home-nav-count">{trashed.length}</span>}
          </button>
          {projectId && (
            <button
              className="home-nav-item home-nav-continue"
              title="Back to the project that is open"
              onClick={() => {
                markHomeSeen()
                closeHome()
              }}
            >
              <VideoTrackIcon size={16} />
              Continue editing
            </button>
          )}
        </nav>

        <main className="home-main editor-scroll">
          {showHero && <HomeHero projects={heroProjects} currentId={projectId} busy={busy} onOpen={(id) => void openProject(id)} onCreate={() => void createProject()} />}
          {view === 'projects' && !showHero && (
            <button className="home-create" onClick={() => void createProject()} disabled={busy}>
              <span className="home-create-plus">
                <PlusIcon size={18} />
              </span>
              Create project
            </button>
          )}

          <div className="home-list-head">
            <h2 className="home-list-title">
              {view === 'trash' ? 'Trash' : 'Projects'} <span className="home-list-count">({shown.length})</span>
            </h2>
            <div className="home-list-tools">
              {selecting ? (
                <div className="home-select-bar">
                  <button className="home-tool-button" disabled={selectable.length === 0} onClick={tickAll}>
                    <span className={allTicked ? 'home-check home-check-on' : 'home-check'} aria-hidden />
                    {allTicked ? 'Clear all' : 'Select all'}
                  </button>
                  <span className="home-select-count">{ticked.length} selected</span>
                  {view === 'projects' ? (
                    <button className="home-tool-button home-tool-button-danger-solid" disabled={ticked.length === 0} onClick={() => void trashTicked()}>
                      <TrashIcon size={15} />
                      Move to Trash{ticked.length > 0 ? ` (${ticked.length})` : ''}
                    </button>
                  ) : (
                    <>
                      <button className="home-tool-button" disabled={ticked.length === 0} onClick={() => void restoreTicked()}>
                        Restore{ticked.length > 0 ? ` (${ticked.length})` : ''}
                      </button>
                      <button className="home-tool-button home-tool-button-danger-solid" disabled={ticked.length === 0} onClick={() => void deleteTickedForever()}>
                        <TrashIcon size={15} />
                        Delete forever{ticked.length > 0 ? ` (${ticked.length})` : ''}
                      </button>
                    </>
                  )}
                  <button className="home-tool-button" onClick={stopSelecting}>
                    Done
                  </button>
                </div>
              ) : (
                <button className="home-tool-button" disabled={shown.length === 0} onClick={() => setSelecting(true)} title="Pick several projects to move to Trash (or, in Trash, to restore or delete) at once">
                  <span className="home-check" aria-hidden />
                  Select
                </button>
              )}
              <input className="home-search" type="search" placeholder="Search projects…" value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="home-layout-switch" role="group" aria-label="Layout">
                <button className={layout === 'grid' ? 'home-layout-button home-layout-button-active' : 'home-layout-button'} title="Grid" onClick={() => chooseLayout('grid')}>
                  <GridViewIcon size={15} />
                </button>
                <button className={layout === 'list' ? 'home-layout-button home-layout-button-active' : 'home-layout-button'} title="List" onClick={() => chooseLayout('list')}>
                  <ListViewIcon size={15} />
                </button>
              </div>
              {selecting ? null : view === 'projects' ? (
                <button className="home-tool-button" onClick={() => setView('trash')}>
                  <TrashIcon size={15} />
                  Trash
                </button>
              ) : (
                <button className="home-tool-button" onClick={() => setView('projects')}>
                  Back to projects
                </button>
              )}
            </div>
          </div>

          {projects === null ? (
            <div className="home-empty">Loading projects…</div>
          ) : shown.length === 0 ? (
            <div className="home-empty">
              {view === 'trash' ? 'Trash is empty.' : search ? 'No project matches that search.' : 'No projects yet -- create your first one above.'}
            </div>
          ) : (
            <>
              {homeSections.map((section) => {
              const cards = section.items.map((p) => {
                const current = p.id === projectId && view === 'projects'
                const isRenaming = renaming?.id === p.id
                const isTicked = selecting && selected.has(p.id)
                const canTick = selecting && !current
                return (
                  <div
                    key={p.id}
                    className={['home-card', p.clipCount === 0 ? 'home-card-empty' : '', current ? 'home-card-current' : '', view === 'trash' ? 'home-card-trashed' : '', selecting ? 'home-card-selecting' : '', isTicked ? 'home-card-ticked' : '', selecting && current ? 'home-card-locked' : ''].filter(Boolean).join(' ')}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selecting ? isTicked : undefined}
                    title={selecting ? (current ? 'This project is open -- it is not part of the selection' : p.name) : view === 'trash' ? p.name : `Open ${p.name}`}
                    onClick={() => {
                      if (selecting) {
                        if (canTick) toggleTicked(p.id)
                        return
                      }
                      if (view === 'projects' && !isRenaming) void openProject(p.id)
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return
                      if (selecting) {
                        e.preventDefault()
                        if (canTick) toggleTicked(p.id)
                      } else if (e.key === 'Enter' && view === 'projects' && !isRenaming) void openProject(p.id)
                    }}
                  >
                    <div className="home-card-thumb">
                      {canTick && <span className={isTicked ? 'home-card-tick home-card-tick-on' : 'home-card-tick'} aria-hidden />}
                      {p.thumbnailUrl ? <img src={p.thumbnailUrl} alt="" draggable={false} /> : <span className="home-card-thumb-empty" aria-hidden>{p.clipCount === 0 ? 'Empty' : ''}</span>}
                      {p.durationSeconds > 0 && <span className="home-card-duration">{formatDuration(p.durationSeconds)}</span>}
                      {current && <span className="home-card-open-badge">Open</span>}
                    </div>
                    <div className="home-card-body">
                      {isRenaming ? (
                        <input
                          ref={renameInputRef}
                          className="home-card-rename"
                          value={renaming.name}
                          onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename()
                            if (e.key === 'Escape') setRenaming(null)
                          }}
                          onBlur={() => void commitRename()}
                        />
                      ) : (
                        <div className="home-card-name" title={p.name}>
                          {p.name}
                        </div>
                      )}
                      <div className="home-card-meta">
                        {p.clipCount} {p.clipCount === 1 ? 'clip' : 'clips'}
                        <span className="home-card-meta-edited"> · {formatEdited(p.updatedAt)}</span>
                      </div>
                    </div>
                    {layout === 'list' && (
                      <>
                        <span className="home-card-col">{p.durationSeconds > 0 ? formatDuration(p.durationSeconds) : '—'}</span>
                        <span className="home-card-col">{formatEdited(p.updatedAt)}</span>
                        <span className="home-card-col">{formatSize(p.sizeBytes) || '—'}</span>
                      </>
                    )}
                    {selecting ? null : view === 'projects' ? (
                      <div className="home-card-menu-wrap" onPointerDown={(e) => e.stopPropagation()}>
                        <button
                          className="home-card-menu-button"
                          title="More"
                          onClick={(e) => {
                            e.stopPropagation()
                            setMenuFor(menuFor === p.id ? null : p.id)
                          }}
                        >
                          <MenuDotsIcon size={15} />
                        </button>
                        {menuFor === p.id && (
                          <div className="home-card-menu" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => {
                                setMenuFor(null)
                                setRenaming({ id: p.id, name: p.name })
                              }}
                            >
                              Rename
                            </button>
                            <button
                              className="home-card-menu-danger"
                              onClick={() => {
                                setMenuFor(null)
                                void trashProject(p)
                              }}
                            >
                              Move to Trash
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="home-card-trash-actions" onClick={(e) => e.stopPropagation()}>
                        <button className="home-tool-button home-card-trash-restore" title="Restore this project" onClick={() => void restore(p)}>
                          Restore
                        </button>
                        <button className="home-tool-button home-tool-button-danger home-card-trash-delete" title="Delete forever (cannot be undone)" onClick={() => void deleteForever(p)}>
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
              return layout === 'list' ? (
                <div key={section.key} className="home-rows">
                  <div className="home-rows-head" aria-hidden>
                    <span className="home-rows-head-name">Name</span>
                    <span className="home-card-col">Length</span>
                    <span className="home-card-col">Edited</span>
                    <span className="home-card-col">Size</span>
                    <span className="home-rows-head-menu" />
                  </div>
                  {cards}
                </div>
              ) : (
                <PosterStrip key={section.key} title={section.title} small={section.small}>
                  {cards}
                </PosterStrip>
              )
              })}
            </>
          )}
        </main>
      </div>
    </div>
  )
}

function HomeGlyph(): JSX.Element {
  return (
    <svg width={16} height={16} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5 10 3l7 6.5V17a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1z" />
    </svg>
  )
}

/** One row of project posters that scrolls sideways (the streaming-home
 * row), with arrows at its ends while there is more to see that way. */
function PosterStrip({ title, small, children }: { title: string; small: boolean; children: React.ReactNode }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }, [])
  useEffect(() => {
    measure()
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure, children])
  const page = (direction: number): void => {
    const el = ref.current
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: 'smooth' })
  }
  return (
    <section className={small ? 'home-strip-wrap home-strip-wrap-small' : 'home-strip-wrap'}>
      {title && (
        <div className="home-strip-head">
          <h3 className="home-strip-title">{title}</h3>
        </div>
      )}
      <div className="home-strip-frame">
        <div ref={ref} className="home-strip" onScroll={measure}>
          {children}
        </div>
        {edges.left && (
          <button className="home-strip-arrow home-strip-arrow-left" aria-label="Scroll left" onClick={() => page(-1)}>
            <svg width={18} height={18} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: 'scaleX(-1)' }}>
              <path d="m7.5 4 6 6-6 6" />
            </svg>
          </button>
        )}
        {edges.right && (
          <button className="home-strip-arrow home-strip-arrow-right" aria-label="Scroll right" onClick={() => page(1)}>
            <svg width={18} height={18} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m7.5 4 6 6-6 6" />
            </svg>
          </button>
        )}
      </div>
    </section>
  )
}
