import { PLAIN_TEXT_POSITION } from '@shared/plainText'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { TimelineClip } from '@shared/project'
import { useMedia } from '../media/MediaContext'
import { usePlaybackTime } from '../playback/PlaybackContext'
import { useScenes } from '../scenes/SceneContext'
import { useSequence } from '../sequence/SequenceContext'
import { useHistory } from '../history/HistoryContext'
import { canSplitClip } from '../sequence/sequenceOps'
import { findOrCreateTrack, type OccupiedRange } from './trackModel'
import { AddTrackButton } from './AddTrackButton'
import { CastGlyph, CastWindow } from '../dubbing/CastWindow'
import { useRemoveSilences } from './useRemoveSilences'
import { silenceTargetClip } from './silenceCut'
import { ToggleButton } from './ToggleButton'
import { SelectionToolButton } from './SelectionToolButton'
import { TimelineViewOptionsMenu } from './TimelineViewOptionsMenu'
import { VoiceoverRecorder } from './VoiceoverRecorder'
import { useNarration } from '../narration/NarrationContext'
import { useBrandPreset } from '../brand/BrandPresetContext'
import { EXPORT_ASPECT_RATIO_PARTS } from '@shared/export'
import { clearReframeNote, loadAutoReframeOn, needsReframe, newlyAddedVideoClips, runAutoReframe, saveAutoReframeOn, stopAutoReframe, useAutoReframe } from '../sequence/autoReframe'
import { useProject } from '../project/ProjectContext'
import { canFreezeFrame as canFreezeFrameCheck, useFreezeFrame } from './useFreezeFrame'
import { useTimelineView, MIN_PPS, MAX_PPS } from './TimelineViewContext'
import {
  UndoIcon,
  RedoIcon,
  ScissorsIcon,
  TrimIcon,
  TrashIcon,
  TextToolIcon,
  MagnetIcon,
  RippleIcon,
  LinkIcon,
  LockIcon,
  MirrorIcon,
  ReframeIcon,
  RotateIcon,
  ZoomOutGlyphIcon,
  ZoomInGlyphIcon,
  ZoomToFitIcon
} from '../nav/icons'

/** Identity default for a clip with no transform yet -- same constant
 * ClipPropertiesPanel.tsx uses, kept in sync with it since both read/merge
 * `TimelineClip.transform`. */
const IDENTITY_TRANSFORM = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 }

const ZOOM_SLIDER_MAX = 100
/** Matches SceneContext.insertScene's own fixed default duration for a
 * freshly-added scene. */
const NEW_SCENE_DURATION_SECONDS = 3

function ppsToSlider(pps: number): number {
  return (Math.log(pps / MIN_PPS) / Math.log(MAX_PPS / MIN_PPS)) * ZOOM_SLIDER_MAX
}

function sliderToPps(value: number): number {
  return MIN_PPS * Math.pow(MAX_PPS / MIN_PPS, value / ZOOM_SLIDER_MAX)
}

/** CapCut-style Timeline toolbar, rendered as the first child of
 * `.timeline-root` (directly above the ruler) by Timeline.tsx -- a thin
 * strip matching the reference editor's own toolbar-then-ruler layout, not
 * a Preview-panel control. Two groups: editing tools (left) and Timeline-
 * behavior toggles + zoom (right). Every toggle shows its state via the
 * app's existing cyan/blue accent (see ToggleButton.tsx) -- never a merely-
 * disabled-looking icon for something that's actually available. */
interface Props {
  /** Playhead-anchored zoom (preserves the playhead's on-screen position,
   * same math as the Timeline's own cursor-anchored wheel-zoom) -- used by
   * the zoom in/out buttons and the slider below. "Fit to window" does NOT
   * use this (it deliberately resets the view to show everything, so there's
   * nothing to anchor). */
  onZoom: (newPps: number) => void
  timelineDuration?: number
  /** Timeline owns cross-type selection (including caption blocks). */
  onDeleteSelection?: () => void
  hasAdditionalSelection?: boolean
}

export function TimelineToolbar({ onZoom, timelineDuration, onDeleteSelection, hasAdditionalSelection = false }: Props): JSX.Element {
  const zoomSliderRef = useRef<HTMLDivElement | null>(null)
  const [castOpen, setCastOpen] = useState(false)
  const { removeSilences, busyClipId: removingSilences } = useRemoveSilences()
  const { items, selectedId } = useMedia()
  const { currentTime } = usePlaybackTime()
  const { scenesByMedia, selectedSceneId, deleteScene, splitScene, insertScene } = useScenes()
  const {
    sequence,
    selectedTimelineClipIds,
    splitSelected,
    deleteSelected,
    trimClip,
    ensureTrack,
    addTrack,
    collapseAllTracks,
    toggleClipLock,
    updateClipProperties,
    mirrorClips,
    updateEachClipProperties,
    clearClipSelection
  } = useSequence()
  const { brandPreset } = useBrandPreset()
  const reframe = useAutoReframe()
  // Auto Reframe in one click: the selected video clips, or -- nothing
  // selected -- every video on the main (bottom) video track.
  const reframeTargets = ((): string[] => {
    const selectedVideos = sequence.clips.filter((c) => selectedTimelineClipIds.includes(c.id) && c.type === 'video' && !c.locked)
    if (selectedVideos.length > 0) return selectedVideos.map((c) => c.id)
    const main = [...sequence.tracks].filter((t) => t.kind === 'video').sort((a, b) => a.order - b.order)[0]
    return main ? sequence.clips.filter((c) => c.trackId === main.id && c.type === 'video' && !c.locked).map((c) => c.id) : []
  })()
  const [reframeW, reframeH] = EXPORT_ASPECT_RATIO_PARTS[brandPreset.defaultAspectRatio]
  const frameAspect = reframeW / reframeH
  const reframeContext = {
    clips: sequence.clips,
    pathOf: (id: string) => items.find((m) => m.id === id)?.originalPath,
    frameAspect,
    aspectLabel: brandPreset.defaultAspectRatio,
    apply: updateEachClipProperties
  }
  const handleReframe = (): void => {
    if (reframe.busy) {
      stopAutoReframe()
      return
    }
    void runAutoReframe(reframeTargets, reframeContext)
  }

  // Auto: a video added to the main track in a frame of another shape (a
  // 16:9 drama into a TikTok 9:16) is reframed on its own, without a
  // click. Only video FILES new to the Timeline count -- opening a project,
  // or cutting / splitting / Video Sync of a video already there, leaves the
  // framing alone. A Batch Load's videos are gathered a moment and done
  // together; ones landing while a run goes wait for it to end.
  const [autoReframe, setAutoReframe] = useState(loadAutoReframeOn)
  const { projectId } = useProject()
  const knownMediaRef = useRef<{ project: string | null; media: Set<string> } | null>(null)
  const pendingReframeRef = useRef<Set<string>>(new Set())
  const mainVideoTrackId = [...sequence.tracks].filter((t) => t.kind === 'video').sort((a, b) => a.order - b.order)[0]?.id
  useEffect(() => {
    const onTimeline = new Set(sequence.clips.map((c) => c.mediaId))
    const known = knownMediaRef.current
    if (!known || known.project !== projectId) {
      knownMediaRef.current = { project: projectId, media: onTimeline }
      pendingReframeRef.current.clear()
      return
    }
    if (autoReframe) {
      for (const c of newlyAddedVideoClips(known.media, sequence.clips, mainVideoTrackId)) {
        if (needsReframe(items.find((m) => m.id === c.mediaId)?.metadata, frameAspect)) pendingReframeRef.current.add(c.id)
      }
    }
    knownMediaRef.current = { project: projectId, media: onTimeline }
    if (!autoReframe || pendingReframeRef.current.size === 0 || reframe.busy) return
    const timer = setTimeout(() => {
      const ids = [...pendingReframeRef.current].filter((id) => sequence.clips.some((c) => c.id === id))
      pendingReframeRef.current.clear()
      if (ids.length > 0) void runAutoReframe(ids, { ...reframeContext, auto: true })
    }, 2500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reframeContext is rebuilt each render from these same values.
  }, [sequence.clips, projectId, autoReframe, reframe.busy, mainVideoTrackId, frameAspect, items])
  const { canUndo, canRedo, undo, redo } = useHistory()
  const { triggerFreezeFrame } = useFreezeFrame()
  const narration = useNarration()
  const {
    pixelsPerSecond,
    setPixelsPerSecond,
    timelineViewportWidth,
    rippleOn,
    toggleRipple,
    linkageOn,
    toggleLinkage,
    snappingOn,
    toggleSnapping,
    tool,
    setTool,
    showWaveforms,
    toggleShowWaveforms,
    trackHeightMode,
    setTrackHeightMode,
    skimmerOn,
    toggleSkimmer
  } = useTimelineView()

  const media = items.find((m) => m.id === selectedId)
  const allScenes = Object.values(scenesByMedia).flat()
  const selectedScene = allScenes.find((s) => s.id === selectedSceneId)
  const selectedClipId = selectedTimelineClipIds[0]
  const selectedClip = selectedClipId ? sequence.clips.find((c) => c.id === selectedClipId) : undefined
  const selectedClipMedia = selectedClip ? items.find((m) => m.id === selectedClip.mediaId) : undefined

  // A Timeline clip takes priority over a graphics scene when both are
  // somehow selected at once (they're independent selection states, so this
  // can't normally happen from a single click, only if the user selected one
  // then the other without deselecting).
  const canSplitClipSelection = canSplitClip(selectedClip, currentTime)
  const canSplitSceneSelection = !!selectedScene && !selectedScene.locked && currentTime > selectedScene.startTime && currentTime < selectedScene.endTime
  const canSplit = canSplitClipSelection || canSplitSceneSelection
  const canDelete = !!selectedClip || !!selectedScene || hasAdditionalSelection
  const canTrimToPlayhead = !!selectedClip && !selectedClip.locked && currentTime > selectedClip.startTime && currentTime < selectedClip.startTime + selectedClip.duration
  const canFreezeFrame = canFreezeFrameCheck(selectedClip, currentTime)
  const canTransformClip = !!selectedClip && !selectedClip.locked && (selectedClip.type === 'video' || selectedClip.type === 'image')
  const sceneMaxEnd = allScenes.reduce((max, s) => Math.max(max, s.endTime), 0)
  const effectiveDuration = timelineDuration ?? Math.max(sequence.duration, sceneMaxEnd > 0 ? sceneMaxEnd + 5 : 0)

  const handleFreezeFrame = (): void => {
    if (!selectedClip) return
    triggerFreezeFrame(selectedClip)
  }

  const handleToggleLock = (): void => {
    if (!selectedClip) return
    toggleClipLock(selectedClip.id)
  }

  // Mirror/Rotate reuse the same TimelineClip.transform field
  // ClipPropertiesPanel.tsx already edits -- no new data model, just a
  // one-click quick-action for two of its numeric fields. Both a no-op on a
  // locked clip (matching every other toolbar mutation's disabled-while-
  // locked convention).
  // The whole video at once: a click flips every picture on the selected
  // pictures' track(s) -- a video cut into a clip per subtitle (and often
  // from many source files) is mirrored whole, not just the clip that
  // happened to be selected. Shift+click flips only the selected clips.
  // Read from the pictures among the selection, not its first clip: Ctrl+A
  // over a video cut into hundreds of clips also selects their sound, and
  // an audio clip first left Mirror greyed out.
  const isPicture = (c: TimelineClip): boolean => !c.locked && (c.type === 'video' || c.type === 'image')
  const isFlipped = (c: TimelineClip): boolean => (c.transform?.scaleX ?? 1) < 0
  const mirrorTargets = sequence.clips.filter((c) => selectedTimelineClipIds.includes(c.id) && isPicture(c))
  const mirrorTracks = new Set(mirrorTargets.map((c) => c.trackId))
  const mirrorTrackClips = sequence.clips.filter((c) => mirrorTracks.has(c.trackId) && isPicture(c))
  // On only when the whole track is flipped: a track where a few clips were
  // flipped one at a time gets the rest flipped on the next click.
  const isMirrored = mirrorTrackClips.length > 0 && mirrorTrackClips.every(isFlipped)
  // One change for them all (a change per clip froze the app on a video
  // cut into a clip per subtitle).
  const handleMirror = (event: MouseEvent): void => {
    if (event.shiftKey) {
      if (mirrorTargets.length > 0) mirrorClips(mirrorTargets.map((c) => c.id), !mirrorTargets.every(isFlipped))
      return
    }
    if (mirrorTrackClips.length > 0) mirrorClips(mirrorTrackClips.map((c) => c.id), !isMirrored)
  }

  const handleRotate = (): void => {
    if (!selectedClip || selectedClip.locked) return
    const transform = selectedClip.transform ?? IDENTITY_TRANSFORM
    updateClipProperties(selectedClip.id, { transform: { ...transform, rotation: (transform.rotation + 90) % 360 } })
  }

  // No manual beginTransaction/endTransaction here -- each of these is a
  // single already-atomic mutation, and HistoryContext's own snapshot-watch
  // effect records it as one entry automatically (see useTimelineShortcuts.ts's
  // doc comment for why wrapping a synchronous single action in
  // begin+mutate+end back-to-back doesn't actually work).
  const handleSplit = (): void => {
    if (canSplitClipSelection) {
      splitSelected(currentTime, { linked: linkageOn })
    } else if (canSplitSceneSelection && selectedScene) {
      splitScene(selectedScene.mediaId, selectedScene.id, currentTime)
    }
  }

  const handleDelete = (): void => {
    if (onDeleteSelection) {
      onDeleteSelection()
      return
    }
    if (selectedClip) {
      // Not gated by Linkage (a movement-coupling toggle) -- a linked pair
      // is one logical clip for deletion, so this always takes the linked
      // partner along too (deleteSelected's own default). Previously this
      // left a clip's linked partner silently orphaned on the Timeline
      // whenever Linkage happened to be off.
      deleteSelected()
    } else if (selectedScene) {
      deleteScene(selectedScene.mediaId, selectedScene.id)
    }
  }

  const handleTrimLeftToPlayhead = (): void => {
    if (!selectedClip || !canTrimToPlayhead) return
    trimClip(selectedClip.id, 'left', currentTime, selectedClipMedia?.metadata?.durationSeconds, { linked: linkageOn })
  }

  const handleTrimRightToPlayhead = (): void => {
    if (!selectedClip || !canTrimToPlayhead) return
    trimClip(selectedClip.id, 'right', currentTime, selectedClipMedia?.metadata?.durationSeconds, { linked: linkageOn })
  }

  const handleInsertText = (): void => {
    if (!media) return
    const occupied: OccupiedRange[] = allScenes.map((s) => ({ trackId: s.track, startTime: s.startTime, endTime: s.endTime }))
    // The toolbar's Add Text action owns a real text-kind track. This keeps
    // it above Main Track and gives both its row and item the text glyph,
    // instead of incorrectly presenting user text as an image/graphic.
    const routing = findOrCreateTrack(sequence.tracks, occupied, currentTime, NEW_SCENE_DURATION_SECONDS, 'text')
    if (routing.newTrack) ensureTrack(routing.newTrack)
    // Add Text: just the words, centred -- no box or bar behind them (the
    // Lower Third it used to make always drew both). Its look is set in
    // Properties and it is burned in by Export (shared/plainText.ts).
    insertScene(media.id, currentTime, routing.trackId, 'plain-text', {
      position: { ...PLAIN_TEXT_POSITION },
      textAlign: 'center',
      lockAspectRatio: false,
      visualText: 'Text'
    })
    // The new text is what is being worked on: its Properties show, not
    // those of a clip that happened to be selected.
    clearClipSelection()
  }

  const zoomToFit = (): void => {
    if (effectiveDuration > 0) {
      setPixelsPerSecond(Math.max(MIN_PPS, Math.min(MAX_PPS, timelineViewportWidth / effectiveDuration)))
    }
  }

  const zoomStep = (factor: number): void => {
    onZoom(Math.max(MIN_PPS, Math.min(MAX_PPS, pixelsPerSecond * factor)))
  }

  const zoomFromPointer = (clientX: number): void => {
    const bounds = zoomSliderRef.current?.getBoundingClientRect()
    if (!bounds || bounds.width <= 0) return
    const value = Math.max(0, Math.min(ZOOM_SLIDER_MAX, ((clientX - bounds.left) / bounds.width) * ZOOM_SLIDER_MAX))
    onZoom(Math.min(MAX_PPS, Math.max(MIN_PPS, sliderToPps(value))))
  }

  const zoomSliderValue = Math.max(0, Math.min(ZOOM_SLIDER_MAX, ppsToSlider(pixelsPerSecond)))

  return (
    <div className="timeline-toolbar">
      <div className="timeline-tool-group">
        <SelectionToolButton tool={tool} onChange={setTool} />
        <ToggleButton icon={<UndoIcon size={15} />} label="Undo" shortcut="Ctrl+Z" active={false} disabled={!canUndo} onClick={undo} />
        <ToggleButton icon={<RedoIcon size={15} />} label="Redo" shortcut="Ctrl+Shift+Z" active={false} disabled={!canRedo} onClick={redo} />
        <ToggleButton icon={<ScissorsIcon />} label="Split at Playhead" shortcut="S" active={false} disabled={!canSplit} onClick={handleSplit} />
        <ToggleButton
          icon={<TrimIcon />}
          label="Trim Left to Playhead"
          active={false}
          disabled={!canTrimToPlayhead}
          onClick={handleTrimLeftToPlayhead}
        />
        <ToggleButton
          icon={<TrimIcon />}
          label="Trim Right to Playhead"
          active={false}
          disabled={!canTrimToPlayhead}
          onClick={handleTrimRightToPlayhead}
        />
        <ToggleButton icon={<TrashIcon />} label="Delete" shortcut="Delete" active={false} disabled={!canDelete} onClick={handleDelete} />
        <ToggleButton
          icon={<LockIcon locked={!!selectedClip?.locked} />}
          label={selectedClip?.locked ? 'Unlock Clip' : 'Lock Clip'}
          active={!!selectedClip?.locked}
          disabled={!selectedClip}
          onClick={handleToggleLock}
        />
        <ToggleButton icon={<MirrorIcon />} label={isMirrored ? 'Mirror (on: click to turn the whole video back; Shift+click for the selected clips only)' : 'Mirror: flip the whole video left to right (Shift+click for the selected clips only)'} active={isMirrored} disabled={mirrorTargets.length === 0} onClick={handleMirror} />
        <ToggleButton icon={<RotateIcon />} label="Rotate 90°" active={false} disabled={!canTransformClip} onClick={handleRotate} />
        <button
          type="button"
          className={`timeline-tool-button timeline-add-track-button timeline-reframe-button${reframe.busy ? ' timeline-reframe-busy' : ''}`}
          disabled={!reframe.busy && reframeTargets.length === 0}
          title={
            reframe.busy
              ? 'Auto Reframe is looking for people -- click to stop'
              : `Auto Reframe: fill the ${brandPreset.defaultAspectRatio} frame and follow the people -- ${selectedTimelineClipIds.length > 0 ? `the ${reframeTargets.length} selected video clip(s)` : `all ${reframeTargets.length} videos on the main track`}`
          }
          onClick={handleReframe}
        >
          <ReframeIcon size={15} />
          {reframe.busy ? `${reframe.busy.files > 1 ? `${reframe.busy.file}/${reframe.busy.files} · ` : ''}${reframe.busy.percent}% ✕` : 'Reframe'}
        </button>
        <button
          type="button"
          className={`timeline-tool-button timeline-reframe-auto${autoReframe ? ' timeline-reframe-auto-on' : ''}`}
          role="switch"
          aria-checked={autoReframe}
          title={autoReframe ? 'Auto Reframe is ON: a video added in another shape (16:9 into 9:16) is reframed by itself. Click to turn off.' : 'Auto Reframe is OFF: click to reframe added videos by themselves.'}
          onClick={() => {
            setAutoReframe(!autoReframe)
            saveAutoReframeOn(!autoReframe)
          }}
        >
          Auto
        </button>
        {reframe.note && !reframe.busy && (
          <span className="timeline-reframe-note" role="status" title={reframe.note} onClick={clearReframeNote}>
            {reframe.note}
          </span>
        )}
        <ToggleButton
          icon={<span className="timeline-toolbar-freeze-glyph">❄</span>}
          label="Freeze Frame"
          active={false}
          disabled={!canFreezeFrame}
          onClick={handleFreezeFrame}
        />
        <ToggleButton icon={<TextToolIcon />} label={media ? 'Insert a blank text graphic at the playhead' : 'Import media first'} active={false} disabled={!media} onClick={handleInsertText} />
        <AddTrackButton onAdd={addTrack} />
        {/* The Cast window: every voice in the video with its speaker's
            face, one voice model chosen per character. */}
        <button className="timeline-tool-button timeline-add-track-button timeline-cast-button" title="Cast: find every voice in the video, see who speaks, and choose a voice model for each" onClick={() => setCastOpen(true)}>
          <CastGlyph size={13} /> Cast
        </button>
        {castOpen && <CastWindow onClose={() => setCastOpen(false)} />}
        {/* Remove Silences: the voice's pauses out of every track at once
            (the selected sound clip, else the longest -- the narration). */}
        {(() => {
          const target = silenceTargetClip(sequence.clips, selectedTimelineClipIds)
          return (
            <ToggleButton
              icon={<SilenceCutGlyph />}
              label={removingSilences ? 'Removing Silences…' : target ? 'Remove Silences -- cut the pauses out of the voice; pictures, video, characters and subtitles are cut at the same moments' : 'Remove Silences -- put a voice (a sound clip) on the Timeline first'}
              active={removingSilences !== null}
              disabled={!target || removingSilences !== null}
              onClick={() => target && void removeSilences(target.id)}
            />
          )
        })()}
      </div>

      <div className="timeline-tool-group timeline-tool-group-right">
        {narration.active && (
          <span className="narration-mode-indicator">
            ● Story Narration
            <button className="narration-mode-indicator-exit" onClick={narration.exitStoryNarration} title="Exit Story Narration and return to Media/AI panels">
              ✕
            </button>
          </span>
        )}
        {/* Accepting a take (and its move to the next segment) happens from
            the Recording Assistant panel's own Redo/Accept & Next buttons,
            shown only once there's actually a take to review -- a second
            copy pinned here sat disabled/grayed-out through the whole
            record step, which read as an inert leftover control rather than
            something to use. */}
        <VoiceoverRecorder />
        <ToggleButton icon={<MagnetIcon />} label="Main Track Auto Magnet — always on" active disabled onClick={() => {}} />
        <ToggleButton icon={<RippleIcon />} label="Auto Ripple" active={rippleOn} onClick={toggleRipple} />
        <ToggleButton icon={<LinkIcon />} label="Linkage" active={linkageOn} onClick={toggleLinkage} />
        <ToggleButton icon={<span className="timeline-toolbar-snap-glyph">◆</span>} label="Snapping" active={snappingOn} onClick={toggleSnapping} />
        <TimelineViewOptionsMenu
          showWaveforms={showWaveforms}
          onToggleShowWaveforms={toggleShowWaveforms}
          trackHeightMode={trackHeightMode}
          onSetTrackHeightMode={setTrackHeightMode}
          skimmerOn={skimmerOn}
          onToggleSkimmer={toggleSkimmer}
          onCollapseAll={() => collapseAllTracks(true)}
          onExpandAll={() => collapseAllTracks(false)}
        />
        <div className="timeline-zoom-group">
          <button className="timeline-tool-button" onClick={() => zoomStep(1 / 1.4)} title="Zoom out">
            <ZoomOutGlyphIcon />
          </button>
          <div
            ref={zoomSliderRef}
            className="timeline-zoom-slider"
            role="slider"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={ZOOM_SLIDER_MAX}
            aria-valuenow={Math.round(zoomSliderValue)}
            aria-label="Timeline zoom"
            onPointerDown={(event) => {
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              zoomFromPointer(event.clientX)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) zoomFromPointer(event.clientX)
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
                event.preventDefault()
                event.stopPropagation()
                onZoom(sliderToPps(Math.max(0, zoomSliderValue - 2)))
              } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
                event.preventDefault()
                event.stopPropagation()
                onZoom(sliderToPps(Math.min(ZOOM_SLIDER_MAX, zoomSliderValue + 2)))
              } else if (event.key === 'Home') {
                event.preventDefault()
                event.stopPropagation()
                onZoom(MIN_PPS)
              } else if (event.key === 'End') {
                event.preventDefault()
                event.stopPropagation()
                onZoom(MAX_PPS)
              }
            }}
            title="Timeline zoom — drag the larger handle, or use arrow keys"
          >
            <span className="timeline-zoom-slider-track"><span className="timeline-zoom-slider-fill" style={{ width: `${zoomSliderValue}%` }} /></span>
            <span className="timeline-zoom-slider-thumb" style={{ left: `${zoomSliderValue}%` }} />
          </div>
          <button className="timeline-tool-button" onClick={() => zoomStep(1.4)} title="Zoom in">
            <ZoomInGlyphIcon />
          </button>
          <button className="timeline-tool-button" onClick={zoomToFit} title="Fit to window">
            <ZoomToFitIcon />
          </button>
        </div>
      </div>
    </div>
  )
}

/** A waveform with a gap cut out of it. */
function SilenceCutGlyph(): JSX.Element {
  return (
    <svg width={16} height={16} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
      <path d="M2 10v0M4.5 7v6M7 5v10M13 6v8M15.5 8v4M18 10v0" />
      <path d="M9.4 3.5v13M10.6 3.5v13" strokeDasharray="1.6 1.8" strokeWidth={1.2} />
    </svg>
  )
}
