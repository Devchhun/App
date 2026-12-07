import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { GeminiKeySnapshot, GeminiKeyState } from './geminiKeyPool'

/** The Router's "Brain" view: a glowing AI brain in the middle of the screen,
 * every Gemini key a circuit line running into it from the left or right
 * edge. Energy flows along the lines of keys that can answer; each answer
 * sends one bright pulse into the brain and makes it flash. All drawn here
 * (SVG), no picture file. Shared by the computer and the phone. */

interface Point {
  x: number
  y: number
}

/** A seeded random, so the brain's folds stay the same from frame to frame. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** A smooth closed curve through the points (Catmull-Rom as cubic Béziers). */
function smoothClosed(points: Point[]): string {
  const n = points.length
  const at = (i: number): Point => points[((i % n) + n) % n]
  let d = `M${at(0).x.toFixed(1)},${at(0).y.toFixed(1)}`
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    d += `C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return `${d}Z`
}

/** A smooth open curve through the points. */
function smoothOpen(points: Point[]): string {
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    d += `C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return d
}

/** The brain's outline in unit space (x -1..1, y about -0.75..0.7), seen from
 * the side, front to the left: frontal, parietal and occipital lobes along the
 * top, the temporal lobe underneath, the cerebellum at the back. */
const OUTLINE: Array<[number, number]> = [
  [-0.93, 0.2], [-1.0, -0.06], [-0.94, -0.33], [-0.78, -0.53], [-0.55, -0.68], [-0.27, -0.76], [0.03, -0.77],
  [0.31, -0.72], [0.56, -0.6], [0.78, -0.42], [0.93, -0.18], [0.97, 0.06], [0.9, 0.27], [0.8, 0.4],
  [0.82, 0.5], [0.72, 0.62], [0.52, 0.68], [0.33, 0.62], [0.2, 0.5], [0.0, 0.47], [-0.25, 0.5],
  [-0.5, 0.46], [-0.72, 0.38]
]

interface BrainShape {
  outline: string
  folds: string[]
  fissures: string[]
  cerebellum: string
  cerebellumLines: string[]
  stem: string
}

/** The brain at its place and size: a bumpy outline (the folds showing at its
 * edge) and the folds, fissures and cerebellum inside it. */
function brainShape(cx: number, cy: number, rx: number, ry: number): BrainShape {
  const to = (x: number, y: number): Point => ({ x: cx + x * rx, y: cy + y * ry })
  // Bumps along the edge: many small lobes, as on a real brain.
  const dense: Point[] = []
  const n = OUTLINE.length
  for (let i = 0; i < n; i++) {
    const [ax, ay] = OUTLINE[i]
    const [bx, by] = OUTLINE[(i + 1) % n]
    for (let k = 0; k < 3; k++) {
      const t = k / 3
      const x = ax + (bx - ax) * t
      const y = ay + (by - ay) * t
      const out = 1 + 0.035 * Math.sin((i * 3 + k) * 2.1)
      dense.push(to(x * out, y * out))
    }
  }
  const random = seeded(7)
  const folds: string[] = []
  // Folds (gyri): meandering lines that wander over the cortex, turning a
  // little at every step, as the grooves of a real brain do.
  for (let f = 0; f < 70; f++) {
    let x = -0.9 + random() * 1.75
    let y = -0.7 + random() * 1.1
    if (x > 0.5 && y > 0.36) continue
    let heading = random() * Math.PI * 2
    const pts: Point[] = [to(x, y)]
    const steps = 5 + Math.floor(random() * 6)
    for (let k = 0; k < steps; k++) {
      heading += (random() - 0.5) * 1.9
      x += Math.cos(heading) * 0.065
      y += Math.sin(heading) * 0.065 * 0.9
      pts.push(to(x, y))
    }
    folds.push(smoothOpen(pts))
  }
  const fissures = [
    // The lateral fissure, between the temporal lobe and the rest.
    smoothOpen([to(-0.62, 0.2), to(-0.3, 0.12), to(0.0, 0.08), to(0.28, -0.04), to(0.48, -0.12)]),
    // The central sulcus, top to middle.
    smoothOpen([to(0.02, -0.76), to(-0.04, -0.5), to(0.04, -0.28), to(-0.06, -0.04), to(0.0, 0.06)])
  ]
  const cerebellum = smoothClosed([to(0.32, 0.47), to(0.6, 0.43), to(0.8, 0.5), to(0.74, 0.63), to(0.52, 0.69), to(0.34, 0.62)])
  const cerebellumLines = [0.5, 0.56, 0.62].map((y, i) => smoothOpen([to(0.38 + i * 0.02, y), to(0.56, y - 0.03), to(0.74 - i * 0.04, y + 0.01)]))
  const stem = smoothOpen([to(0.18, 0.5), to(0.14, 0.7), to(0.1, 0.92), to(0.06, 1.08)])
  return { outline: smoothClosed(dense), folds, fissures, cerebellum, cerebellumLines, stem }
}

/** The richer brain, as in the picture the Router's look comes from: a
 * glass-blue cortex packed with folds, each fold a dark groove with a lit
 * ridge beside it, violet light along its rim, energy veins running out
 * from the AI chip in the middle, the chip's own circuit traces, and a
 * finely lined cerebellum. Unit space as OUTLINE. */
interface BrainArtShape extends BrainShape {
  gyri: string[]
  veins: string[]
  traces: Array<{ d: string; pad: Point }>
  cerebellumFine: string[]
}

function brainArtShape(cx: number, cy: number, rx: number, ry: number, chip: number): BrainArtShape {
  const base = brainShape(cx, cy, rx, ry)
  const to = (x: number, y: number): Point => ({ x: cx + x * rx, y: cy + y * ry })
  const random = seeded(19)
  // Gyri: curling walks whose turn changes slowly, so they coil like folds.
  const gyri: string[] = []
  // Gyri: short worm-like grooves packed side by side, bending gently and
  // never curling into loops.
  for (let f = 0; f < 190; f++) {
    let x = -0.98 + random() * 1.96
    let y = -0.8 + random() * 1.3
    if (x > 0.3 && y > 0.42) continue
    let heading = random() * Math.PI * 2
    const pts: Point[] = [to(x, y)]
    const steps = 3 + Math.floor(random() * 5)
    for (let k = 0; k < steps; k++) {
      heading += (random() - 0.5) * 1.1
      x += Math.cos(heading) * 0.05
      y += Math.sin(heading) * 0.05
      pts.push(to(x, y))
    }
    gyri.push(smoothOpen(pts))
  }
  // Veins: bright lines of energy from the chip out over the cortex.
  const veins: string[] = []
  const veinStarts: Array<[number, number, number]> = [
    [-0.16, -0.18, -2.6], [0.16, -0.18, -0.5], [-0.18, 0.08, 3.0], [0.18, 0.06, 0.2],
    [0.0, -0.22, -1.6], [-0.1, 0.2, 2.2], [0.12, 0.2, 1.0], [-0.2, -0.04, -3.0]
  ]
  for (const [sx, sy, dir] of veinStarts) {
    let x = sx
    let y = sy
    let heading = dir
    const pts: Point[] = [to(x, y)]
    for (let k = 0; k < 11; k++) {
      heading += (random() - 0.5) * 0.9
      x += Math.cos(heading) * 0.075
      y += Math.sin(heading) * 0.06
      pts.push(to(x, y))
    }
    veins.push(smoothOpen(pts))
  }
  // The chip's circuit traces: out from each pin, a 45° jog, on, a pad.
  const traces: Array<{ d: string; pad: Point }> = []
  const half = chip / 2
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < 5; k++) {
      const o = (k - 2) * chip * 0.22
      const out = chip * (0.3 + random() * 0.35)
      const jog = chip * (0.18 + random() * 0.3) * (k < 2 ? -1 : k > 2 ? 1 : random() < 0.5 ? -1 : 1)
      const on = chip * (0.2 + random() * 0.5)
      // Along the side's outward direction (nx, ny) and its tangent (tx, ty).
      const [nx, ny, tx, ty] = side === 0 ? [0, -1, 1, 0] : side === 1 ? [1, 0, 0, 1] : side === 2 ? [0, 1, 1, 0] : [-1, 0, 0, 1]
      const a = { x: cx + nx * half * 1.44 + tx * o, y: cy + ny * half * 1.44 + ty * o }
      const b = { x: a.x + nx * out, y: a.y + ny * out }
      const c = { x: b.x + nx * Math.abs(jog) + tx * jog, y: b.y + ny * Math.abs(jog) + ty * jog }
      const e = { x: c.x + nx * on, y: c.y + ny * on }
      traces.push({ d: `M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)} L${c.x.toFixed(1)},${c.y.toFixed(1)} L${e.x.toFixed(1)},${e.y.toFixed(1)}`, pad: e })
    }
  }
  const cerebellumFine = Array.from({ length: 9 }, (_, i) => {
    const y = 0.46 + i * 0.026
    return smoothOpen([to(0.3 + i * 0.006, y + 0.02), to(0.46, y - 0.025), to(0.62, y - 0.02), to(0.8 - i * 0.012, y + 0.012)])
  })
  return { ...base, gyri, veins, traces, cerebellumFine }
}

/** The brain as in the Router's picture, drawn at (cx, cy), rx wide each
 * side. `id` keeps its gradients apart from another brain on the page;
 * `flash` changing makes it light up once (an answer came in).
 *
 * `part` splits it in two for speed: 'still' is everything that does not
 * move (hundreds of folds, blurred light) and 'live' the energy runs and the
 * flash. Put in SVGs of their own, the still one is painted once and kept,
 * instead of again on every frame of the animation beside it. Each part
 * needs its own `id`. */
function BrainArtImpl({ cx, cy, rx, id, flash = 0, part = 'all' }: { cx: number; cy: number; rx: number; id: string; flash?: number; part?: 'all' | 'still' | 'live' }): JSX.Element {
  // Rounder than the plain outline: the picture's brain is a tall one.
  const ry = rx * 0.86
  const chip = rx * 0.3
  const art = useMemo(() => brainArtShape(cx, cy, rx, ry, chip), [cx, cy, rx, ry, chip])
  const ref = (name: string): string => `url(#${id}-${name})`
  const w = Math.max(0.6, rx / 160)
  const runs = (
    <>
      {/* The moving runs carry no blur filter (it would be worked out
          again every frame): a wide faint stroke under each is its glow. */}
      <g className="grt-ba-veins" fill="none" stroke="#9fdcff" strokeOpacity={0.35} strokeWidth={6 * w} strokeLinecap="round">
        {art.veins.map((d, i) => (
          <path key={i} d={d} pathLength={1000} style={{ animationDelay: `${-i * 0.45}s` }} />
        ))}
      </g>
      <g className="grt-ba-veins" fill="none" stroke="#eef9ff" strokeWidth={2 * w} strokeLinecap="round">
        {art.veins.map((d, i) => (
          <path key={i} d={d} pathLength={1000} style={{ animationDelay: `${-i * 0.45}s` }} />
        ))}
      </g>
    </>
  )
  const flashEllipse = flash > 0 && <ellipse key={`flash-${flash}`} className="grt-brain-flash" cx={cx} cy={cy} rx={rx * 1.1} ry={ry * 1.1} filter={ref('bloom')} />
  if (part === 'live') {
    return (
      <g className="grt-ba">
        <defs>
          <filter id={`${id}-bloom`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation={rx * 0.06} />
          </filter>
          <clipPath id={`${id}-clip`}>
            <path d={art.outline} />
          </clipPath>
        </defs>
        <g clipPath={ref('clip')}>{runs}</g>
        {flashEllipse}
      </g>
    )
  }
  const still = part === 'still'
  return (
    <g className="grt-ba">
      <defs>
        <radialGradient id={`${id}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#4d7dff" stopOpacity="0.6" />
          <stop offset="55%" stopColor="#5a3dff" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#5a3dff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-body`} cx="46%" cy="38%" r="68%">
          <stop offset="0%" stopColor="#4f7cff" />
          <stop offset="45%" stopColor="#2f3fe0" />
          <stop offset="80%" stopColor="#4a2fd0" />
          <stop offset="100%" stopColor="#8a48e8" />
        </radialGradient>
        <linearGradient id={`${id}-cere`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7b5cff" />
          <stop offset="100%" stopColor="#c08aff" />
        </linearGradient>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation={rx * 0.045} />
        </filter>
        <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={2.4 * w} result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={`${id}-bloom`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={rx * 0.06} />
        </filter>
        <clipPath id={`${id}-clip`}>
          <path d={art.outline} />
        </clipPath>
        <clipPath id={`${id}-cclip`}>
          <path d={art.cerebellum} />
        </clipPath>
      </defs>

      <ellipse className={still ? undefined : 'grt-brain-halo'} cx={cx} cy={cy} rx={rx * 1.6} ry={ry * 1.6} fill={ref('halo')} />
      <path d={art.stem} fill="none" stroke="#6b8cff" strokeOpacity={0.4} strokeWidth={rx * 0.075} strokeLinecap="round" />
      <path d={art.stem} fill="none" stroke="#bfe0ff" strokeOpacity={0.55} strokeWidth={1.2 * w} transform={`translate(${-rx * 0.02} 0)`} />

      {/* The cortex: the body, its violet rim light, the folds. */}
      <path d={art.outline} fill={ref('body')} />
      <g clipPath={ref('clip')}>
        <path d={art.outline} fill="none" stroke="#c77dff" strokeWidth={rx * 0.16} opacity={0.75} filter={ref('soft')} />
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Each fold a fat rounded ridge: the gaps left between them read as
              the grooves. A lit top edge on each gives it its roundness. */}
          {art.gyri.map((d, i) => (
            <path key={`s${i}`} d={d} stroke="#0d0a52" strokeOpacity={0.55} strokeWidth={rx * 0.062} transform={`translate(${rx * 0.008} ${rx * 0.01})`} />
          ))}
          {art.gyri.map((d, i) => (
            <path key={`g${i}`} d={d} stroke={i % 3 === 0 ? '#6f8dff' : i % 3 === 1 ? '#5468f0' : '#7a63f2'} strokeOpacity={0.9} strokeWidth={rx * 0.05} />
          ))}
          {art.gyri.map((d, i) => (
            <path key={`r${i}`} d={d} stroke="#d2e4ff" strokeOpacity={0.55} strokeWidth={rx * 0.009} transform={`translate(${-rx * 0.01} ${-rx * 0.013})`} />
          ))}
          {art.fissures.map((d, i) => (
            <g key={`f${i}`}>
              <path d={d} stroke="#0a0648" strokeOpacity={0.6} strokeWidth={rx * 0.03} />
              <path d={d} stroke="#d4e6ff" strokeOpacity={0.55} strokeWidth={rx * 0.008} transform={`translate(0 ${-rx * 0.02})`} />
            </g>
          ))}
        </g>
        <g fill="none" stroke="#a9dcff" strokeOpacity={0.55} strokeWidth={1.2 * w} strokeLinecap="round">
          {art.veins.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
        {!still && runs}
        <g fill="none" stroke="#9fe6ff" strokeWidth={1.3 * w} strokeLinejoin="round" filter={ref('glow')} opacity={0.9}>
          {art.traces.map((t, i) => (
            <path key={i} d={t.d} />
          ))}
        </g>
        <g fill="#e2f6ff">
          {art.traces.map((t, i) => (
            <circle key={i} cx={t.pad.x} cy={t.pad.y} r={2 * w} />
          ))}
        </g>
      </g>

      {/* The cerebellum, finely lined. */}
      <path d={art.cerebellum} fill={ref('cere')} fillOpacity={0.8} stroke="#e1ccff" strokeWidth={1.2 * w} filter={ref('glow')} />
      <g clipPath={ref('cclip')} fill="none" stroke="#f1e6ff" strokeOpacity={0.7} strokeWidth={0.9 * w}>
        {art.cerebellumFine.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>

      <path d={art.outline} fill="none" stroke="#a9c8ff" strokeWidth={1.6 * w} strokeOpacity={0.85} filter={ref('glow')} />
      {!still && flashEllipse}

      {/* The AI chip. */}
      <g className="grt-chip" filter={ref('glow')}>
        {Array.from({ length: 5 }, (_, k) => {
          const o = (k - 2) * chip * 0.22
          return (
            <g key={k}>
              <line x1={cx + o} y1={cy - chip * 0.5} x2={cx + o} y2={cy - chip * 0.72} />
              <line x1={cx + o} y1={cy + chip * 0.5} x2={cx + o} y2={cy + chip * 0.72} />
              <line x1={cx - chip * 0.5} y1={cy + o} x2={cx - chip * 0.72} y2={cy + o} />
              <line x1={cx + chip * 0.5} y1={cy + o} x2={cx + chip * 0.72} y2={cy + o} />
            </g>
          )
        })}
        <rect x={cx - chip * 0.5} y={cy - chip * 0.5} width={chip} height={chip} rx={chip * 0.14} style={{ strokeWidth: Math.max(1.2, chip * 0.035) }} />
        <text x={cx} y={cy + chip * 0.02} textAnchor="middle" dominantBaseline="central" style={{ fontSize: chip * 0.42, fontFamily: "ui-sans-serif, system-ui, 'Segoe UI', sans-serif" }}>AI</text>
      </g>
    </g>
  )
}

/** Drawn again only when its place, size or flash changes: the Router's
 * status, read every second, leaves it alone. */
export const BrainArt = memo(BrainArtImpl)

interface Trace {
  d: string
  /** Where its key's node sits, near the edge. */
  node: Point
  side: -1 | 1
  startY: number
}

/** A circuit line from the screen edge at height y into the brain at angle
 * `angle`: straight, then a 45° bend, then straight into the brain's edge. */
function trace(side: -1 | 1, y: number, angle: number, bendGap: number, cx: number, cy: number, rx: number, ry: number, width: number, nodeInset: number): Trace {
  // The line ends under the brain's edge, so it is seen to go in.
  const ex = cx + side * Math.cos(angle) * rx * 0.72
  const ey = cy + Math.sin(angle) * ry * 0.62
  const bendX = cx + side * (Math.cos(angle) * rx * 0.97 + bendGap)
  const dy = Math.abs(y - ey)
  const startX = side < 0 ? 0 : width
  const nodeX = side < 0 ? nodeInset : width - nodeInset
  let elbowX = bendX + side * dy
  // Keep the bend between the brain and the key's node.
  if (side < 0) elbowX = Math.max(elbowX, nodeX + 18)
  else elbowX = Math.min(elbowX, nodeX - 18)
  const d = `M${startX.toFixed(1)},${y.toFixed(1)} H${elbowX.toFixed(1)} L${bendX.toFixed(1)},${ey.toFixed(1)} H${ex.toFixed(1)}`
  return { d, node: { x: nodeX, y }, side, startY: y }
}

const FLOWING: GeminiKeyState[] = ['active', 'ready']
/** Lines that belong to no key, for the picture: there is always a circuit. */
const DECOR = 10

export function RouterBrain({ keys, answered, selected, onSelect }: { keys: GeminiKeySnapshot[]; answered: number; selected: number | null; onSelect: (index: number | null) => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 900, height: 600 })
  useEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSize({ width, height })
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const { width, height } = size
  const phone = width < 600

  const layout = useMemo(() => {
    const cx = width / 2
    const cy = height * (phone ? 0.42 : 0.44)
    const rx = Math.min(width * (phone ? 0.3 : 0.17), height * 0.27)
    const ry = rx * 0.74
    // Keys alternate sides; on each side they spread over the height, and
    // their lines enter the brain in the same order, so they do not cross.
    const nodeInset = phone ? 14 : 64
    const sides: Array<Array<number>> = [[], []]
    keys.forEach((_, i) => sides[i % 2].push(i))
    const keyTraces: Trace[] = new Array(keys.length)
    const decor: Trace[] = []
    ;([-1, 1] as const).forEach((side, s) => {
      const list = sides[s]
      const lines = list.length + (phone ? 0 : DECOR / 2)
      const top = height * 0.1
      const bottom = height * (phone ? 0.86 : 0.9)
      // Keys take the middle slots, the picture's own lines the rest.
      const slots = Array.from({ length: lines }, (_, k) => k)
      const keySlots = new Set(list.map((_, k) => Math.round(((k + 0.5) / list.length) * lines - 0.5)))
      let keyIndex = 0
      slots.forEach((slot) => {
        const t = lines === 1 ? 0.5 : slot / (lines - 1)
        const y = top + (bottom - top) * t
        const angle = (-62 + 112 * t) * (Math.PI / 180)
        const gap = 18 + Math.abs(t - 0.5) * rx * 0.9
        const line = trace(side, y, angle, gap, cx, cy, rx, ry, width, nodeInset)
        if (keySlots.has(slot) && keyIndex < list.length) keyTraces[list[keyIndex++]] = line
        else decor.push(line)
      })
      // Any key the rounding left out gets a line of its own.
      for (; keyIndex < list.length; keyIndex++) keyTraces[list[keyIndex]] = decor.pop() ?? trace(side, height / 2, 0, 20, cx, cy, rx, ry, width, nodeInset)
    })
    return { cx, cy, rx, ry, keyTraces, decor }
  }, [width, height, phone, keys.length])

  const { cx, cy, rx, ry, keyTraces, decor } = layout
  const platformY = cy + ry * 1.45
  const nodeR = phone ? 9 : 13

  const onNodeKey = (event: ReactKeyboardEvent, i: number): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(selected === i ? null : i)
    }
  }

  return (
    <div className="grt-canvas grt-brain" ref={box}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Gemini router: ${keys.length} keys feeding the AI`}>
        <defs>
          <radialGradient id="grt-brain-sky" cx="50%" cy="44%" r="70%">
            <stop offset="0%" stopColor="#1b1f63" />
            <stop offset="45%" stopColor="#0a0d2e" />
            <stop offset="100%" stopColor="#03040d" />
          </radialGradient>
          <linearGradient id="grt-brain-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6fd3ff" stopOpacity="0" />
            <stop offset="100%" stopColor="#6fd3ff" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        <rect width={width} height={height} fill="url(#grt-brain-sky)" />
        {/* A floor of faint grid lines running away under the brain. */}
        <g className="grt-brain-floor">
          {Array.from({ length: 13 }, (_, i) => {
            const x = width * (i / 12)
            return <line key={`v${i}`} x1={cx + (x - cx) * 0.18} y1={platformY} x2={x + (x - cx) * 0.8} y2={height} />
          })}
          {Array.from({ length: 6 }, (_, i) => {
            const t = (i + 1) / 6
            const y = platformY + (height - platformY) * t * t
            return <line key={`h${i}`} x1={0} y1={y} x2={width} y2={y} />
          })}
        </g>

        {/* The picture's own circuit lines: faint, slow. */}
        {decor.map((line, i) => (
          <g key={`decor-${i}`} className="grt-trace grt-trace-decor">
            <path className="grt-trace-line" d={line.d} />
            <path className="grt-trace-flow" d={line.d} pathLength={1000} style={{ animationDuration: `${5 + (i % 4)}s`, animationDelay: `${-i * 0.9}s` }} />
            <circle className="grt-trace-pad" cx={line.side < 0 ? 6 : width - 6} cy={line.startY} r={2.5} />
          </g>
        ))}

        {/* Each key's line. */}
        {keys.map((key, i) => {
          const line = keyTraces[i]
          if (!line) return null
          const flowing = FLOWING.includes(key.state)
          return (
            <g key={`trace-${key.mask}-${i}`} className={`grt-trace grt-trace-${key.state}${selected === i ? ' is-selected' : ''}`}>
              <path className="grt-trace-line" d={line.d} />
              {flowing && <path className="grt-trace-flow" d={line.d} pathLength={1000} style={{ animationDuration: `${key.state === 'active' ? 1.8 : 3.2}s`, animationDelay: `${-i * 0.37}s` }} />}
              {key.answered > 0 && <path key={`answer-${key.answered}`} className="grt-trace-answer" d={line.d} pathLength={1000} />}
            </g>
          )
        })}

        {/* The platform and its beam. */}
        <g className="grt-brain-platform">
          <rect x={cx - rx * 0.16} y={cy + ry * 0.55} width={rx * 0.32} height={platformY - cy - ry * 0.55} fill="url(#grt-brain-beam)" />
          {[1, 0.72, 0.46].map((k, i) => (
            <ellipse key={i} className={`grt-ring grt-ring-${i}`} cx={cx} cy={platformY} rx={rx * 1.05 * k} ry={rx * 1.05 * k * 0.2} />
          ))}
          <ellipse className="grt-ring-core" cx={cx} cy={platformY} rx={rx * 0.3} ry={rx * 0.06} />
        </g>

      </svg>

      {/* The brain, still parts: an SVG (and layer) of its own, painted once. */}
      <svg className="grt-brain-still" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
        <BrainArt cx={cx} cy={cy} rx={rx} id="grt-ba" part="still" />
      </svg>

      {/* Over it: the energy in the brain, the flash, and the key nodes. */}
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden={keys.length === 0}>
        <BrainArt cx={cx} cy={cy} rx={rx} id="grt-ba-live" part="live" flash={answered} />

        {/* Key nodes at the outer ends. */}
        {keys.map((key, i) => {
          const line = keyTraces[i]
          if (!line) return null
          const isSelected = selected === i
          const tailText = key.mask.slice(key.mask.indexOf('…'))
          return (
            <g
              key={`node-${key.mask}-${i}`}
              className={`grt-bnode grt-bnode-${key.state}${isSelected ? ' is-selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`Key ${i}, ${key.mask}: ${key.state}`}
              onClick={() => onSelect(isSelected ? null : i)}
              onKeyDown={(event) => onNodeKey(event, i)}
            >
              <circle className="grt-hit" cx={line.node.x} cy={line.node.y} r={nodeR + 10} />
              <circle className="grt-bnode-disc" cx={line.node.x} cy={line.node.y} r={nodeR} />
              <text className="grt-bnode-num" style={phone ? { fontSize: 9 } : undefined} x={line.node.x} y={line.node.y} textAnchor="middle" dominantBaseline="central">{i}</text>
              {!phone && (
                <text className="grt-bnode-label" x={line.node.x} y={line.node.y - nodeR - 6} textAnchor="middle">{tailText}</text>
              )}
            </g>
          )
        })}
      </svg>
      {keys.length === 0 && <p className="grt-empty">No keys yet. Add them on the key card, then open the Router again.</p>}
    </div>
  )
}
