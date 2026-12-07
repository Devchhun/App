import { useMemo, useState } from 'react'
import { useUiState } from './UiStateContext'
import { SettingsPanel } from './SettingsPanel'
import { AiSuggestionsPanel } from '../suggestions/AiSuggestionsPanel'
import { LocalAiPanel } from '../localAi/LocalAiPanel'
import { StoryVisualsPanel } from '../story/StoryVisualsPanel'
import { AiEditingPanel } from '../aiEditing/AiEditingPanel'
import { SettingsIcon, SunIcon, TranscriptIcon, SparkleIcon, ChipIcon, StoryIcon, MicrophoneIcon, UpdateIcon, HelpIcon, LockIcon } from './icons'
import { SETTINGS_CATEGORIES, isToolCategory, matchSettingsCategories, type SettingsCategoryId } from './settingsSections'

const CATEGORY_ICONS = {
  appearance: SunIcon,
  transcript: TranscriptIcon,
  sparkle: SparkleIcon,
  chip: ChipIcon,
  story: StoryIcon,
  voice: MicrophoneIcon,
  license: LockIcon,
  updates: UpdateIcon,
  about: HelpIcon
} as const

/** The AI tool panels -- working panels rather than rows of preferences,
 * so they get the whole content pane to themselves (and a wider dialog). */
function ToolPanel({ category }: { category: SettingsCategoryId }): JSX.Element | null {
  switch (category) {
    case 'aiSuggestions':
      return <AiSuggestionsPanel />
    case 'localAi':
      return <LocalAiPanel />
    case 'story':
      return <StoryVisualsPanel />
    case 'aiEditing':
      return <AiEditingPanel />
    default:
      return null
  }
}

/** Settings as its own app-level dialog rather than a left-column view.
 * What's in it -- theme, update checks, which TTS engine runs -- applies to
 * the whole application, so taking over the Media/Templates column to show
 * it was the wrong shape: it hid the project you were working on to display
 * something unrelated to it.
 *
 * Laid out as a preferences window (category rail on the left, one section
 * at a time on the right, search across the lot) rather than one long
 * scroll, so a setting is found by narrowing rather than by reading past
 * everything else on the way to it. */
/** Where the fireflies start, and how slowly each drifts and glows. Fixed,
 * so the dialog looks the same every time it opens. */
const FIREFLIES = [
  { x: 8, y: 22, delay: 0, drift: 14, glow: 3.2, size: 4 },
  { x: 21, y: 78, delay: 2.5, drift: 17, glow: 4.1, size: 3 },
  { x: 34, y: 40, delay: 5, drift: 13, glow: 2.8, size: 3 },
  { x: 47, y: 88, delay: 1.2, drift: 19, glow: 3.6, size: 4 },
  { x: 58, y: 18, delay: 6.3, drift: 15, glow: 4.4, size: 3 },
  { x: 66, y: 62, delay: 3.4, drift: 18, glow: 3.0, size: 5 },
  { x: 77, y: 34, delay: 7.8, drift: 16, glow: 3.8, size: 3 },
  { x: 86, y: 80, delay: 0.8, drift: 20, glow: 4.6, size: 4 },
  { x: 93, y: 12, delay: 4.6, drift: 14, glow: 3.3, size: 3 },
  { x: 14, y: 52, delay: 9, drift: 21, glow: 4.0, size: 3 },
  { x: 52, y: 50, delay: 10.5, drift: 17, glow: 3.5, size: 3 },
  { x: 72, y: 92, delay: 8.2, drift: 15, glow: 2.9, size: 4 }
]

export function SettingsDialog(): JSX.Element | null {
  const { settingsOpen, setSettingsOpen, settingsCategory: category, setSettingsCategory: setCategory } = useUiState()
  const [search, setSearch] = useState('')

  const matches = useMemo(() => matchSettingsCategories(search), [search])

  // Typing narrows the rail; if what's selected drops out of the results,
  // follow the search to the first thing that DID match rather than showing
  // an empty pane next to a list that no longer contains the selection.
  const activeCategory = matches.some((c) => c.id === category) ? category : matches[0]?.id
  const showingTool = activeCategory !== undefined && isToolCategory(activeCategory)

  if (!settingsOpen) return null

  return (
    <div className="modal-overlay" onClick={() => setSettingsOpen(false)}>
      <div className="modal-panel settings-dialog" onClick={(e) => e.stopPropagation()}>
        {/* Dots, and a few slow lights drifting over them like fireflies --
            behind everything, never in the way of a click. */}
        <div className="settings-fireflies" aria-hidden="true">
          {FIREFLIES.map((f, i) => (
            <span key={i} style={{ left: `${f.x}%`, top: `${f.y}%`, animationDelay: `${f.delay}s, ${f.delay / 2}s`, animationDuration: `${f.drift}s, ${f.glow}s`, ['--size' as string]: `${f.size}px` }} />
          ))}
        </div>
        <div className="settings-dialog-head">
          <span className="settings-dialog-title">
            <SettingsIcon size={16} />
            Preferences
          </span>
          <input
            className="settings-dialog-search"
            type="search"
            placeholder="Search settings…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="modal-close" title="Close" onClick={() => setSettingsOpen(false)}>
            ×
          </button>
        </div>

        <div className="settings-dialog-body">
          <nav className="settings-dialog-rail" aria-label="Settings categories">
            {matches.map((c) => (
              <button
                key={c.id}
                className={c.id === activeCategory ? 'settings-rail-item settings-rail-item-active' : 'settings-rail-item'}
                onClick={() => setCategory(c.id)}
              >
                {(() => {
                  const Icon = CATEGORY_ICONS[c.icon]
                  return <Icon size={15} />
                })()}
                {c.label}
              </button>
            ))}
            {matches.length === 0 && <p className="settings-rail-empty">No settings match “{search}”.</p>}
          </nav>

          <div className="settings-dialog-content">
            {activeCategory &&
              (showingTool ? (
                <div className="settings-tool-panel">
                  <ToolPanel category={activeCategory} />
                </div>
              ) : (
                <SettingsPanel category={activeCategory} />
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}
