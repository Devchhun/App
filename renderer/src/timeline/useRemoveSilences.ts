import { useCallback, useEffect, useRef, useState } from 'react'
import { useMedia } from '../media/MediaContext'
import { useSequence } from '../sequence/SequenceContext'
import { useScenes } from '../scenes/SceneContext'
import { useConfirm } from '../ui/ConfirmDialog'
import { clipRate, sourceEnd } from '@shared/clipTiming'
import { computeSequenceDuration } from '@shared/project'
import type { MediaItem } from '@shared/media'
import { DEFAULT_SILENCE_CUT, cutTimeSpans, keepPiecesFilter, silenceCutsForClip } from './silenceCut'

/** How long the voice rendered without its pauses may take to import. */
const IMPORT_TIMEOUT_MS = 60_000

/** Remove Silences on one sound clip (the narration): its pauses are cut
 * out of the whole Timeline (silenceCut.ts). The voice itself is rendered
 * again as ONE file without the pauses and stays one clip -- a narration
 * chopped into hundreds of clips stutters in the Player. One Undo step. */
export function useRemoveSilences(): { removeSilences: (clipId: string) => Promise<void>; busyClipId: string | null } {
  const { items, importPaths } = useMedia()
  const { sequence, restoreSequence } = useSequence()
  const { scenesByMedia, restoreScenesByMedia } = useScenes()
  const confirm = useConfirm()
  const [busyClipId, setBusyClipId] = useState<string | null>(null)
  const sequenceRef = useRef(sequence)
  sequenceRef.current = sequence
  const scenesRef = useRef(scenesByMedia)
  scenesRef.current = scenesByMedia
  const itemsRef = useRef(items)
  itemsRef.current = items

  const waitersRef = useRef<Map<string, (item: MediaItem | null) => void>>(new Map())
  useEffect(() => {
    for (const [path, resolve] of waitersRef.current) {
      const item = items.find((m) => m.originalPath === path)
      if (!item) continue
      if (item.stage === 'error') {
        waitersRef.current.delete(path)
        resolve(null)
      } else if (item.readyToUse || item.stage === 'ready') {
        waitersRef.current.delete(path)
        resolve(item)
      }
    }
  }, [items])
  const importAndWait = useCallback(
    (path: string): Promise<MediaItem | null> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          waitersRef.current.delete(path)
          resolve(null)
        }, IMPORT_TIMEOUT_MS)
        waitersRef.current.set(path, (item) => {
          clearTimeout(timer)
          resolve(item)
        })
        void importPaths([path])
      }),
    [importPaths]
  )

  const removeSilences = useCallback(
    async (clipId: string): Promise<void> => {
      const clip = sequenceRef.current.clips.find((c) => c.id === clipId)
      if (!clip || clip.locked || clip.type !== 'audio') return
      const media = itemsRef.current.find((m) => m.id === clip.mediaId)
      const fileSeconds = media?.metadata?.durationSeconds ?? 0
      if (!media?.originalPath || !media.waveform || !(fileSeconds > 0)) {
        await confirm({ title: 'Remove Silences', message: "This clip's sound is not read yet (its waveform is still being made). Try again in a moment.", hideCancel: true })
        return
      }
      const cuts = silenceCutsForClip(clip, media.waveform, fileSeconds, DEFAULT_SILENCE_CUT)
      if (cuts.length === 0) {
        await confirm({ title: 'Remove Silences', message: `No pause longer than ${DEFAULT_SILENCE_CUT.minSilence} s in this clip.`, hideCancel: true })
        return
      }
      const seconds = cuts.reduce((sum, c) => sum + (c.timeline.end - c.timeline.start), 0)
      const ok = await confirm({
        title: 'Remove Silences',
        message: [
          `${cuts.length} ${cuts.length === 1 ? 'pause' : 'pauses'} in this voice, ${seconds.toFixed(1)} s in all, will be cut out (${DEFAULT_SILENCE_CUT.keep} s of each is kept so the words do not run together).`,
          'Every track is cut at the same moments -- pictures, video, characters, subtitles and text -- so they stay with the voice. Undo puts it all back.'
        ],
        confirmLabel: 'Remove silences'
      })
      if (!ok) return
      setBusyClipId(clipId)
      try {
        const windowStart = clip.sourceIn
        const windowEnd = Math.min(sourceEnd(clip), fileSeconds)
        const filter = keepPiecesFilter(
          cuts.map((c) => ({ start: c.source.start - windowStart, end: c.source.end - windowStart })),
          windowEnd - windowStart
        )
        const rendered = await window.api.dubbing.renderAudioEffect(`silences-${clipId}-${Date.now()}`, media.originalPath, windowStart, windowEnd, filter)
        if (!rendered.ok) {
          await confirm({ title: 'Remove Silences', message: `The voice could not be rendered: ${rendered.error}`, hideCancel: true })
          return
        }
        const item = await importAndWait(rendered.outputPath)
        if (!item) {
          await confirm({ title: 'Remove Silences', message: 'The voice without its pauses could not be imported.', hideCancel: true })
          return
        }
        // The Timeline as it is now (it may have been touched meanwhile).
        const now = sequenceRef.current
        const voice = now.clips.find((c) => c.id === clipId)
        if (!voice) return
        const cut = cutTimeSpans(now, scenesRef.current, cuts.map((c) => c.timeline), { whole: new Set([clipId]) })
        const kept = windowEnd - windowStart - cuts.reduce((sum, c) => sum + (c.source.end - c.source.start), 0)
        const clips = cut.sequence.clips.map((c) => {
          if (c.id !== clipId) return c
          const { audioEffect: _fx, ...rest } = c
          return { ...rest, mediaId: item.id, sourceIn: 0, sourceOut: kept, duration: kept / clipRate(c) }
        })
        // Both in one go: one Undo step.
        restoreSequence({ ...cut.sequence, clips, duration: computeSequenceDuration(clips) })
        restoreScenesByMedia(cut.scenesByMedia)
      } finally {
        setBusyClipId(null)
      }
    },
    [confirm, importAndWait, restoreSequence, restoreScenesByMedia]
  )

  return { removeSilences, busyClipId }
}
