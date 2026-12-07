/** Clip volume above 100% in the Player. An <audio>/<video> element's own
 * `volume` stops at 1, so louder than the source needs a Web Audio gain
 * stage. An element is routed through one only the first time it is asked
 * for more than 100% (from then on it stays routed -- an element can be
 * connected to a MediaElementSource only once); everything else plays
 * exactly as before. The media protocol sends CORS headers and the
 * elements are crossOrigin="anonymous", without which the routed sound
 * would come out silent. Export applies the same gain with ffmpeg's
 * `volume` filter, and the same limiting. */
let context: AudioContext | null = null
const gains = new WeakMap<HTMLMediaElement, GainNode>()

let limiter: DynamicsCompressorNode | null = null

/** Louder than 100% must not go past full scale: a dub line (already made
 * to peak near the top) at 300% was cut flat at every loud syllable and
 * crackled. One limiter for every boosted element, so their sum is held
 * too; below its threshold it changes nothing (Export: alimiter). */
function sharedLimiter(ctx: AudioContext): AudioNode {
  if (!limiter) {
    limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -2
    limiter.knee.value = 0
    limiter.ratio.value = 20
    limiter.attack.value = 0.002
    limiter.release.value = 0.08
    limiter.connect(ctx.destination)
  }
  return limiter
}

/** The highest clip volume the app offers (Clip Properties > Volume). */
export const MAX_CLIP_VOLUME = 3

/** Sets an element's loudness: `level` 0..MAX_CLIP_VOLUME (1 = as recorded). */
export function setElementLevel(el: HTMLMediaElement, level: number): void {
  const safe = Math.max(0, Math.min(MAX_CLIP_VOLUME, Number.isFinite(level) ? level : 1))
  el.volume = Math.min(1, safe)
  let gain = gains.get(el)
  if (!gain) {
    if (safe <= 1) return
    try {
      context ??= new AudioContext()
      const source = context.createMediaElementSource(el)
      gain = context.createGain()
      source.connect(gain).connect(sharedLimiter(context))
      gains.set(el, gain)
    } catch {
      return // stays at 100% in the Player; Export still applies the gain
    }
  }
  gain.gain.value = Math.max(1, safe)
  if (context?.state === 'suspended') void context.resume()
}
