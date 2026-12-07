import { appendGlossaryText, applyGlossary, findLatinPhrases, parseGlossary, type GlossaryEntry } from '@shared/translationGlossary'

export interface FinishKhmerResult {
  /** Lines whose text changed: id -> new text. */
  fixes: Map<string, string>
  /** Entries Gemini gave for English left in the lines, now in the list. */
  added: GlossaryEntry[]
  /** English phrases still left after all of it. */
  leftover: string[]
  error?: string
}

const KHMER = /[ក-៿]/
const EXAMPLES_PER_PHRASE = 2

/** Makes Khmer lines follow the names-and-terms list and leaves no English in
 * them: the list is applied; English still left (names and terms the list
 * does not have) goes to Gemini once, whose Khmer is added to the list -- so
 * the user can correct it and later episodes spell it the same -- and
 * applied too. Lines not in Khmer at all are left alone. */
export async function finishKhmerLines(lines: Array<{ id: string; text: string }>): Promise<FinishKhmerResult> {
  const api = window.api.translation
  let listText = await api.getGlossary()
  let entries = parseGlossary(listText)
  const khmerLines = lines.filter((line) => KHMER.test(line.text))
  const firstPass = khmerLines.map((line) => applyGlossary(line.text, entries))
  const phrases = findLatinPhrases(firstPass)

  let added: GlossaryEntry[] = []
  let error: string | undefined
  if (phrases.length > 0) {
    const examples = phrases.map((phrase) => {
      const needle = phrase.toLowerCase()
      return { phrase, lines: firstPass.filter((text) => text.toLowerCase().includes(needle)).slice(0, EXAMPLES_PER_PHRASE).map((text) => text.slice(0, 160)) }
    })
    const result = await api.khmerTerms(phrases, examples)
    if (result.ok) {
      added = result.data
      if (added.length > 0) {
        const day = new Date().toISOString().slice(0, 10)
        listText = appendGlossaryText(listText, added, `Added by Fix lines ${day} (Gemini) -- correct any you want spelled differently`)
        await api.setGlossary(listText)
        entries = parseGlossary(listText)
      }
    } else {
      error = result.error.message
    }
  }

  const fixes = new Map<string, string>()
  const finalTexts: string[] = []
  for (const line of khmerLines) {
    const fixed = applyGlossary(line.text, entries)
    finalTexts.push(fixed)
    if (fixed !== line.text) fixes.set(line.id, fixed)
  }
  return { fixes, added, leftover: findLatinPhrases(finalTexts), error }
}
