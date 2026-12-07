import type { MangaEpisode } from '@shared/mangaStrip'

/** A chapter link with its chapter number in it (".../chapter-1",
 * ".../chapter_12/", ".../ch-3", ".../episode/7"): the parts around the
 * number, so the links of the chapters after it can be made -- how
 * "Chapters from..to" works for sites other than MangaToon, which give no
 * chapter list the app can read. */
export interface NumberedChapterLink {
  number: number
  before: string
  after: string
}

/** The chapter word in a path, then the number: the last such in the link. */
const CHAPTER_NUMBER = /(chapter|chap|ch|episode|ep)([-_/.]?)(\d+)(?![\d])/gi

export function numberedChapterLink(link: string): NumberedChapterLink | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol)) return null
  const text = url.href
  const pathStart = text.indexOf(url.pathname, url.origin.length)
  let last: RegExpExecArray | null = null
  for (const match of text.slice(pathStart).matchAll(CHAPTER_NUMBER)) last = match as RegExpExecArray
  if (!last || last.index === undefined) return null
  // A part number ("chapter-10-5", "chapter-10.5") is a half chapter: the
  // links of the whole chapters after it are not made from it.
  const end = pathStart + last.index + last[0].length
  if (/^[-.]\d/.test(text.slice(end))) return null
  const digitsAt = end - last[3].length
  return { number: Number(last[3]), before: text.slice(0, digitsAt), after: text.slice(end) }
}

/** Most chapters made in one run from numbered links. */
export const MAX_NUMBERED_CHAPTERS = 100

/** The chapters from..to as links made from the numbered one. */
export function numberedChapters(link: NumberedChapterLink, from: number, to: number): MangaEpisode[] {
  const first = Math.max(0, Math.floor(Math.min(from, to)))
  const last = Math.min(Math.floor(Math.max(from, to)), first + MAX_NUMBERED_CHAPTERS - 1)
  const chapters: MangaEpisode[] = []
  for (let n = first; n <= last; n++) chapters.push({ number: n, title: `Chapter ${n}`, url: `${link.before}${n}${link.after}` })
  return chapters
}
