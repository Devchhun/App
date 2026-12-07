import { describe, expect, it } from 'vitest'
import { numberedChapterLink, numberedChapters, MAX_NUMBERED_CHAPTERS } from './chapterLinks'

describe('numbered chapter links', () => {
  it('finds the chapter number in common link shapes', () => {
    const link = numberedChapterLink('https://www.mangaread.org/manga/i-rely-on-my-invincibility-to-deal-tons-of-damage-passively/chapter-1/')
    expect(link?.number).toBe(1)
    expect(numberedChapters(link!, 1, 3).map((c) => c.url)).toEqual([
      'https://www.mangaread.org/manga/i-rely-on-my-invincibility-to-deal-tons-of-damage-passively/chapter-1/',
      'https://www.mangaread.org/manga/i-rely-on-my-invincibility-to-deal-tons-of-damage-passively/chapter-2/',
      'https://www.mangaread.org/manga/i-rely-on-my-invincibility-to-deal-tons-of-damage-passively/chapter-3/'
    ])
    expect(numberedChapterLink('https://site.com/read/abc/ch_12?lang=en')).toMatchObject({ number: 12, after: '?lang=en' })
    expect(numberedChapterLink('https://site.com/comic/7/episode/40')?.number).toBe(40)
  })

  it('uses the last chapter number, not one in the title', () => {
    const link = numberedChapterLink('https://site.com/manga/chapter-100-heroes/chapter-5')
    expect(link?.number).toBe(5)
    expect(numberedChapters(link!, 6, 6)[0].url).toBe('https://site.com/manga/chapter-100-heroes/chapter-6')
  })

  it('gives nothing for links without a chapter number, or half chapters', () => {
    expect(numberedChapterLink('https://site.com/manga/some-title/')).toBeNull()
    expect(numberedChapterLink('https://site.com/manga/x/chapter-10-5/')).toBeNull()
    expect(numberedChapterLink('not a link')).toBeNull()
  })

  it('keeps a run to a sane size, in order', () => {
    const link = numberedChapterLink('https://site.com/m/chapter-1')!
    expect(numberedChapters(link, 5, 2).map((c) => c.number)).toEqual([2, 3, 4, 5])
    expect(numberedChapters(link, 1, 1000)).toHaveLength(MAX_NUMBERED_CHAPTERS)
  })
})
