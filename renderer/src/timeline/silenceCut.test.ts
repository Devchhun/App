import { describe, expect, it } from 'vitest'
import type { ProjectSequence, Scene, TimelineClip } from '@shared/project'
import { cutTimeSpans, keepPiecesFilter, quietStretches, silenceCutsForClip, silenceTargetClip } from './silenceCut'

const clip = (over: Partial<TimelineClip>): TimelineClip => ({ id: 'c', mediaId: 'm', type: 'video', trackId: 't', startTime: 0, duration: 10, sourceIn: 0, locked: false, ...over })
const seq = (clips: TimelineClip[]): ProjectSequence => ({ clips, tracks: [], duration: 0 }) as unknown as ProjectSequence
const scene = (id: string, startTime: number, endTime: number): Scene => ({ id, startTime, endTime, locked: false }) as unknown as Scene

/** 10 buckets a second; loud everywhere but the given quiet seconds. */
function wave(seconds: number, quiet: Array<[number, number]>): { peaks: number[]; sampleRate: number; bucketCount: number } {
  const peaks: number[] = []
  for (let b = 0; b < seconds * 10; b++) {
    const t = b / 10
    const silent = quiet.some(([s, e]) => t >= s && t < e)
    peaks.push(silent ? -0.001 : -0.5, silent ? 0.001 : 0.5)
  }
  return { peaks, sampleRate: 8000, bucketCount: seconds * 10 }
}

describe('quietStretches / silenceCutsForClip', () => {
  it('finds the pauses between words, not the silence at the ends', () => {
    const w = wave(10, [[0, 0.5], [3, 4], [6, 6.2], [9.5, 10]])
    expect(quietStretches(w, 10, 0, 10, 0.018).map((s) => [s.start, s.end])).toEqual([[0, 0.5], [3, 4], [6, 6.2], [9.5, 10]])
    const cuts = silenceCutsForClip(clip({ type: 'audio', startTime: 20, duration: 10 }), w, 10, { threshold: 0.018, minSilence: 0.3, keep: 0.2 })
    // Only 3-4 s is a pause long enough; 0.1 s of it kept each side.
    expect(cuts).toHaveLength(1)
    expect(cuts[0].source.start).toBeCloseTo(3.1)
    expect(cuts[0].source.end).toBeCloseTo(3.9)
    expect(cuts[0].timeline.start).toBeCloseTo(23.1)
    expect(cuts[0].timeline.end).toBeCloseTo(23.9)
  })
})

describe('keepPiecesFilter', () => {
  it('keeps the pieces between the cuts, in order', () => {
    expect(keepPiecesFilter([{ start: 2, end: 3 }], 5)).toBe('asplit=2[s0][s1];[s0]atrim=start=0.0000:end=2.0000,asetpts=PTS-STARTPTS[k0];[s1]atrim=start=3.0000:end=5.0000,asetpts=PTS-STARTPTS[k1];[k0][k1]concat=n=2:v=0:a=1')
    expect(keepPiecesFilter([], 5)).toBe('atrim=start=0.0000:end=5.0000,asetpts=PTS-STARTPTS')
  })
})

describe('cutTimeSpans', () => {
  it('takes the pause out of every track and keeps them together', () => {
    const voice = clip({ id: 'voice', type: 'audio', duration: 20 })
    const before = clip({ id: 'p1', type: 'image', startTime: 0, duration: 4, pictureFadeIn: 0.25, pictureFadeOut: 0.25 })
    const across = clip({ id: 'p2', type: 'image', startTime: 4, duration: 6 }) // 4-10, pause 5-7 inside
    const after = clip({ id: 'p3', type: 'image', startTime: 10, duration: 5 })
    const video = clip({ id: 'v', type: 'video', trackId: 'v2', startTime: 3, duration: 8, sourceIn: 100 })
    const result = cutTimeSpans(seq([voice, before, across, after, video]), { m: [scene('s1', 4.5, 6), scene('s2', 8, 9)] }, [{ start: 5, end: 7 }], { whole: new Set(['voice']), makeId: () => 'right' })
    const byId = Object.fromEntries(result.sequence.clips.map((c) => [c.id, c]))
    expect(result.removedSeconds).toBe(2)
    expect(byId.voice).toEqual(voice)
    expect(byId.p1).toMatchObject({ startTime: 0, duration: 4, pictureFadeIn: 0.25 })
    expect(byId.p2).toMatchObject({ startTime: 4, duration: 4 })
    expect(byId.p3).toMatchObject({ startTime: 8, duration: 5 })
    // The video is split: its left piece ends at the pause, its right piece
    // picks the film up after it, butted against the left.
    expect(byId.v).toMatchObject({ startTime: 3, duration: 2, sourceOut: 102 })
    expect(byId.right).toMatchObject({ startTime: 5, duration: 4, sourceIn: 104 })
    expect(result.scenesByMedia.m.map((s) => [s.startTime, s.endTime])).toEqual([[4.5, 5], [6, 7]])
  })

  it('removes what lies wholly inside the pause and handles several pauses', () => {
    const result = cutTimeSpans(seq([clip({ id: 'in', type: 'image', startTime: 2.2, duration: 0.5 }), clip({ id: 'end', type: 'image', startTime: 9, duration: 1 })]), {}, [{ start: 2, end: 3 }, { start: 5, end: 6 }])
    expect(result.sequence.clips.map((c) => [c.id, c.startTime])).toEqual([['end', 7]])
    expect(result.removedSeconds).toBe(2)
  })

  it('keeps keyframes with their moment', () => {
    const c = clip({ id: 'k', type: 'image', duration: 10, keyframes: { x: [{ id: 'a', time: 1, value: 0 }, { id: 'b', time: 5, value: 1 }, { id: 'c', time: 8, value: 2 }] } })
    const out = cutTimeSpans(seq([c]), {}, [{ start: 4, end: 6 }]).sequence.clips[0]
    expect(out.keyframes?.x?.map((k) => [k.id, k.time])).toEqual([['a', 1], ['c', 6]])
    expect(out.duration).toBe(8)
  })
})

describe('silenceTargetClip', () => {
  it('takes the selected sound, else the longest one', () => {
    const short = clip({ id: 'a', type: 'audio', duration: 3 })
    const long = clip({ id: 'b', type: 'audio', duration: 30 })
    const picture = clip({ id: 'p', type: 'image', duration: 60 })
    expect(silenceTargetClip([short, long, picture], ['a'])?.id).toBe('a')
    expect(silenceTargetClip([short, long, picture], ['p'])?.id).toBe('b')
    expect(silenceTargetClip([picture], [])).toBeNull()
  })
})
