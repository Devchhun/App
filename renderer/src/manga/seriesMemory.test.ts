import { beforeEach, describe, expect, it } from 'vitest'
import { chapterNumberOf, forgetSeries, lastRemembered, readSeries, rememberChapter, seriesKeyOf, storyBefore } from './seriesMemory'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  } as Storage
})

describe('series memory', () => {
  it('one key for every chapter of a series, whatever the chapter', () => {
    const a = seriesKeyOf('https://www.mangaread.org/manga/i-rely-on-my-invincibility/chapter-1/')
    const b = seriesKeyOf('https://mangaread.org/manga/i-rely-on-my-invincibility/chapter-12')
    expect(a).toBe('mangaread.org/manga/i-rely-on-my-invincibility')
    expect(b).toBe(a)
    expect(seriesKeyOf('https://mangaread.org/manga/another-title/chapter-1')).not.toBe(a)
    expect(seriesKeyOf('https://site.com/no-chapter-here/')).toBeNull()
    expect(chapterNumberOf('https://mangaread.org/manga/x/chapter-7/')).toBe(7)
  })

  it('a chapter hears only the story of the chapters before it', () => {
    const key = 'site/manga/x'
    rememberChapter(key, 1, 'Mo wakes up on Blue Star.', 'X')
    rememberChapter(key, 2, 'Mo awakens a passive talent.', 'X')
    rememberChapter(key, 5, 'Mo beats the dungeon boss.', 'X')
    const memory = readSeries(key)
    expect(storyBefore(memory, 3)).toEqual({ story: 'Mo awakens a passive talent.', upTo: 2 })
    expect(storyBefore(memory, 2)?.upTo).toBe(1)
    expect(storyBefore(memory, 1)).toBeNull()
    expect(storyBefore(memory, null)?.upTo).toBe(5)
    expect(lastRemembered(memory)).toBe(5)
  })

  it('making a chapter again replaces its story; forget clears the series', () => {
    const key = 'site/manga/x'
    rememberChapter(key, 1, 'old', 'X')
    rememberChapter(key, 1, 'new', 'X')
    expect(readSeries(key)?.chapters['1']).toBe('new')
    rememberChapter(null, 1, 'ignored', 'X')
    rememberChapter(key, null, 'ignored', 'X')
    forgetSeries(key)
    expect(readSeries(key)).toBeNull()
  })
})
