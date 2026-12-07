// Translating subtitles through Gemini Chat by hand: the app splits the
// subtitles into parts and writes each part's prompt; the user pastes it into
// Gemini (in its own window), copies the answer back, and the app reads it,
// checks every line came back, and builds the translated SRT. Nothing is sent
// to Google by the app itself.
import { buildGeminiTranslatePrompt, parseGeminiTranslations, type TranslatedPair } from './geminiTranslate'
import { parseSrtToSegments, transcriptSegmentsToSrt } from './srt'
import type { TranscriptSegment } from './transcription'

/** Lines in one part: short enough that a chat answer comes back whole. */
export const CHAT_PART_LINES = 40
/** Earlier lines shown with a part, so names keep their spelling. */
const CONTEXT_LINES = 8

export interface ChatLine {
  /** Its position in the file, from 0. */
  index: number
  start: number
  end: number
  text: string
  translated?: string
}

export interface ChatWorkspace {
  name: string
  target: string
  lines: ChatLine[]
}

/** The subtitles of an .srt file, ready to translate. Null when the file has
 * no subtitle in it. */
export function workspaceFromSrt(name: string, srt: string, target = 'Khmer'): ChatWorkspace | null {
  const { segments } = parseSrtToSegments(srt)
  const lines = segments
    .map((s, i) => ({ index: i, start: s.startTime, end: s.endTime, text: s.text.trim() }))
    .filter((line) => line.text)
    .map((line, i) => ({ ...line, index: i }))
  return lines.length ? { name, target, lines } : null
}

/** Part `part` (from 0): its lines, by position. */
export function partLines(ws: ChatWorkspace, part: number): ChatLine[] {
  return ws.lines.slice(part * CHAT_PART_LINES, (part + 1) * CHAT_PART_LINES)
}

export function partCount(ws: ChatWorkspace): number {
  return Math.ceil(ws.lines.length / CHAT_PART_LINES)
}

/** What to paste into Gemini for these lines: the app's own translation rules
 * (the same as with an API key), the lines just before them with their
 * translations, and an answer format that survives being copied off a web
 * page. `lines` can be a whole part or just its lines still missing. */
export function chatPrompt(ws: ChatWorkspace, lines: ChatLine[]): string {
  const first = lines[0]?.index ?? 0
  const context: TranslatedPair[] = ws.lines
    .slice(Math.max(0, first - CONTEXT_LINES), first)
    .filter((line) => line.translated)
    .map((line) => ({ source: line.text, translated: line.translated! }))
  const base = buildGeminiTranslatePrompt(
    lines.map((line) => ({ segmentId: String(line.index), text: line.text })),
    ws.target,
    context
  )
  return `${base}

ANSWER FORMAT:
Put the whole answer in one code block, one line per key, in the same order:
L1<TAB>translation
L2<TAB>translation
Nothing before or after the code block.`
}

export interface ChatReadResult {
  /** Line index -> its translation. */
  found: Map<number, string>
  /** Lines of the part that did not come back. */
  missing: ChatLine[]
}

const ROW = /^\s*(?:[-*]\s*)?\|?\s*\**\s*L\s*(\d+)\s*\**\s*(?:\t+|\s*\|\s*|\s*[:：.)\-–—]\s*|\s{2,})(.+?)\s*\|?\s*$/i

/** Reads Gemini's answer for these lines: "L1<TAB>…" rows (or "L1: …",
 * "| L1 | … |", what a copied table or list becomes), else the JSON answer the
 * API would give. Each key maps to the line it was sent as; extra, repeated or
 * empty rows are left out, and what is missing is said. */
export function readChatAnswer(answer: string, lines: ChatLine[]): ChatReadResult {
  const found = new Map<number, string>()
  const text = answer.replace(/\r\n?/g, '\n').replace(/```[a-z]*\n?/gi, '\n')
  for (const row of text.split('\n')) {
    const m = ROW.exec(row)
    if (!m) continue
    const line = lines[Number(m[1]) - 1]
    const translated = m[2].replace(/^\*+|\*+$/g, '').trim()
    if (!line || !translated || found.has(line.index)) continue
    found.set(line.index, translated)
  }
  if (found.size === 0) {
    for (const r of parseGeminiTranslations(answer, lines.map((line) => ({ segmentId: String(line.index), text: line.text })))) {
      found.set(Number(r.segmentId), r.translated)
    }
  }
  return { found, missing: lines.filter((line) => !found.has(line.index)) }
}

export function withTranslations(ws: ChatWorkspace, found: Map<number, string>): ChatWorkspace {
  return { ...ws, lines: ws.lines.map((line) => (found.has(line.index) ? { ...line, translated: found.get(line.index) } : line)) }
}

export function translatedCount(ws: ChatWorkspace): number {
  return ws.lines.filter((line) => line.translated).length
}

/** The translated SRT: the same numbering, times and number of subtitles as
 * the original; a line not translated yet keeps its original text. */
export function translatedSrt(ws: ChatWorkspace): string {
  const segments = ws.lines.map(
    (line): TranscriptSegment => ({ id: String(line.index), words: [], startTime: line.start, endTime: line.end, language: 'km', confidence: 1, text: line.translated ?? line.text, needsReview: false })
  )
  return transcriptSegmentsToSrt(segments)
}
