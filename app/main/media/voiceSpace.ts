import { DEFAULT_FAR_DISTANCE, DEFAULT_INNER_VOICE_ECHO, DEFAULT_WHISPER_STYLE, echoLevelDb, type EchoTail, type FarDistance, type InnerVoiceEcho, type WhisperStyle } from '@shared/innerVoice'

// The space a dubbed line is heard in: the echo of a thought (inner voice)
// and a character speaking from far away. One ffmpeg filter chain each,
// added after the line's pitch/speed/volume (voxcpmTts.ts).

/** How long the room sounds on, and the silence the clip is given for it. */
const TAILS: Record<EchoTail, { seconds: number; pad: number }> = {
  short: { seconds: 0.8, pad: 0.4 },
  normal: { seconds: 1.1, pad: 0.6 },
  long: { seconds: 1.6, pad: 0.9 }
}

/** A room for the voice to sound in: noise that dies away, convolved with
 * the take (afir) -- a smooth reverb, where a handful of echo taps (what
 * aecho gives) rings like a pipe. Two bands, the bright one dying about
 * twice as fast, as air and walls take the treble first; and it swells in
 * over 40 ms instead of starting on a hard edge. The seeds are fixed: every
 * line gets the same room. Makes the link [<p>ir]. */
function roomChains(p: string, seconds: number, brightTo: number): string[] {
  const noise = (seed: number): string => `anoisesrc=d=${(seconds * 1.05).toFixed(2)}:c=white:r=48000:a=1:s=${seed}:n=256`
  const decay = (s: number): string => `volume=volume='exp(-6.908*t/${s.toFixed(3)})':eval=frame`
  return [
    `${noise(7)},${decay(seconds)},highpass=f=200,lowpass=f=1500[${p}l]`,
    `${noise(11)},${decay(seconds * 0.55)},highpass=f=1500,lowpass=f=${brightTo},volume=-2dB[${p}h]`,
    `[${p}l][${p}h]amix=inputs=2:normalize=0,afade=t=in:d=0.04:curve=qsin[${p}ir]`
  ]
}

/** What brings such a room to the level of the voice itself: measured on
 * real takes (a longer room is louder). */
function roomGainDb(seconds: number): number {
  return -27.5 + 10 * Math.log10(1.1 / seconds)
}

/** The end of the tail faded to nothing, so the clip never stops on sound. */
function fadeEnd(pad: number): string {
  return `areverse,afade=t=in:d=${(pad * 0.7).toFixed(2)}:curve=qsin,areverse`
}

const db = (value: number): string => `${Math.round(value * 10) / 10}dB`
/** What sounds this far under the voice add to it, taken off again. */
const makeup = (...under: number[]): number => -10 * Math.log10(1 + under.reduce((sum, u) => sum + 10 ** (u / 10), 0))

export interface EchoOptions {
  /** 0..100, 50 = the usual amount (shared/innerVoice.ts's echoLevelDb). */
  level?: number
  tail?: EchoTail
}

/** The inner-voice effect (a character's thought), in each of its styles.
 * The voice stays in front and as loud as it was; the echo is under it.
 *   cinema - the thought of a film: the room dips under the words, blooms
 *            as they end, and the voice itself is a touch softer.
 *   hall   - the room alone, 35 ms behind the voice.
 *   dream  - a quieter room, and the voice once more after 230 ms, soft.
 *   echo   - the voice again after 190, 380 and 570 ms, each fainter and
 *            darker; no room.
 *   soft   - three close repeats at 60/120/200 ms (earlier versions). */
export function innerVoiceEchoFilter(style: InnerVoiceEcho = DEFAULT_INNER_VOICE_ECHO, options: EchoOptions = {}): string {
  const change = echoLevelDb(options.level)
  const { seconds, pad } = TAILS[options.tail ?? 'normal']
  const gain = roomGainDb(seconds)
  const wet = (under: number): string => `volume=${db(gain + under)}`
  switch (style) {
    case 'soft': {
      const k = 10 ** (change / 20)
      const decays = [0.22, 0.14, 0.08].map((d) => Math.max(0.005, Math.min(0.9, d * k)).toFixed(3)).join('|')
      return `apad=pad_dur=0.1,aecho=0.85:0.75:60|120|200:${decays},volume=3.4dB,alimiter=limit=0.97:level=0`
    }
    case 'echo': {
      const at = [-12, -19, -26].map((level) => level + change)
      return [
        'aresample=48000,apad=pad_dur=0.6,asplit=4[d][a][b][c]',
        `[a]adelay=190:all=1,highpass=f=200,lowpass=f=3800,volume=${db(at[0])}[a1]`,
        `[b]adelay=380:all=1,highpass=f=250,lowpass=f=2800,volume=${db(at[1])}[b1]`,
        `[c]adelay=570:all=1,highpass=f=300,lowpass=f=2100,volume=${db(at[2])}[c1]`,
        `[d][a1][b1][c1]amix=inputs=4:normalize=0:duration=first,volume=${db(makeup(...at))},${fadeEnd(0.3)},alimiter=limit=0.97:level=0`
      ].join(';')
    }
    case 'dream': {
      const room = -10 + change
      const repeat = -17 + change
      return [
        `aresample=48000,apad=pad_dur=${pad},asplit=3[d][w][e]`,
        ...roomChains('e', seconds, 4200),
        '[w]highpass=f=160,adelay=35:all=1[wp]',
        `[wp][eir]afir=gtype=-1:irfmt=mono,${wet(room)}[wet]`,
        `[e]adelay=230:all=1,highpass=f=250,lowpass=f=2600,volume=${db(repeat)}[e1]`,
        `[d][wet][e1]amix=inputs=3:normalize=0:duration=first,volume=${db(makeup(room, repeat))},${fadeEnd(pad)},alimiter=limit=0.97:level=0`
      ].join(';')
    }
    case 'hall': {
      const room = -9 + change
      return [
        `aresample=48000,apad=pad_dur=${pad},asplit[d][w]`,
        ...roomChains('e', seconds, 4200),
        '[w]highpass=f=160,adelay=35:all=1[wp]',
        `[wp][eir]afir=gtype=-1:irfmt=mono,${wet(room)}[wet]`,
        `[d][wet]amix=inputs=2:normalize=0:duration=first,volume=${db(makeup(room))},${fadeEnd(pad)},alimiter=limit=0.97:level=0`
      ].join(';')
    }
    case 'cinema':
    default: {
      const room = -6 + change
      return [
        `aresample=48000,apad=pad_dur=${pad},asplit=3[d0][w][k]`,
        '[d0]highpass=f=90,treble=g=-2:f=6000[d]',
        ...roomChains('e', seconds, 4000),
        '[w]highpass=f=160,adelay=30:all=1[wp]',
        `[wp][eir]afir=gtype=-1:irfmt=mono,${wet(room)}[wr]`,
        '[wr][k]sidechaincompress=threshold=0.03:ratio=2.5:attack=15:release=320:knee=6[wet]',
        `[d][wet]amix=inputs=2:normalize=0:duration=first,volume=${db(makeup(room - 10) + 0.4)},${fadeEnd(pad)},alimiter=limit=0.97:level=0`
      ].join(';')
    }
  }
}

/** A voice far away, as the dramas do it -- measured on the original voices
 * of one (its far lines against its close ones): the words keep nearly all
 * their brightness and stay on top; around them is a wide, dense haze of the
 * open place, some 11 dB under the voice, that begins with the voice (no
 * gap, so it is never heard as an echo) and melts away slowly. A dulled
 * voice with a loud room (the first try) was heard as Echo; one with no
 * room at all (the second) as a telephone. `place`: the haze under the
 * voice; `high`: where the treble starts to go; `volume`: the line. */
const DISTANCES: Record<FarDistance, { low: number; treble: number; high: number; place: number; volume: number }> = {
  little: { low: 90, treble: -1, high: 12000, place: -14.5, volume: -1 },
  far: { low: 120, treble: -2, high: 9500, place: -11, volume: -2 },
  'very-far': { low: 160, treble: -4, high: 7000, place: -7.5, volume: -4 }
}
const FAR_SECONDS = 2.2
/** Silence given to the haze to die in -- short, so a far line does not push
 * the next one late. */
const FAR_PAD = 0.5
/** What brings the haze to the level of the voice (measured on real takes). */
const FAR_PLACE_GAIN_DB = -28

/** The line becomes stereo. A mono clip is 3 dB down a side in the export
 * and not in the player: halfway, so it is neither too loud in the one nor
 * too quiet in the other. */
const FAR_STEREO_DB = -1.6

/** One side of the open place: noise in three bands, the bright one dying
 * sooner; a different noise on each side makes it wide. Makes [<p>]. */
function openPlace(p: string, seed: number): string[] {
  const band = (n: number, seconds: number, low: number, high: number, gain: number): string =>
    `anoisesrc=d=${(FAR_SECONDS * 0.9).toFixed(2)}:c=white:r=48000:a=1:s=${seed + n}:n=256,volume=volume='exp(-6.908*t/${seconds.toFixed(3)})':eval=frame,highpass=f=${low},lowpass=f=${high},volume=${gain}dB[${p}${n}]`
  return [
    band(1, FAR_SECONDS * 0.8, 220, 600, -3),
    band(2, FAR_SECONDS, 600, 2600, 0),
    band(3, FAR_SECONDS * 0.6, 2600, 7500, -5),
    `[${p}1][${p}2][${p}3]amix=inputs=3:normalize=0,afade=t=in:d=0.012:curve=qsin[${p}]`
  ]
}

export function farVoiceFilter(distance: FarDistance = DEFAULT_FAR_DISTANCE): string {
  const { low, treble, high, place, volume } = DISTANCES[distance]
  return [
    `aresample=48000,aformat=channel_layouts=mono,apad=pad_dur=${FAR_PAD},highpass=f=${low},treble=g=${treble}:f=5000,lowpass=f=${high}:p=1,asplit[fm][fw]`,
    '[fm]pan=stereo|c0=c0|c1=c0[fd]',
    ...openPlace('fl', 21),
    ...openPlace('fr', 41),
    '[fl][fr]join=inputs=2:channel_layout=stereo[fir]',
    '[fw]adelay=6:all=1,highpass=f=180,pan=stereo|c0=c0|c1=c0[fp]',
    `[fp][fir]afir=gtype=-1:irfmt=input,volume=${db(FAR_PLACE_GAIN_DB + place)}[fwet]`,
    `[fd][fwet]amix=inputs=2:normalize=0:duration=first,volume=${db(makeup(place) + volume + FAR_STEREO_DB)},${fadeEnd(FAR_PAD)},alimiter=limit=0.97:level=0`
  ].join(';')
}

/** Each style: how much of the voice stays under the breath, where the
 * breath starts (Hz), how much its air band is lifted, and the level. */
const WHISPER: Record<WhisperStyle, { voice: number; low: number; air: number; airAt: number; gain: number }> = {
  breath: { voice: 0.25, low: 450, air: 5, airAt: 3200, gain: 2 },
  mostly: { voice: 0.1, low: 600, air: 7, airAt: 3500, gain: 3 },
  air: { voice: 0, low: 900, air: 9, airAt: 4500, gain: 4 }
}

/** A whisper made from a spoken take. A real whisper has no voice in it,
 * only breath shaped by the mouth: the take's sound is cut into 5 ms slices
 * (256 samples) whose phases are thrown away and made random -- the shape of
 * every vowel and consonant stays, the voice's pitch goes (its harmonics
 * cannot be told apart in a slice that short; with 21 ms slices about half
 * of it was left). The breath loses its low end and its air (2-9 kHz) is
 * lifted, so the air is clearly heard -- the first version kept it too far
 * down ("make the air heard"); a trace of the voice is mixed back in for
 * the softer styles. Measured on real takes: the air band rose from -9..-17
 * to -3..-10 dB of the sound, and a whisper is about 7 dB under the line
 * spoken. */
export function whisperFilter(style: WhisperStyle = DEFAULT_WHISPER_STYLE): string {
  const { voice, low, air, airAt, gain } = WHISPER[style]
  const breath = "afftfilt=real='hypot(re,im)*cos(2*PI*random(0))':imag='hypot(re,im)*sin(2*PI*random(0))':win_size=256:overlap=0.75"
  return [
    'aresample=48000,aformat=channel_layouts=mono,apad=pad_dur=0.05,asplit[wa][wv]',
    `[wa]${breath},highpass=f=${low},highpass=f=${low},equalizer=f=${airAt}:t=q:w=0.9:g=${air},treble=g=5:f=6500,lowpass=f=11500[wair]`,
    `[wv]highpass=f=300,lowpass=f=3000,volume=${voice}[wvoice]`,
    `[wair][wvoice]amix=inputs=2:normalize=0:duration=first,volume=${gain}dB,alimiter=limit=0.9:level=0`
  ].join(';')
}
