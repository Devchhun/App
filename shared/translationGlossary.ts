// The user's own names-and-terms list for subtitle translation ("Wang Lin =
// វ៉ាងលីន", one per line). Translate puts it in every prompt and then makes
// sure the result follows it. Pure: the desktop's translation services use it,
// and the Android app can too (copy to mobile/shared/).
//
// Two kinds of line:
// - a source name or term on the left (Wang Lin, Dao Intent): the line that
//   names it -- in English, Chinese or any spelling -- uses the right side;
// - a word in the target script on the left (ទេវបុរាណ = ព្រះបុរាណ): a word
//   the user does not want in the translation, replaced by the right side
//   wherever it shows up.

export interface GlossaryEntry {
  from: string
  to: string
}

/** Enough for a whole series' names, Fix lines' additions included. Past
 * it the newest lines are dropped, never the user's own at the top. */
export const MAX_GLOSSARY_ENTRIES = 2000
const MAX_TERM_CHARS = 120

const KHMER = /[ក-៿᧠-᧿]/
/** Characters a model may slip between Khmer letters without meaning anything. */
const ZERO_WIDTH = /[​‌‍﻿]/g
const SEPARATOR = /\s*(?:=>|->|→|=|\t)\s*/

/** True for a line whose left side is a word in Khmer script -- a word to
 * replace in the translation, rather than a source term to translate. */
export function isTargetSideEntry(entry: GlossaryEntry): boolean {
  return KHMER.test(entry.from)
}

function clean(text: string): string {
  return text.replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim().slice(0, MAX_TERM_CHARS)
}

/** Reads the list as the user typed it: "left = right" per line ("=>", "->",
 * "→" or a tab work too). Blank lines and lines starting with # or // are
 * skipped; a left side given twice keeps its last line. */
export function parseGlossary(text: string): GlossaryEntry[] {
  const byKey = new Map<string, GlossaryEntry>()
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    const match = SEPARATOR.exec(line)
    if (!match) continue
    const from = clean(line.slice(0, match.index))
    const to = clean(line.slice(match.index + match[0].length))
    if (!from || !to || from === to) continue
    const key = KHMER.test(from) ? from : from.toLowerCase()
    byKey.delete(key)
    byKey.set(key, { from, to })
  }
  return [...byKey.values()].slice(0, MAX_GLOSSARY_ENTRIES)
}

/** The prompt's section for the list; empty when there is none. */
export function glossaryPromptSection(entries: GlossaryEntry[], targetLanguage: string): string {
  if (entries.length === 0) return ''
  const terms = entries.filter((e) => !isTargetSideEntry(e))
  const banned = entries.filter(isTargetSideEntry)
  const parts: string[] = []
  if (terms.length) {
    parts.push(
      `NAMES AND TERMS -- the user's own list. Always use exactly these ${targetLanguage} forms; they override everything else, including the earlier translations below. ` +
        `The lines may be in another language or spelling (Chinese characters, pinyin, English): any line that names one of these uses the ${targetLanguage} form given here, letter for letter.\n` +
        terms.map((e) => `- ${e.from}  =>  ${e.to}`).join('\n')
    )
  }
  if (banned.length) {
    parts.push(`WORDS NEVER TO USE in ${targetLanguage} -- write the word on the right instead:\n` + banned.map((e) => `- ${e.from}  =>  ${e.to}`).join('\n'))
  }
  return parts.join('\n\n')
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Pattern for one term: Latin terms whole-word, any case, any spacing;
 * Khmer terms letter for letter, ignoring zero-width spaces between letters.
 * A Latin word's edges are Latin letters and digits only: Khmer is written
 * without spaces, so a name often touches Khmer letters (សត្វWangyue). */
function termParts(term: string): { khmer: boolean; first: string; rest: string } {
  const chars = [...term]
  if (KHMER.test(term)) return { khmer: true, first: escapeRegex(chars[0]), rest: chars.slice(1).map((c) => `[\\u200B\\u200C\\u200D\\uFEFF]?${escapeRegex(c)}`).join('') }
  return { khmer: false, first: escapeRegex(chars[0]), rest: chars.slice(1).join('').split(' ').map(escapeRegex).join('\\s+') }
}

/** One pattern for every term, grouped by first letter: at each place in a
 * line only the terms starting with that letter are tried (trying all of a
 * 400-name list everywhere took most of a second on a series). Longest
 * term first within a group. */
function buildPattern(terms: string[]): RegExp {
  const groups = new Map<string, { khmer: boolean; first: string; rests: string[] }>()
  for (const term of terms) {
    const parts = termParts(term)
    const key = `${parts.khmer ? 'k' : 'l'}${parts.khmer ? parts.first : parts.first.toLowerCase()}`
    const group = groups.get(key) ?? { khmer: parts.khmer, first: parts.first, rests: [] }
    group.rests.push(parts.rest)
    groups.set(key, group)
  }
  const alternatives = [...groups.values()].map(({ khmer, first, rests }) => {
    const body = `${first}(?:${rests.join('|')})`
    return khmer ? body : `(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`
  })
  return new RegExp(alternatives.join('|'), 'giu')
}

function termKey(text: string): string {
  const plain = text.replace(ZERO_WIDTH, '').replace(/\s+/g, ' ')
  return KHMER.test(plain) ? plain : plain.toLowerCase()
}

interface CompiledGlossary {
  pattern: RegExp
  replacement: Map<string, string>
}

/** Built once per list and reused for every line: building it for each line
 * made Fix lines on a 3000-line series with a 400-name list take seconds. */
const compiledLists = new WeakMap<GlossaryEntry[], CompiledGlossary>()

function compileGlossary(entries: GlossaryEntry[]): CompiledGlossary {
  const cached = compiledLists.get(entries)
  if (cached) return cached
  const replacement = new Map<string, string>()
  // Right-hand forms map to themselves: "ទេវ = ទេវតា" must not turn an
  // existing ទេវតា into ទេវតាតា.
  for (const e of entries) replacement.set(termKey(e.to), e.to)
  for (const e of entries) replacement.set(termKey(e.from), e.to)
  const terms = [...new Set([...entries.map((e) => e.to), ...entries.map((e) => e.from)])].sort((a, b) => b.length - a.length)
  const compiled = { pattern: buildPattern(terms), replacement }
  compiledLists.set(entries, compiled)
  return compiled
}

/** Makes a translated line follow the list: a word the user does not want is
 * replaced, and a source name the model left untranslated (still "Wang Lin")
 * gets its form from the list. One pass, longest term first; text that is
 * already a right-hand form is left alone, so running it twice changes
 * nothing more. */
export function applyGlossary(text: string, entries: GlossaryEntry[]): string {
  if (!text || entries.length === 0) return text
  const { pattern, replacement } = compileGlossary(entries)
  // (replace with a global pattern always starts from the beginning)
  return text.replace(pattern, (match) => replacement.get(termKey(match)) ?? match)
}

// ---- English left in a Khmer line ------------------------------------------
// A Khmer SRT made elsewhere often keeps names and terms in English
// ("Yan Leizi", "Origin Soul"). Fix lines asks Gemini once for the Khmer of
// each such phrase, adds them to the list (so the user can correct them and
// every episode spells them the same), and replaces them.

const LATIN_PHRASE = /[A-Za-z][A-Za-z'’-]*(?:[ \t]+[A-Za-z][A-Za-z'’-]*)*/g

/** Every run of English words in the lines, once each, most frequent first.
 * A lone letter is not a word to ask about (the "s" left of "Wang Lin's"
 * once the name is in Khmer). */
export function findLatinPhrases(texts: string[]): string[] {
  const counts = new Map<string, { phrase: string; count: number }>()
  for (const text of texts) {
    for (const match of text.match(LATIN_PHRASE) ?? []) {
      const phrase = match.replace(/\s+/g, ' ').trim()
      if (phrase.replace(/[^A-Za-z]/g, '').length < 2) continue
      const key = phrase.toLowerCase()
      const seen = counts.get(key)
      if (seen) seen.count++
      else counts.set(key, { phrase, count: 1 })
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).map((c) => c.phrase)
}

export const khmerTermsResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['terms'],
  properties: {
    terms: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['english', 'khmer'],
        properties: { english: { type: 'string' }, khmer: { type: 'string' } }
      }
    }
  }
}

/** The request for the Khmer of each leftover phrase: the lines it appears
 * in for context, and the user's list as the model for spelling. */
export function buildKhmerTermsPrompt(phrases: string[], examples: Array<{ phrase: string; lines: string[] }>, glossary: GlossaryEntry[]): string {
  const known = glossary.filter((e) => !isTargetSideEntry(e))
  const context = examples.map((e) => `${e.phrase}:\n${e.lines.map((l) => `  - ${l}`).join('\n')}`).join('\n')
  return `These English words were left untranslated in a Khmer dubbing script of a Chinese cultivation drama (donghua). Give the Khmer to put in their place, so the script has no English left.

RULES:
- A person, clan, sect, place or creature name (Chinese pinyin such as Yan Leizi, Tu Si, Luo Tian) is sounded out in Khmer script, the way Khmer dubs write Chinese names, syllable by syllable.
- A word, title or cultivation term (Origin Soul, Formation, Alliance) is translated into the natural Khmer a Khmer dub of a cultivation story uses.
- Follow the spelling style of the user's own list below; a name that shares a syllable with a name there spells that syllable the same way.
- One entry per English item, the English exactly as given. Khmer only: no Latin letters, no notes, no brackets.

USER'S LIST (English => Khmer):
${known.length ? known.map((e) => `- ${e.from} => ${e.to}`).join('\n') : '(empty)'}

WHERE EACH ITEM APPEARS:
${context}

ITEMS:
${phrases.map((p) => `- ${p}`).join('\n')}`
}

/** The model's answer as list entries: only items that were asked for, with
 * a Khmer answer and no Latin letters in it. */
export function parseKhmerTerms(text: string, phrases: string[]): GlossaryEntry[] {
  let parsed: { terms?: unknown }
  try {
    parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')) as { terms?: unknown }
  } catch {
    return []
  }
  if (!Array.isArray(parsed.terms)) return []
  const asked = new Map(phrases.map((p) => [p.toLowerCase(), p]))
  const out: GlossaryEntry[] = []
  for (const raw of parsed.terms as Array<{ english?: unknown; khmer?: unknown }>) {
    const from = asked.get(clean(String(raw?.english ?? '')).toLowerCase())
    const to = clean(String(raw?.khmer ?? ''))
    if (!from || !to || /[A-Za-z]/.test(to) || !KHMER.test(to)) continue
    asked.delete(from.toLowerCase())
    out.push({ from, to })
  }
  return out
}

/** The list text with new entries added at the end, under a note saying
 * where they came from. */
export function appendGlossaryText(text: string, entries: GlossaryEntry[], note: string): string {
  if (entries.length === 0) return text
  const base = text.replace(/\s+$/, '')
  return `${base}${base ? '\n\n' : ''}# ${note}\n${entries.map((e) => `${e.from} = ${e.to}`).join('\n')}\n`
}
