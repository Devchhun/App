'use strict';
// Stickman looks for AI Animation, after the Code Engine styles of the
// stickman-video-director skill (MIT, github.com/kaomei/stickman-video-director):
//   'stick'       Line art: near-white paper with a faint grid, fine black pen,
//                 slender stick figures (about 4.5 heads tall), hand-coloured
//                 props a little off their outline, big handwritten words.
//   'stickcolor'  Colour: warm paper, outlines in a darker shade of each colour,
//                 crayon-textured fills, figures in a coloured shirt.
//   'board'       Whiteboard: a white marker board in its aluminium frame, marker
//                 strokes and hatched fills, an eraser wipe between scenes.
// Every shape and stroke goes through sh()/mk(), so the whole kit takes the look,
// and pp() draws a stick figure here (the same options, plus pose and lean).
// Loaded after director.js; nothing changes for the other looks.

const STICK_LOOKS = ['stick', 'stickcolor', 'board'];
const isStickLook = () => STICK_LOOKS.includes(STYLE);
const STICK_HAND = '"Segoe Print", "Ink Free", "Noteworthy", "Chalkboard SE", "Comic Sans MS", cursive';
STYLES.stick = {ink: '#1d1d21', line: 4.6, font: STICK_HAND};
STYLES.stickcolor = {ink: '#2a2630', line: 5.4, font: STICK_HAND};
STYLES.board = {ink: '#1c2230', line: 5.6, font: '"Ink Free", "Segoe Print", "Comic Sans MS", cursive'};

PALETTES.stick = {...PALETTES.pencil,
  ol: '#1d1d21', skin: '#fdfdfc', skinDk: '#e6e3dc', white: '#ffffff',
  red: '#e0533d', orange: '#f08a3c', yellow: '#f2c230', gold: '#f2b82e', goldDk: '#c98f16', pink: '#ef8fa6',
  green: '#57a85a', greenDk: '#3c7d43', blue: '#3f86d6', navy: '#2c4373', teal: '#2f9d95', purple: '#7d62b8',
  sky: '#9fcbef', water: '#5fa8d8', waterDk: '#3a7fb1', brown: '#8a5a36', grey: '#a3a3a6', greyDk: '#6e6e72',
  stone: '#d8cdb6', stoneDk: '#aa9c80', floor: '#c9b08a', floorDk: '#9c8462', curtain: '#e0533d', curtainDk: '#b8402e', saffron: '#f2a03a'};
PALETTES.stickcolor = {...PALETTES.stick,
  ol: '#2a2630', skin: '#f6c9a2', skinDk: '#dba27a', red: '#ef5b4a', orange: '#f7943f', yellow: '#f8cf3c', gold: '#f6bd33',
  green: '#63b860', greenDk: '#438a45', blue: '#4b95e4', navy: '#34508a', teal: '#30aaa0', pink: '#f48fb1', purple: '#8c6cd0', sky: '#a6d6f5'};
PALETTES.board = {...PALETTES.stick,
  ol: '#1c2230', skin: '#ffffff', skinDk: '#e8eaee', red: '#d93a3a', orange: '#ec7a2c', yellow: '#e9b419', gold: '#e2a913',
  green: '#2f9e52', greenDk: '#22743c', blue: '#2b6fd6', navy: '#26407a', teal: '#1f8f8a', purple: '#6c4fc0', pink: '#e46a98', sky: '#7fb6ec'};

// Backdrop moods: [paper, accent]. The page stays nearly empty: a mood only
// adds a few light doodles behind the action.
const STICK_MOODS = {
  paper: ['#fdfdfc', '#9aa3ad'], day: ['#fdfdfc', '#f2c230'], sunset: ['#fdfbf7', '#f08a3c'], night: ['#fbfbfa', '#2c4373'],
  rain: ['#fcfcfb', '#5f7f9e'], city: ['#fdfdfc', '#8e96a0'], nature: ['#fdfdfc', '#57a85a'], indoor: ['#fdfcfa', '#b08a5e'],
};
const stickPaper = (mood) => STYLE === 'stickcolor' ? '#fbf5e8' : STYLE === 'board' ? '#f6f7f5' : (STICK_MOODS[mood] || STICK_MOODS.paper)[0];

// ---------- the pen ----------
function stickLine(c, q, {w = LINE, color = INK, al = 1, close = false} = {}) {
  if (!q || q.length < 2) return;
  if (STYLE === 'board') { inkLine(c, deckle(q, .5), {w: w * .78, color, al: al * .96, raw: true, close, v: .06}); return; }
  if (STYLE === 'stickcolor') { inkLine(c, deckle(q, 1.1), {w: w * .8, color, al, raw: true, close, v: .2}); return; }
  inkLine(c, deckle(q, .9), {w: w * .62, color, al, raw: true, close, v: .24});
}
// Marker fill: a pale wash with diagonal marker strokes over it.
function markerFill(c, p, q, fill) {
  const [x, y, w, h] = bbox(q);
  c.save(); c.clip(p);
  if (typeof fill === 'function') { c.globalAlpha *= .4; fill(c, p, q); c.restore(); return; }
  c.globalAlpha *= .22; c.fillStyle = fill; c.fill(p); c.globalAlpha /= .22;
  c.strokeStyle = fill; c.lineCap = 'round'; c.lineWidth = Math.max(3, Math.min(10, Math.min(w, h) * .18)); c.globalAlpha *= .72;
  const step = c.lineWidth * 1.35; c.beginPath();
  for (let d = -h; d < w + step; d += step) { const k = wobble(d / 37, 3) * 3; c.moveTo(x + d + k, y + h + 4); c.lineTo(x + d + h * .55 - k, y - 4); }
  c.stroke(); c.restore();
}
function stickSh(c, pts, fill, {w = LINE, tex = true, line = true, al = 1, color = INK} = {}) {
  if (badShape(pts)) return;
  const q = curve(pts, true), p = polyPath(q, true);
  c.save(); c.globalAlpha *= al;
  if (fill) {
    if (STYLE === 'board') markerFill(c, p, q, fill);
    else {
      // Coloured by hand: the colour sits a little off its outline.
      const off = STYLE === 'stick' ? 2.4 : 1.2;
      c.save(); c.translate(off, off * .6);
      if (typeof fill === 'function') fill(c, p, q); else { c.fillStyle = fill; c.fill(p); }
      c.restore();
      if (tex) texture(c, p, STYLE === 'stickcolor' ? .4 : .16);
    }
  }
  c.restore();
  if (line && w > 0) {
    // Colour look: a coloured shape is outlined in a darker shade of itself.
    const col = STYLE === 'stickcolor' && color === INK && typeof fill === 'string' && /^#[0-9a-f]{6}$/i.test(fill) && parseColor(fill).reduce((a, b) => a + b) > 160 ? shade(fill, .5) : color;
    stickLine(c, q, {w, color: col, al, close: true});
  }
  return p;
}
function stickMk(c, pts, {w = LINE, color = INK, al = 1, close = false, raw = false} = {}) {
  if (badShape(pts)) return;
  stickLine(c, raw ? pts : curve(pts, close), {w, color, al, close});
}

// ---------- the page ----------
function stickPen(g, pts, w, col, al = 1, sharp = false) {
  const dense = sharp ? pts.flatMap((p, i) => i ? Array.from({length: 8}, (_, k) => lerp2(pts[i - 1], p, (k + 1) / 8)) : [p]) : smoothLine(pts, 6, false), q = deckle(dense, 1.1); g.save(); g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.restore();
}
function stickCloud(g, x, y, w, col, al) { const n = 4, pts = []; for (let k = 0; k <= 24; k++) { const u = k / 24, a = Math.PI + u * Math.PI; pts.push([x + Math.cos(a) * w / 2, y + Math.sin(a) * w * .22 - Math.abs(Math.sin(u * Math.PI * n)) * w * .09]); } pts.push([x - w / 2, y]); stickPen(g, pts, 2.6, col, al); }
function stickBackdrop(mood, seed = 1) {
  return sprite('stick-' + STYLE + '-' + mood + seed, [0, 0, W, H], g => {
    const [, accent] = STICK_MOODS[mood] || STICK_MOODS.paper, paper = stickPaper(mood), r = rng(seed * 13 + 7), ink = INK, fy = STG.floorY;
    g.fillStyle = paper; g.fillRect(0, 0, W, H);
    if (STYLE === 'board') {
      // Gloss: two soft diagonal light bands; ghosts of earlier writing, wiped.
      for (const [x0, wd, a] of [[260, 420, .55], [1180, 260, .4]]) { const gr = g.createLinearGradient(x0, 0, x0 + wd, H); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + wd, 0); g.lineTo(x0 + wd - 380, H); g.lineTo(x0 - 380, H); g.closePath(); g.fill(); }
      for (let i = 0; i < 7; i++) { const x = 160 + r() * (W - 320), y = 120 + r() * 600, pts = []; for (let k = 0; k < 9; k++) pts.push([x + k * 26, y + 14 * Math.sin(k * 1.7 + i)]); stickPen(g, pts, 7, '#8a96a8', .045); }
    } else if (STYLE === 'stick') {
      // The faint square grid of the B1 page, kept off the caption band.
      g.save(); g.strokeStyle = 'rgba(76,90,105,.055)'; g.lineWidth = 1.2; g.beginPath();
      for (let x = 48; x < W; x += 96) { g.moveTo(x, 0); g.lineTo(x, H - 170); }
      for (let y = 48; y < H - 170; y += 96) { g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke(); g.restore();
    } else { g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = .22; g.fillStyle = paperPattern(g); g.fillRect(0, 0, W, H); g.restore(); }
    const al = STYLE === 'board' ? .5 : .55, soft = mix(ink, paper, .45);
    if (mood === 'day' || mood === 'nature') {
      g.save(); g.globalAlpha = .55; g.fillStyle = PALETTES[STYLE].yellow; g.beginPath(); g.arc(1660, 170, 54, 0, TAU); g.fill(); g.restore();
      stickPen(g, ell(1660, 170, 56, 56, 30).concat([[1716, 170]]), 3, ink, al);
      for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; stickPen(g, [[1660 + Math.cos(a) * 74, 170 + Math.sin(a) * 74], [1660 + Math.cos(a) * 98, 170 + Math.sin(a) * 98]], 3, ink, al); }
      stickCloud(g, 360, 190, 260, soft, al); stickCloud(g, 980, 130, 200, soft, al * .8);
    }
    if (mood === 'sunset') { g.save(); g.globalAlpha = .5; g.fillStyle = accent; g.beginPath(); g.arc(1400, fy - 10, 120, Math.PI, TAU); g.fill(); g.restore(); stickPen(g, ell(1400, fy - 10, 122, 122, 30, Math.PI, TAU), 3, ink, al); for (let k = 0; k < 4; k++) stickPen(g, [[1180 - k * 30, fy - 40 - k * 34], [1620 + k * 30, fy - 40 - k * 34]], 2.4, accent, .35); }
    if (mood === 'night') {
      g.save(); const gr = g.createLinearGradient(0, 0, 0, 520); gr.addColorStop(0, alpha(accent, STYLE === 'board' ? .1 : .16)); gr.addColorStop(1, alpha(accent, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, 520); g.restore();
      const moon = [...ell(1600, 170, 62, 62, 28, -1.9, 1.9), ...ell(1626, 160, 50, 52, 20, 1.6, -1.6).reverse()]; g.save(); g.globalAlpha = .55; g.fillStyle = PALETTES[STYLE].yellow; g.fill(polyPath(moon, true)); g.restore(); stickPen(g, [...moon, moon[0]], 3, ink, al);
      for (let i = 0; i < 18; i++) { const x = 80 + r() * (W - 160), y = 40 + r() * 380, s = 6 + r() * 8; stickPen(g, [[x - s, y], [x + s, y]], 2.4, ink, .45); stickPen(g, [[x, y - s], [x, y + s]], 2.4, ink, .45); }
    }
    if (mood === 'rain') { stickCloud(g, 420, 170, 420, soft, al); stickCloud(g, 1300, 140, 360, soft, al); for (let i = 0; i < 46; i++) { const x = 160 + r() * (W - 200), y = 240 + r() * 420; stickPen(g, [[x, y], [x - 12, y + 30]], 2.4, accent, .35); } }
    if (mood === 'city') { let x = -20; while (x < W + 40) { const w = 110 + r() * 150, h = 160 + r() * 300; stickPen(g, [[x, fy], [x, fy - h], [x + w, fy - h], [x + w, fy]], 3, soft, .5, true); for (let wy = fy - h + 30; wy < fy - 50; wy += 54) for (let wx = x + 22; wx < x + w - 30; wx += 44) stickPen(g, [[wx, wy], [wx + 20, wy], [wx + 20, wy + 26], [wx, wy + 26], [wx, wy]], 2, soft, .3, true); x += w + 20 + r() * 60; } }
    if (mood === 'nature') { stickPen(g, Array.from({length: 26}, (_, k) => [k * 80 - 40, fy - 70 - 50 * Math.sin(k / 3.2 + seed)]), 2.6, soft, .45); for (const [tx, ts] of [[230, 1], [1500, 1.2], [1760, .8]]) { stickPen(g, [[tx, fy], [tx, fy - 120 * ts]], 4, PALETTES[STYLE].brown, .7); g.save(); g.globalAlpha = .4; g.fillStyle = accent; g.beginPath(); g.arc(tx, fy - 170 * ts, 62 * ts, 0, TAU); g.fill(); g.restore(); stickPen(g, ell(tx, fy - 170 * ts, 64 * ts, 64 * ts, 26).concat([[tx + 64 * ts, fy - 170 * ts]]), 3, ink, al); } }
    if (mood === 'indoor') { stickPen(g, [[-20, fy - 330], [W + 20, fy - 330]], 2, soft, .25); stickPen(g, [[300, 200], [620, 200], [620, 470], [300, 470], [300, 200]], 3.2, soft, .55, true); stickPen(g, [[460, 200], [460, 470]], 2.4, soft, .45); stickPen(g, [[300, 335], [620, 335]], 2.4, soft, .45); stickPen(g, [[1340, 230], [1560, 230], [1560, 390], [1340, 390], [1340, 230]], 3, soft, .5, true); stickPen(g, [[1370, 360], [1420, 300], [1460, 340], [1500, 280], [1530, 360]], 2.4, accent, .5); }
  });
}
function stickGround(c, mood) {
  const fy = STG.floorY;
  const sp = sprite('stickground-' + STYLE + '-' + mood, [-400, fy - 30, W + 800, 90], g => {
    const pts = []; for (let x = -400; x <= W + 400; x += 60) pts.push([x, fy + 2 * wobble(x / 140, 6)]);
    stickPen(g, pts, STYLE === 'board' ? 4.4 : 3.2, INK, .8);
    const r = rng(17); for (let i = 0; i < 40; i++) { const x = -380 + r() * (W + 760); if (mood === 'indoor' || mood === 'city') stickPen(g, [[x, fy + 14 + r() * 16], [x + 18 + r() * 20, fy + 14 + r() * 16]], 2, INK, .25); else { stickPen(g, [[x, fy], [x - 4, fy - 12 - r() * 8]], 2, INK, .4); stickPen(g, [[x + 6, fy], [x + 9, fy - 9 - r() * 8]], 2, INK, .4); } }
  }, 1);
  blitS(c, sp);
}
function stickFront(c, open) {
  resetT(c);
  if (STYLE === 'board') {
    // The aluminium frame, and between scenes an eraser wiping the board clean.
    if (open < 1) {
      const k = 1 - clamp(open, 0, 1), x = k * (W + 260) - 130;
      c.save(); c.fillStyle = stickPaper(); c.beginPath(); c.moveTo(-10, -10);
      for (let y = -10; y <= H + 10; y += 40) c.lineTo(x - 60 + 18 * wobble(y / 60, 5), y);
      c.lineTo(-10, H + 10); c.closePath(); c.fill();
      if (k > 0 && k < 1) { c.translate(x, H * .45 + Math.sin(k * 18) * 120); c.rotate(-.2); c.fillStyle = '#ece7da'; c.fillRect(-70, -30, 140, 60); c.fillStyle = '#2c3a55'; c.fillRect(-70, -54, 140, 26); c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; c.strokeRect(-70, -54, 140, 84); }
      c.restore();
    }
    c.save(); const f = 18, gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#d9dde2'); gr.addColorStop(.5, '#b9bfc7'); gr.addColorStop(1, '#a7aeb7');
    c.fillStyle = gr; c.beginPath(); c.rect(0, 0, W, H); c.rect(f, f, W - 2 * f, H - 2 * f); c.fill('evenodd');
    c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2; c.strokeRect(2, 2, W - 4, H - 4); c.strokeStyle = 'rgba(40,46,56,.35)'; c.strokeRect(f, f, W - 2 * f, H - 2 * f); c.restore();
    return;
  }
  if (open < 1) { c.save(); c.globalAlpha = 1 - easeInOutSine(clamp(open, 0, 1)); c.fillStyle = stickPaper(); c.fillRect(0, 0, W, H); c.restore(); }
}
// Captions: quiet, readable lettering under the action, the spoken part darker.
function stickSubtitle(c, l1, l2, u, a, font1, font2) {
  resetT(c); c.save(); c.globalAlpha = a; c.textAlign = 'left';
  const plain = '"Segoe UI", "Noto Sans", "Helvetica Neue", sans-serif', f1 = /[ក-៿]/.test(l1) ? FONT.khmer : plain;
  const row = (s, font, y, size, p) => {
    c.font = font; const w = c.measureText(s).width, x = W / 2 - w / 2, halo = stickPaper();
    c.save(); c.shadowColor = halo; c.shadowBlur = 12; c.fillStyle = '#8b8d93'; c.fillText(s, x, y); c.restore();
    if (p > 0) { c.save(); c.beginPath(); c.rect(x - 2, y - size * 1.2, w * p + 2, size * 1.8); c.clip(); c.shadowColor = halo; c.shadowBlur = 8; c.fillStyle = '#232328'; c.fillText(s, x, y); c.restore(); }
  };
  const y2 = H - 54, y1 = l2 ? y2 - 50 : y2;
  row(l1, `600 38px ${f1}`, y1, 38, u);
  if (l2) row(l2, `500 30px ${plain}`, y2, 30, u);
  c.restore();
}

// ---------- the stick figure ----------
const STICK_POSES = ['stand', 'walk', 'run', 'jump', 'sit', 'kneel', 'lie', 'wave', 'think', 'shrug', 'facepalm', 'scared', 'bow', 'carry', 'fight', 'dance', 'cheer', 'point', 'cry', 'present'];
const STICK_MOOD_NAMES = ['happy', 'sad', 'shock', 'neutral', 'angry', 'scared', 'thinking', 'laugh', 'love', 'sleepy', 'star', 'smirk'];
// A two-part limb from root toward target; the joint goes to the side `prefer`
// picks ('down', 'up', 'fwd', 'back').
function stickLimb(root, target, a, b, prefer) {
  const A = twoBone(root, target, a, b, 1), B = twoBone(root, target, a, b, -1);
  const pick = prefer === 'down' ? (A.joint[1] >= B.joint[1] ? A : B) : prefer === 'up' ? (A.joint[1] <= B.joint[1] ? A : B) : prefer === 'fwd' ? (A.joint[0] >= B.joint[0] ? A : B) : (A.joint[0] <= B.joint[0] ? A : B);
  return pick;
}
function stickFace(c, r, {mood = 'happy', mouth = 0, look = 0, blink = false} = {}) {
  const lx = r * .12 + look * 3, ex = r * .34, ey = -r * .06, w = Math.max(2.6, r * .12);
  const dot = (x, y, k = 1) => { c.fillStyle = INK; c.beginPath(); c.arc(x, y, r * .085 * k, 0, TAU); c.fill(); };
  const brow = (sg, tilt, up = 0) => mk(c, [[lx + sg * ex - r * .16, ey - r * (.3 + up) + sg * tilt * r * .1], [lx + sg * ex + r * .16, ey - r * (.3 + up) - sg * tilt * r * .1]], {w: w * .8});
  const closed = blink || mood === 'laugh' || mood === 'sleepy';
  for (const sg of [-1, 1]) {
    const x = lx + sg * ex;
    if (closed) mk(c, mood === 'sleepy' ? [[x - r * .13, ey], [x + r * .13, ey]] : [[x - r * .13, ey + r * .04], [x, ey - r * .09], [x + r * .13, ey + r * .04]], {w});
    else if (mood === 'love') sh(c, xf([[0, .5, 1], [-.5, 0], [-.3, -.4], [0, -.2, 1], [.3, -.4], [.5, 0]], x, ey, r * .3), T.red, {w: w * .6, tex: false});
    else if (mood === 'star') sh(c, xf([[0, -1, 1], [.28, -.28, 1], [1, 0, 1], [.28, .28, 1], [0, 1, 1], [-.28, .28, 1], [-1, 0, 1], [-.28, -.28, 1]], x, ey, r * .17), T.yellow, {w: w * .55, tex: false});
    else dot(x, ey, mood === 'shock' || mood === 'scared' ? 1.25 : 1);
  }
  if (mood === 'angry') { brow(-1, -1.4); brow(1, -1.4); }
  else if (mood === 'sad' || mood === 'scared') { brow(-1, 1.2, .05); brow(1, 1.2, .05); }
  else if (mood === 'shock') { brow(-1, 0, .16); brow(1, 0, .16); }
  else if (mood === 'thinking' || mood === 'smirk') brow(1, 0, .12);
  const my = r * .4;
  if (mouth > .06 && mood !== 'shock') { const h = r * (.08 + .3 * clamp(mouth, 0, 1)); sh(c, ell(lx, my, r * .17, h, 16), '#4a2420', {w: w * .7, tex: false}); return; }
  if (mood === 'shock' || mood === 'sleepy') sh(c, ell(lx, my + r * .02, r * .1, r * .13, 14), mood === 'shock' ? '#4a2420' : null, {w: w * .75, tex: false});
  else if (mood === 'sad' || mood === 'angry') mk(c, [[lx - r * .2, my + r * .1], [lx, my - r * .02], [lx + r * .2, my + r * .1]], {w});
  else if (mood === 'scared') mk(c, [[lx - r * .22, my], [lx - r * .11, my - r * .06], [lx, my], [lx + r * .11, my - r * .06], [lx + r * .22, my]], {w});
  else if (mood === 'neutral' || mood === 'thinking') mk(c, [[lx - r * .14, my + (mood === 'thinking' ? r * .04 : 0)], [lx + r * .16, my]], {w});
  else if (mood === 'smirk') mk(c, [[lx - r * .12, my + r * .02], [lx + r * .1, my], [lx + r * .2, my - r * .1]], {w});
  else if (mood === 'laugh') sh(c, [[lx - r * .26, my - r * .06, 1], [lx + r * .26, my - r * .06, 1], [lx + r * .14, my + r * .2], [lx, my + r * .26], [lx - r * .14, my + r * .2]], '#4a2420', {w: w * .7, tex: false});
  else mk(c, [[lx - r * .22, my - r * .02], [lx - r * .1, my + r * .1], [lx + r * .1, my + r * .1], [lx + r * .22, my - r * .02]], {w});
}
// Pose: hip, upper-body lean, hand targets (from the shoulder, in the upper
// body's own frame), feet (from the ground point under the figure).
function stickPose(pose, arms, walk, t) {
  const p = {hip: [0, -86], lean: 0, L: [-14, 58], R: [16, 58], fl: [-12, 0], fr: [12, 0], elbow: 'down', knee: 'fwd', bob: 0, head: 0, lift: 0};
  const armTable = {down: [[-14, 58], [16, 58]], up: [[-30, -50], [30, -50]], pray: [[-1, 26], [3, 26]], point: [[-14, 58], [58, -12]], hold: [[-14, 58], [30, 26]], row: [[34, 30], [40, 34]], cheer: [[-32, -48 + Math.sin(t * 8) * 6], [32, -48 + Math.cos(t * 8) * 6]]};
  if (armTable[arms]) { p.L = armTable[arms][0]; p.R = armTable[arms][1]; if (arms === 'up' || arms === 'cheer') p.elbow = 'up'; if (arms === 'pray' || arms === 'hold' || arms === 'row') p.elbow = 'down'; }
  const swing = (ph, k) => { p.L = [-6 - ph * 18 * k, 56]; p.R = [6 + ph * 18 * k, 56]; };
  switch (pose) {
    case 'walk': { const ph = Math.sin((walk ?? t) * TAU); p.fl = [ph * 20, -Math.max(0, ph) * 10]; p.fr = [-ph * 20, -Math.max(0, -ph) * 10]; p.bob = -Math.abs(Math.sin((walk ?? t) * TAU)) * 4; if (arms === 'down') swing(ph, 1); break; }
    case 'run': { const ph = Math.sin((walk ?? t * 1.6) * TAU); p.fl = [ph * 34, -Math.max(0, ph) * 26]; p.fr = [-ph * 34, -Math.max(0, -ph) * 26]; p.bob = -Math.abs(ph) * 8; p.lean = .22; p.L = [-ph * 26, 34]; p.R = [ph * 26, 34]; p.elbow = 'back'; break; }
    case 'jump': { const up = Math.max(0, Math.sin(t * 5)); p.lift = up * 70; p.fl = [-16, -18 * up]; p.fr = [14, -22 * up]; p.L = [-32, -48]; p.R = [32, -48]; p.elbow = 'up'; break; }
    case 'sit': p.hip = [0, -54]; p.fl = [38, 0]; p.fr = [44, 0]; p.L = [28, 44]; p.R = [34, 44]; break;
    case 'kneel': p.hip = [0, -58]; p.fl = [32, 0]; p.fr = [-36, -2]; p.knee = 'fwd'; break;
    case 'lie': break;
    case 'wave': p.R = [30 + Math.sin(t * 9) * 12, -50]; p.elbow = 'down'; break;
    case 'think': p.R = [10, -12]; p.L = [16, 22]; p.elbow = 'down'; p.head = .12; break;
    case 'shrug': p.L = [-42, -4]; p.R = [42, -4]; p.elbow = 'down'; p.head = -.14; break;
    case 'facepalm': p.R = [12, -30]; p.head = .25; break;
    case 'scared': p.L = [-16, -28]; p.R = [20, -32]; p.lean = -.16; p.fl = [-20, 0]; p.fr = [18, 0]; p.hip = [0, -80]; break;
    case 'bow': p.lean = .95; break;
    case 'carry': p.L = [24, 8]; p.R = [32, 4]; break;
    case 'fight': p.L = [26, -6]; p.R = [40, 4]; p.fl = [-26, 0]; p.fr = [26, 0]; p.hip = [0, -78]; p.lean = .1; break;
    case 'dance': { const k = Math.sin(t * 6); p.L = [-30, k > 0 ? -50 : 40]; p.R = [30, k > 0 ? 40 : -50]; p.lean = k * .12; p.fl = [-18 + k * 6, 0]; p.fr = [18 + k * 6, -Math.max(0, k) * 12]; p.elbow = 'out'; break; }
    case 'cheer': p.L = [-32, -48 + Math.sin(t * 8) * 6]; p.R = [32, -48 + Math.cos(t * 8) * 6]; p.elbow = 'up'; p.lift = Math.max(0, Math.sin(t * 6)) * 14; break;
    case 'point': p.R = [58, -12]; break;
    case 'cry': p.L = [8, -32]; p.R = [14, -30]; p.head = .2; break;
    case 'present': p.R = [52, 10]; p.L = [-14, 58]; break;
  }
  return p;
}
function stickFigure(c, x, y, s, o) {
  let prop = o.prop;
  if (typeof prop === 'function') { const draw = prop; prop = {draw: (g, r) => { if (r) draw(g, r); }}; }
  else if (prop && typeof prop.draw !== 'function') prop = null;
  const {body = T.red, skin = T.skin, hat = 'hair', mood = 'happy', walk = null, t = 0, dir = 1, mouth = 0, robe = false, skirt = false, look = 0, blink = false} = o;
  let pose = STICK_POSES.includes(o.pose) ? o.pose : null, arms = o.arms || 'down';
  if (!pose && STICK_POSES.includes(arms) && !['point', 'cheer'].includes(arms)) { pose = arms; arms = 'down'; }
  if (!pose && walk !== null && walk !== undefined) pose = 'walk';
  if (!['down', 'up', 'pray', 'point', 'hold', 'row', 'cheer'].includes(arms)) arms = prop ? 'hold' : 'down';
  const P = stickPose(pose, arms, walk, t);
  P.lean += +o.lean || 0;
  c.save(); c.translate(x, y); c.scale(s * dir * PPK, s * PPK);
  if (pose === 'lie') { c.translate(0, -14); c.rotate(-Math.PI / 2); }
  if (STYLE !== 'board' && pose !== 'lie' && pose !== 'jump') { c.fillStyle = 'rgba(30,30,40,.07)'; c.beginPath(); c.ellipse(0, 2, 30, 6, 0, 0, TAU); c.fill(); }
  c.translate(0, -P.lift + (pose === 'walk' || pose === 'run' ? P.bob : Math.sin(t * 2 + x * .01) * 1.2));
  const lw = LINE * 1.25, hip = P.hip, up = (v) => add(hip, rot(v, P.lean));
  const shoulder = up([0, -56]), neck = up([0, -66]), headC = up([0, -90]);
  // Legs.
  const legs = [];
  for (const f of [P.fl, P.fr]) { const L = stickLimb(hip, f, 44, 44, P.knee); legs.push(L); }
  const arm = (target) => stickLimb(shoulder, add(shoulder, rot(target, P.lean)), 30, 30, P.elbow === 'out' ? (target[0] < 0 ? 'back' : 'fwd') : P.elbow);
  const AL = arm(P.L), AR = arm(P.R);
  if (prop && prop.behind) prop.draw(c, AR.end, AL.end);
  const foot = (L) => { if (robe) return; sh(c, xf(ell(0, 0, 9, 4.5, 14), L.end[0] + 4, L.end[1] - 3, 1), STYLE === 'board' ? null : T.white, {w: lw * .7, tex: false}); };
  if (!robe) for (const L of legs) { mk(c, [L.root, L.joint, L.end], {w: lw}); foot(L); }
  else for (const L of legs) sh(c, xf(ell(0, 0, 9, 4.5, 14), L.end[0] + 6, L.end[1] - 3, 1), null, {w: lw * .7, tex: false});
  // Back arm, body, clothes.
  mk(c, [AL.root, AL.joint, AL.end], {w: lw});
  sh(c, circ(AL.end[0], AL.end[1], 5, 12), STYLE === 'board' ? null : T.white, {w: lw * .6, tex: false});
  if (robe) sh(c, [up([-12, -58]), up([12, -58]), [hip[0] + 30, -4, 1], [hip[0] - 30, -4, 1]].map(p => [p[0], p[1], 1]), body, {w: lw * .8});
  else if (STYLE === 'stickcolor' && !skirt) sh(c, [up([-15, -60]), up([15, -60]), up([13, 2]), up([-13, 2])].map(p => [p[0], p[1], 1]), body, {w: lw * .8});
  if (skirt && !robe) sh(c, [up([-6, -40]), up([6, -40]), [hip[0] + 28, hip[1] + 24, 1], [hip[0] - 28, hip[1] + 24, 1]].map(p => [p[0], p[1], 1]), body, {w: lw * .8});
  mk(c, [hip, neck], {w: lw});
  if (STYLE !== 'stickcolor' && !robe && !skirt && o.body) sh(c, [up([-9, -64]), up([9, -64]), up([2, -42])].map(p => [p[0], p[1], 1]), body, {w: lw * .55, tex: false});
  // Head.
  c.save(); c.translate(headC[0], headC[1]); c.rotate(P.lean * .5 + P.head);
  sh(c, circ(0, 0, 22, 26), STYLE === 'stickcolor' ? skin : (STYLE === 'board' ? '#ffffff' : T.white), {w: lw * .9});
  if (hat === 'hair' && STYLE !== 'stickcolor' && o.hair !== true) { for (const [a, l] of [[-1.25, 9], [-1.5, 11], [-1.8, 10], [-2.05, 8]]) mk(c, [[Math.cos(a) * 21, Math.sin(a) * 21], [Math.cos(a) * (21 + l), Math.sin(a) * (21 + l) - 2]], {w: lw * .6}); }
  else (HATS[hat] || HATS.hair)(c, 22);
  stickFace(c, 22, {mood: STICK_MOOD_NAMES.includes(mood) ? mood : 'happy', mouth, look, blink});
  c.restore();
  // Front arm and a held prop.
  mk(c, [AR.root, AR.joint, AR.end], {w: lw});
  sh(c, circ(AR.end[0], AR.end[1], 5, 12), STYLE === 'board' ? null : T.white, {w: lw * .6, tex: false});
  if (prop && !prop.behind) prop.draw(c, AR.end, AL.end);
  c.restore();
}

// ---------- hooks: the kit's own functions take the look ----------
{
  const baseSh = sh, baseMk = mk, baseWash = washLayer, baseFloor = stageFloor, baseFront = stageFront, baseSub = subtitle, basePP = pp, baseHand = handText;
  // Handwriting in solid pen or marker ink (the kit's own is graphite).
  handText = function (c, s, x, y, size, reveal = 1, o = {}) {
    if (!isStickLook()) return baseHand(c, s, x, y, size, reveal, o);
    const {col = INK, al = 1, align = 'center', halo = true} = o || {};
    if (reveal <= 0 || al <= 0) return;
    const khmer = /[ក-៿]/.test(String(s));
    c.save(); c.globalAlpha *= al; c.font = `${size}px ${khmer ? FONT.khmer : FONT.ui}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const w = c.measureText(s).width, x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    c.beginPath(); c.rect(x0 - 10, y - size * 1.3, (w + 20) * clamp(reveal, 0, 1), size * 2); c.clip();
    if (halo) { c.shadowColor = stickPaper(); c.shadowBlur = size * .3 * S; c.fillStyle = stickPaper(); c.fillText(s, x0, y); c.shadowBlur = 0; }
    c.fillStyle = col; c.fillText(s, x0, y); c.restore();
  };
  sh = function (c, pts, fill, o = {}) { return isStickLook() ? stickSh(c, pts, fill, o || {}) : baseSh(c, pts, fill, o); };
  mk = function (c, pts, o = {}) { return isStickLook() ? stickMk(c, pts, o || {}) : baseMk(c, pts, o); };
  washLayer = function (mood, seed = 1) { return isStickLook() ? stickBackdrop(mood, seed) : baseWash(mood, seed); };
  stageFloor = function (c, mood) { return isStickLook() ? stickGround(c, mood) : baseFloor(c, mood); };
  stageFront = function (c, open = 1) { return isStickLook() ? stickFront(c, open) : baseFront(c, open); };
  subtitle = function (c, l1, l2, u, a = 1, fonts = {}) { if (!isStickLook()) return baseSub(c, l1, l2, u, a, fonts); if (a <= 0) return; return stickSubtitle(c, l1, l2, u, a); };
  pp = function (c, x, y, s, o = {}) { return isStickLook() ? stickFigure(c, x, y, s, o || {}) : basePP(c, x, y, s, o); };
}
