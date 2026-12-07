import { beforeEach, describe, expect, it } from 'vitest'
import { chapterNumberOf, chaptersLeft, clearMadeChapters, forgetSeries, lastRemembered, madeChapters, markChapterMade, readSeries, rememberChapter, seriesKeyOf, storyBefore } from './seriesMemory'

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

describe('chapters made in a project', () => {
  it('a stopped run carries on from the first chapter not made', () => {
    const series = 'mangaread.org/manga/x'
    markChapterMade('p1', series, 1)
    markChapterMade('p1', series, 2)
    markChapterMade('p1', series, 2)
    expect(madeChapters('p1', series)).toEqual([1, 2])
    expect(madeChapters('p2', series)).toEqual([])
    const run = [1, 2, 3, 4].map((number) => ({ number, url: `u${number}` }))
    expect(chaptersLeft(run, madeChapters('p1', series)).map((c) => c.number)).toEqual([3, 4])
    clearMadeChapters('p1', series)
    expect(madeChapters('p1', series)).toEqual([])
  })
  it('remembers nothing without a series or a chapter number', () => {
    markChapterMade('p1', null, 1)
    markChapterMade('p1', 's', null)
    expect(madeChapters('p1', 's')).toEqual([])
  })
})
