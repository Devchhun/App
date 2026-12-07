import { mangatoonComicId } from '@shared/mangaStrip'
import { numberedChapterLink } from './chapterLinks'

/** What AI Manga remembers of a series between episodes: after each chapter
 * is made, the story so far (who the characters are, by the names the
 * narration used, and what has happened), under the chapter's number. A
 * later episode -- in another project, another day -- is told on from the
 * chapters before it, so names stay the same and a viewer who missed an
 * episode still follows. Kept per series (from the chapter link), not per
 * project. */
export interface SeriesMemory {
  title: string
  /** Chapter number -> the story so far at the end of that chapter. */
  chapters: Record<string, string>
}

const KEY = 'cae-ai-manga-series-v1:'
/** Chapters kept per series (the newest). */
const KEEP = 60

/** The series a chapter link belongs to: the MangaToon comic, or the link
 * without its chapter part ("site.com/manga/some-title"). Null when the
 * link names no chapter number (own pictures, a page of another shape). */
export function seriesKeyOf(link: string): string | null {
  const comic = mangatoonComicId(link)
  if (comic) return `mangatoon:${comic}`
  const numbered = numberedChapterLink(link)
  if (!numbered) return null
  try {
    const url = new URL(numbered.before)
    const path = url.pathname.replace(/[^/]*$/, '').replace(/\/+$/, '')
    return `${url.hostname.replace(/^www\./, '')}${path}`.toLowerCase()
  } catch {
    return null
  }
}

/** The chapter number in a link, when it has one. */
export function chapterNumberOf(link: string, episodes?: Array<{ number: number; url: string }> | null, samePage?: (a: string, b: string) => boolean): number | null {
  const listed = episodes && samePage ? episodes.find((e) => samePage(e.url, link)) : undefined
  if (listed) return listed.number
  return numberedChapterLink(link)?.number ?? null
}

export function readSeries(key: string | null): SeriesMemory | null {
  if (!key) return null
  try {
    const raw = localStorage.getItem(`${KEY}${key}`)
    const parsed = raw ? (JSON.parse(raw) as SeriesMemory) : null
    return parsed && typeof parsed.chapters === 'object' && parsed.chapters ? parsed : null
  } catch {
    return null
  }
}

/** The story at the end of the last chapter remembered BEFORE `chapter`
 * (making chapter 3 again never hears about chapter 5). With no chapter
 * number, the latest one remembered. */
export function storyBefore(memory: SeriesMemory | null, chapter: number | null): { story: string; upTo: number } | null {
  if (!memory) return null
  const numbers = Object.keys(memory.chapters)
    .map(Number)
    .filter((n) => Number.isFinite(n) && memory.chapters[String(n)]?.trim())
    .filter((n) => chapter === null || n < chapter)
    .sort((a, b) => a - b)
  const upTo = numbers[numbers.length - 1]
  return upTo === undefined ? null : { story: memory.chapters[String(upTo)], upTo }
}

/** The highest chapter remembered, for the panel's "remembers up to". */
export function lastRemembered(memory: SeriesMemory | null): number | null {
  const numbers = memory ? Object.keys(memory.chapters).map(Number).filter(Number.isFinite) : []
  return numbers.length ? Math.max(...numbers) : null
}

export function rememberChapter(key: string | null, chapter: number | null, story: string, title: string): void {
  if (!key || chapter === null || !story.trim()) return
  const memory = readSeries(key) ?? { title: '', chapters: {} }
  memory.chapters[String(chapter)] = story.trim()
  if (title) memory.title = title
  const kept = Object.keys(memory.chapters).map(Number).sort((a, b) => b - a).slice(0, KEEP)
  memory.chapters = Object.fromEntries(kept.map((n) => [String(n), memory.chapters[String(n)]]))
  try {
    localStorage.setItem(`${KEY}${key}`, JSON.stringify(memory))
  } catch {
    // Not remembered: the next episode starts without the story before.
  }
}

export function forgetSeries(key: string | null): void {
  if (!key) return
  try {
    localStorage.removeItem(`${KEY}${key}`)
  } catch {
    // Nothing to forget.
  }
}
