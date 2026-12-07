/** Khmer narration made safe for the voice (KiriTTS): it reads Khmer words
 * well, but digits, signs and Latin letters badly or not at all. Numbers and
 * signs are written out as Khmer words here; Latin words are found so they
 * can be translated (they cannot be guessed in code). */

const UNITS = ['សូន្យ', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន']
const TENS = ['', 'ដប់', 'ម្ភៃ', 'សាមសិប', 'សែសិប', 'ហាសិប', 'ហុកសិប', 'ចិតសិប', 'ប៉ែតសិប', 'កៅសិប']
const SCALES: Array<[number, string]> = [
  [1e9, 'ពាន់លាន'],
  [1e6, 'លាន'],
  [1e5, 'សែន'],
  [1e4, 'ម៉ឺន'],
  [1e3, 'ពាន់'],
  [1e2, 'រយ']
]

/** A whole number as Khmer words: 125 -> មួយរយម្ភៃប្រាំ. */
export function khmerNumberWords(value: number): string {
  if (!Number.isFinite(value)) return ''
  const n = Math.floor(Math.abs(value))
  const sign = value < 0 ? 'ដក' : ''
  if (n < 10) return sign + UNITS[n]
  const words = (k: number): string => {
    if (k === 0) return ''
    if (k < 10) return UNITS[k]
    if (k < 100) return TENS[Math.floor(k / 10)] + (k % 10 ? UNITS[k % 10] : '')
    for (const [size, name] of SCALES) {
      if (k >= size) return words(Math.floor(k / size)) + name + words(k % size)
    }
    return ''
  }
  return sign + words(n)
}

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩'

/** Digits, percentages, plus and times signs written out as Khmer words, and
 * signs the voice would read aloud (or stumble on) taken out. Khmer words,
 * «», ។, ? and ! are left as they are. */
export function speakableKhmer(line: string): string {
  let s = line.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)))
  // 1,000 -> 1000 (a comma between digit groups).
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1')
  s = s.replace(/(\d+)\s*[x×*]\s*(?=\d)/g, '$1 ដង ')
  s = s.replace(/(\d+)\s*[x×](?![A-Za-z])/g, '$1 ដង')
  s = s.replace(/(\d+(?:\.\d+)?)\s*%/g, (_m, num: string) => `${numberWords(num)}ភាគរយ`)
  s = s.replace(/\+\s*(\d)/g, 'បូក $1')
  s = s.replace(/(\d+)\.(\d+)/g, (_m, a: string, b: string) => `${numberWords(a)}ចុច${b.split('').map((d) => UNITS[Number(d)]).join('')}`)
  s = s.replace(/\d+/g, (num) => numberWords(num))
  s = s.replace(/[“”"*#~_^|\\[\](){}<>]/g, ' ')
  s = s.replace(/…|\.{2,}/g, ' ')
  return s.replace(/[ \t]{2,}/g, ' ').trim()
}

function numberWords(text: string): string {
  // Long digit strings (a phone number, an ID) are read digit by digit.
  if (text.length > 12) return text.split('').map((d) => UNITS[Number(d)] ?? '').join(' ')
  return khmerNumberWords(Number(text))
}

/** Words in a line that the Khmer voice cannot read: Latin letters, or
 * letters of another script (Thai, Myanmar, Indian...) that a writer mixed
 * into the Khmer by mistake ("พรสวรรค์", "អူអរ"). */
export function foreignWords(line: string): string[] {
  return line.match(/[^\s\u1780-\u17FF\u19E0-\u19FF\u200B-\u200D«»។៕?!,.:;'’\-–—0-9]+/g) ?? []
}

/** The Latin words left in a line (English, a name not written in Khmer). */
export function latinWords(line: string): string[] {
  return line.match(/[A-Za-z][A-Za-z'-]*/g) ?? []
}
