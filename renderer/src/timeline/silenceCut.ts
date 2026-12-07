// Remove Silences: the pauses in a voice cut out of the WHOLE Timeline at
// once. Cutting only the sound would slide every word ahead of its picture
// and subtitle, so each pause is taken out of every track at the same
// moment: pictures, video, cut-out characters, other sounds and the text
// scenes all close up together and stay with the voice.
import type { ProjectSequence, Scene, TimelineClip } from '@shared/project'
import type { WaveformData } from '@shared/media'
import type { ClipKeyframes } from '@shared/keyframes'
import { computeSequenceDuration, sanitizeLinkedClips } from '@shared/project'
import { clipRate, sourceEnd } from '@shared/clipTiming'

export interface SilenceCutOptions {
  /** Louder than this (peak, 0-1) is sound: about -35 dB. */
  threshold: number
  /** Pauses shorter than this (seconds) are left alone: they are breaths. */
  minSilence: number
  /** Silence kept where a pause was (seconds), half each side, so the words
   * do not run into each other. */
  keep: number
}

export const DEFAULT_SILENCE_CUT: SilenceCutOptions = { threshold: 0.018, minSilence: 0.3, keep: 0.12 }

export interface TimeSpan {
  start: number
  end: number
}

/** Quiet stretches of a sound between `from` and `to` (seconds of the
 * file), read off its waveform (one peak pair per bucket). */
export function quietStretches(waveform: WaveformData, fileSeconds: number, from: number, to: number, threshold: number): TimeSpan[] {
  const count = waveform.bucketCount
  if (!(count > 0) || !(fileSeconds > 0) || !(to > from)) return []
  const perBucket = fileSeconds / count
  const first = Math.max(0, Math.floor(from / perBucket))
  const last = Math.min(count, Math.ceil(to / perBucket))
  const spans: TimeSpan[] = []
  let quietFrom = -1
  for (let b = first; b <= last; b++) {
    const loud = b < last ? Math.max(Math.abs(waveform.peaks[b * 2] ?? 0), Math.abs(waveform.peaks[b * 2 + 1] ?? 0)) >= threshold : true
    if (!loud && quietFrom < 0) quietFrom = b
    if (loud && quietFrom >= 0) {
      spans.push({ start: Math.max(from, quietFrom * perBucket), end: Math.min(to, b * perBucket) })
      quietFrom = -1
    }
  }
  return spans.filter((s) => s.end > s.start)
}

/** The pauses of one sound clip to cut, as spans of the FILE (`source`)
 * and of the Timeline (`timeline`). Silence at the clip's very start or end
 * is not a pause between words and stays. */
export function silenceCutsForClip(clip: TimelineClip, waveform: WaveformData, fileSeconds: number, options: SilenceCutOptions = DEFAULT_SILENCE_CUT): Array<{ source: TimeSpan; timeline: TimeSpan }> {
  const from = clip.sourceIn
  const to = Math.min(sourceEnd(clip), fileSeconds)
  const rate = clipRate(clip)
  const edge = 0.02
  return quietStretches(waveform, fileSeconds, from, to, options.threshold)
    .filter((s) => s.start > from + edge && s.end < to - edge && s.end - s.start >= options.minSilence)
    .map((s) => {
      const source = { start: s.start + options.keep / 2, end: s.end - options.keep / 2 }
      return { source, timeline: { start: clip.startTime + (source.start - from) / rate, end: clip.startTime + (source.end - from) / rate } }
    })
    .filter((c) => c.source.end - c.source.start > 0.01)
}

/** The ffmpeg audio filter that keeps everything of a window but `cuts`
 * (seconds from the window's start): each kept piece trimmed to the sample
 * and joined in order. */
export function keepPiecesFilter(cuts: TimeSpan[], windowSeconds: number): string {
  const keeps: TimeSpan[] = []
  let at = 0
  for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
    if (cut.start > at) keeps.push({ start: at, end: cut.start })
    at = Math.max(at, cut.end)
  }
  if (windowSeconds > at) keeps.push({ start: at, end: windowSeconds })
  if (keeps.length === 0) return 'anull'
  if (keeps.length === 1) return `atrim=start=${keeps[0].start.toFixed(4)}:end=${keeps[0].end.toFixed(4)},asetpts=PTS-STARTPTS`
  const labels = keeps.map((_, i) => `[s${i}]`).join('')
  const pieces = keeps.map((k, i) => `[s${i}]atrim=start=${k.start.toFixed(4)}:end=${k.end.toFixed(4)},asetpts=PTS-STARTPTS[k${i}]`)
  return `asplit=${keeps.length}${labels};${pieces.join(';')};${keeps.map((_, i) => `[k${i}]`).join('')}concat=n=${keeps.length}:v=0:a=1`
}

/** Spans merged where they touch or overlap, latest first. */
function mergedLatestFirst(spans: TimeSpan[]): TimeSpan[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start)
  const merged: TimeSpan[] = []
  for (const s of sorted) {
    const last = merged[merged.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else merged.push({ ...s })
  }
  return merged.reverse()
}

/** Keyframes / markers at clip time `t`: kept before `from`, gone inside
 * the cut, moved earlier by its length after it. */
function cutClipTimes(keyframes: ClipKeyframes | undefined, from: number, to: number): ClipKeyframes | undefined {
  if (!keyframes) return keyframes
  const length = to - from
  const out: ClipKeyframes = {}
  for (const [property, list] of Object.entries(keyframes) as Array<[keyof ClipKeyframes, NonNullable<ClipKeyframes[keyof ClipKeyframes]>]>) {
    out[property] = list.filter((k) => k.time < from || k.time >= to).map((k) => (k.time >= to ? { ...k, time: k.time - length } : k))
  }
  return out
}

function cutMarkers(markers: TimelineClip['markers'], from: number, to: number): TimelineClip['markers'] {
  if (!markers) return markers
  const length = to - from
  return markers.filter((m) => m.offsetSeconds < from || m.offsetSeconds >= to).map((m) => (m.offsetSeconds >= to ? { ...m, offsetSeconds: m.offsetSeconds - length } : m))
}

/** A fade where a sound was cut, short enough to only stop a click. */
const CUT_FADE = 0.01
const EPS = 1e-6

/** Takes `spans` (Timeline seconds) out of every track and every text
 * scene, closing each gap. Clips in `whole` are left as they are (the
 * caller replaces them: the voice whose pauses these are, rendered again
 * as one clip). Locked clips are left alone, as Delete Range does. */
export function cutTimeSpans(
  sequence: ProjectSequence,
  scenesByMedia: Record<string, Scene[]>,
  spans: TimeSpan[],
  options: { whole?: Set<string>; makeId?: () => string } = {}
): { sequence: ProjectSequence; scenesByMedia: Record<string, Scene[]>; removedSeconds: number } {
  const whole = options.whole ?? new Set<string>()
  const makeId = options.makeId ?? (() => crypto.randomUUID())
  let clips = sequence.clips
  let scenes = scenesByMedia
  let removedSeconds = 0
  for (const span of mergedLatestFirst(spans)) {
    const { start: a, end: b } = span
    const length = b - a
    removedSeconds += length
    // A video/sound split by this cut: its right piece's new id, so a
    // linked pair split together stays linked piece to piece.
    const rightIds = new Map<string, string>()
    const rightIdOf = (id: string): string => {
      let next = rightIds.get(id)
      if (!next) {
        next = makeId()
        rightIds.set(id, next)
      }
      return next
    }
    const next: TimelineClip[] = []
    for (const c of clips) {
      const s = c.startTime
      const e = s + c.duration
      if (c.locked || whole.has(c.id) || e <= a + EPS) {
        next.push(c)
        continue
      }
      if (s >= b - EPS) {
        next.push({ ...c, startTime: s - length })
        continue
      }
      if (s >= a - EPS && e <= b + EPS) continue // wholly inside the pause
      const from = Math.max(s, a) - s
      const to = Math.min(e, b) - s
      if (c.type === 'image') {
        // A still picture just gets shorter (split, its fade-in would show
        // again mid-picture).
        next.push({ ...c, startTime: s < a ? s : a, duration: c.duration - (to - from), keyframes: cutClipTimes(c.keyframes, from, to), markers: cutMarkers(c.markers, from, to) })
        continue
      }
      const rate = clipRate(c)
      if (s < a - EPS && e > b + EPS) {
        next.push({ ...c, duration: from, sourceOut: c.sourceIn + from * rate, fadeOut: CUT_FADE, pictureFadeOut: undefined, keyframes: cutClipTimes(c.keyframes, from, c.duration), markers: cutMarkers(c.markers, from, c.duration) })
        next.push({
          ...c,
          id: rightIdOf(c.id),
          startTime: a,
          duration: e - b,
          sourceIn: c.sourceIn + to * rate,
          fadeIn: CUT_FADE,
          pictureFadeIn: undefined,
          linkedClipId: c.linkedClipId ? rightIdOf(c.linkedClipId) : undefined,
          keyframes: cutClipTimes(c.keyframes, 0, to),
          markers: cutMarkers(c.markers, 0, to)
        })
      } else if (s < a - EPS) {
        // Its end is in the pause.
        next.push({ ...c, duration: from, sourceOut: c.sourceIn + from * rate, fadeOut: Math.min(c.fadeOut ?? CUT_FADE, CUT_FADE), keyframes: cutClipTimes(c.keyframes, from, c.duration), markers: cutMarkers(c.markers, from, c.duration) })
      } else {
        // Its start is in the pause.
        next.push({ ...c, startTime: a, duration: e - b, sourceIn: c.sourceIn + to * rate, fadeIn: Math.min(c.fadeIn ?? CUT_FADE, CUT_FADE), keyframes: cutClipTimes(c.keyframes, 0, to), markers: cutMarkers(c.markers, 0, to) })
      }
    }
    clips = next
    const nextScenes: Record<string, Scene[]> = {}
    for (const [mediaId, list] of Object.entries(scenes)) {
      nextScenes[mediaId] = list.flatMap((scene) => {
        const s = scene.startTime
        const e = scene.endTime
        if (scene.locked || e <= a + EPS) return [scene]
        if (s >= b - EPS) return [{ ...scene, startTime: s - length, endTime: e - length }]
        const overlap = Math.min(e, b) - Math.max(s, a)
        const startTime = s < a ? s : a
        const endTime = e - overlap - (s < a ? 0 : s - a)
        return endTime - startTime < 0.05 ? [] : [{ ...scene, startTime, endTime }]
      })
    }
    scenes = nextScenes
  }
  clips = sanitizeLinkedClips(clips)
  return { sequence: { ...sequence, clips, duration: computeSequenceDuration(clips) }, scenesByMedia: scenes, removedSeconds }
}

/** The voice the toolbar's Remove Silences works on: the selected sound
 * clip, else the longest one on the Timeline (the narration). */
export function silenceTargetClip(clips: TimelineClip[], selectedIds: string[]): TimelineClip | null {
  const sounds = clips.filter((c) => c.type === 'audio' && !c.locked && c.enabled !== false)
  const picked = sounds.find((c) => selectedIds.includes(c.id))
  if (picked) return picked
  return sounds.reduce<TimelineClip | null>((longest, c) => (!longest || c.duration > longest.duration ? c : longest), null)
}
