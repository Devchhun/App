// AI Dubber: lines a character THINKS rather than says -- the inner voice a
// drama plays with an echo/reverb over a closed mouth. Found three ways:
// Gemini's Auto SRT marks them (it hears the voice), subtitle text gives
// some away ("(…)", "OS:", 内心), and the original audio itself -- a line
// with echo fades out slowly after the voice stops and fills the gaps
// between syllables, where a dry line drops straight back to silence.
// Such a line is dubbed with an echo too (see buildDubbingPostFxFilterGraph).

export type InnerVoiceSource = 'gemini' | 'text' | 'echo' | 'manual'

const INNER_VOICE_TAG = String.raw`(?:OS|O\.S\.|内心|心声|心想|內心|心聲|គិតក្នុងចិត្ត|ក្នុងចិត្ត)`
// "(内心) …" / "OS: …" / "(OS): …" -- compiled once: this runs for every
// line on every render of the AI Dubber's line list.
const INNER_VOICE_TAG_RE = new RegExp(String.raw`^(?:[(（]\s*${INNER_VOICE_TAG}\s*[)）]|${INNER_VOICE_TAG}\s*[:：])`, 'iu')
const BRACKETED_LINE_RE = /^[(（][^()（）]+[)）]$/u

/** Subtitle conventions for a thought: the whole line in brackets, or an
 * inner-voice / voice-over tag in front. Narration tags (旁白) are not
 * thoughts and stay out. */
export function innerVoiceFromText(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (BRACKETED_LINE_RE.test(t)) return true
  return INNER_VOICE_TAG_RE.test(t)
}

export interface EchoAnalysis {
  /** How long the sound takes to fall away after the voice stops (ms). */
  tailMs: number
  /** How far the quiet moments between syllables stay above the room's own
   * floor, 0 (dips reach the floor: dry) .. 1 (never dips: smeared). */
  fill: number
  /** Speech above the background, dB. Below MIN_SNR_DB nothing is judged. */
  snrDb: number
  /** 0..1; ECHO_SCORE_THRESHOLD and up counts as an inner voice. */
  score: number
}

/** Calibrated on Khmer TTS lines (12 lines x silent/music background):
 * dry lines never scored above 0.06; strong echo, reverb and the app's own
 * inner-voice echo scored 0.3-1.0, mild echo under music lower (missed). */
export const ECHO_SCORE_THRESHOLD = 0.4
const FRAME_SECONDS = 0.01
const MIN_SNR_DB = 12

function percentile(values: number[], p: number): number {
  if (values.length === 0) return -120
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))]
}

/** 10 ms frame levels in dB for [fromSeconds, toSeconds) of mono samples. */
export function frameLevelsDb(samples: ArrayLike<number>, sampleRate: number, fromSeconds: number, toSeconds: number): number[] {
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SECONDS))
  const first = Math.max(0, Math.floor(fromSeconds * sampleRate))
  const last = Math.min(samples.length, Math.ceil(toSeconds * sampleRate))
  const out: number[] = []
  for (let i = first; i + frame <= last; i += frame) {
    let sum = 0
    for (let j = i; j < i + frame; j++) sum += samples[j] * samples[j]
    out.push(10 * Math.log10(sum / frame + 1e-12))
  }
  return out
}

/** Echo/reverb on one subtitle line of the ORIGINAL audio. `samples` is the
 * whole track (mono, -1..1); the line is [start, end) in seconds. */
export function analyzeEcho(samples: ArrayLike<number>, sampleRate: number, start: number, end: number): EchoAnalysis {
  // The room without this line: the half second before it.
  const before = frameLevelsDb(samples, sampleRate, Math.max(0, start - 0.6), Math.max(0, start - 0.1))
  // The line plus what follows it. Subtitle times are loose (a cue often
  // ends well after the voice does), so the voice itself is found inside:
  // its first and last loud frame.
  const frames = frameLevelsDb(samples, sampleRate, start, end + 0.9)
  const lineFrames = Math.min(frames.length, Math.round((end + 0.3 - start) / FRAME_SECONDS))
  const speech = frames.slice(0, lineFrames)
  const peak = percentile(speech, 95)
  const floor = before.length >= 10 ? percentile(before, 20) : percentile(speech, 5)
  const snrDb = peak - floor
  if (speech.length < 20 || snrDb < MIN_SNR_DB) return { tailMs: 0, fill: 0, snrDb, score: 0 }

  const loud = peak - 12
  const quiet = Math.max(peak - 30, floor + 4)
  let firstLoud = -1
  let lastLoud = -1
  for (let i = 0; i < lineFrames; i++) {
    if (frames[i] < loud) continue
    if (firstLoud < 0) firstLoud = i
    lastLoud = i
  }
  if (firstLoud < 0 || lastLoud - firstLoud < 10) return { tailMs: 0, fill: 0, snrDb, score: 0 }

  // Tail: from the voice's last loud frame until the level is down near
  // the floor (capped by the 0.9 s looked at).
  let i = lastLoud + 1
  while (i < frames.length && frames[i] > quiet) i++
  const tailMs = (i - lastLoud - 1) * FRAME_SECONDS * 1000

  // Fill: how far the gaps between syllables drop below the voice's peak,
  // within the voice itself. Dry speech drops ~25-30 dB between syllables
  // (or down to the background, when music is louder than that); echo keeps
  // them within ~10-17 dB. Measured against the room the background leaves
  // (at most 32 dB), so music under a dry line does not read as echo.
  // Each gap is judged on its own deepest point, and the typical gap
  // counts: a line with a few long pauses (where even an echo dies away)
  // or a run of words with no pause at all no longer decides it alone.
  const gapDepths: number[] = []
  let gapMin = Infinity
  let gapLength = 0
  for (let f = firstLoud; f <= lastLoud; f++) {
    if (frames[f] < peak - 6) {
      gapMin = Math.min(gapMin, frames[f])
      gapLength++
      continue
    }
    if (gapLength >= 3) gapDepths.push(peak - gapMin)
    gapMin = Infinity
    gapLength = 0
  }
  const depth = gapDepths.length >= 2 ? percentile(gapDepths, 50) : peak - percentile(frames.slice(firstLoud, lastLoud + 1), 25)
  const fill = Math.max(0, Math.min(1, 1 - depth / Math.min(snrDb, 32)))

  // Calibrated on Khmer speech, dry vs echo vs reverb, silent and over
  // music (see innerVoice.test.ts): fill separates them in both; the tail
  // only helps without music, where the background cannot mask it.
  const tailScore = Math.max(0, Math.min(1, (tailMs - 100) / 150))
  const fillScore = Math.max(0, Math.min(1, (fill - 0.25) / 0.3))
  return { tailMs, fill, snrDb, score: Math.round((0.7 * fillScore + 0.3 * tailScore) * 100) / 100 }
}

/** Whether a line is dubbed as an inner voice. A choice made by hand
 * stands; otherwise any detection counts -- Gemini's mark on the
 * transcript line, the subtitle text, or an earlier echo detection. */
export function effectiveInnerVoice(
  state: { innerVoice?: boolean; innerVoiceSource?: InnerVoiceSource } | undefined,
  segment: { innerVoice?: boolean; text: string; editedText?: string }
): boolean {
  if (state?.innerVoiceSource === 'manual') return !!state.innerVoice
  return !!state?.innerVoice || !!segment.innerVoice || innerVoiceFromText(segment.editedText ?? segment.text)
}

/** How a thought is made to sound in the dub -- the effect itself is built
 * in app/main/media/voiceSpace.ts's innerVoiceEchoFilter. The first is the
 * default. */
export const INNER_VOICE_ECHOES = [
  { id: 'cinema', label: 'Cinema', hint: 'As in a film: the words stay clear and a smooth room blooms after them' },
  { id: 'hall', label: 'Hall', hint: 'A soft room around the voice -- how a thought usually sounds in a drama' },
  { id: 'dream', label: 'Dream', hint: 'The room, with one quiet repeat of the voice inside it' },
  { id: 'echo', label: 'Repeats', hint: 'The voice again three times, each fainter' },
  { id: 'soft', label: 'Light', hint: 'Short and close to the voice (the effect of earlier versions)' }
] as const

export type InnerVoiceEcho = (typeof INNER_VOICE_ECHOES)[number]['id']

export const DEFAULT_INNER_VOICE_ECHO: InnerVoiceEcho = 'cinema'

export function isInnerVoiceEcho(value: unknown): value is InnerVoiceEcho {
  return INNER_VOICE_ECHOES.some((style) => style.id === value)
}

/** How long the echo sounds on after the words. */
export const ECHO_TAILS = [
  { id: 'short', label: 'Short' },
  { id: 'normal', label: 'Normal' },
  { id: 'long', label: 'Long' }
] as const
export type EchoTail = (typeof ECHO_TAILS)[number]['id']
export const DEFAULT_ECHO_TAIL: EchoTail = 'normal'
export function isEchoTail(value: unknown): value is EchoTail {
  return ECHO_TAILS.some((tail) => tail.id === value)
}

/** How much echo, 0..100: 50 is the usual amount, the ends 12 dB less and
 * more. */
export const DEFAULT_ECHO_LEVEL = 50
export function cleanEchoLevel(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : DEFAULT_ECHO_LEVEL
}
export function echoLevelDb(level: number | undefined): number {
  return (cleanEchoLevel(level) - 50) * 0.24
}

/** How far away a character marked Far is heard. */
export const FAR_DISTANCES = [
  { id: 'little', label: 'A little', hint: 'Across a room or a courtyard' },
  { id: 'far', label: 'Far', hint: 'Down the street' },
  { id: 'very-far', label: 'Very far', hint: 'Across a valley: much of the open place around the voice' }
] as const
export type FarDistance = (typeof FAR_DISTANCES)[number]['id']
export const DEFAULT_FAR_DISTANCE: FarDistance = 'far'
export function isFarDistance(value: unknown): value is FarDistance {
  return FAR_DISTANCES.some((distance) => distance.id === value)
}

/** How a line marked Whisper sounds: how much of the voice is left in the
 * air of the breath (app/main/media/voiceSpace.ts's whisperFilter). */
export const WHISPER_STYLES = [
  { id: 'breath', label: 'Soft breath', hint: 'A breathy whisper: the air, and a little of the voice' },
  { id: 'mostly', label: 'Clear air', hint: 'A whisper you hear as air: mostly breath, the words easy to follow' },
  { id: 'air', label: 'Strong hiss', hint: 'Only breath, a strong hiss of air' }
] as const
export type WhisperStyle = (typeof WHISPER_STYLES)[number]['id']
export const DEFAULT_WHISPER_STYLE: WhisperStyle = 'mostly'
export function isWhisperStyle(value: unknown): value is WhisperStyle {
  return WHISPER_STYLES.some((style) => style.id === value)
}

/** Detect Gender's Echo / Far ticks stay on: a tick made on one line is
 * carried to the lines reached after it, until it is taken off. A line
 * already decided -- by hand, or given its voice in this review -- keeps
 * what it has. */
export function carriesTick(sticky: boolean, line: { decidedByHand: boolean; alreadyReviewed: boolean; on: boolean }): boolean {
  return sticky && !line.on && !line.decidedByHand && !line.alreadyReviewed
}
