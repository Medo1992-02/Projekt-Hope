// Opening scene in pixel art: a night graveyard and one dead man walking slowly up the path towards
// you, one arm torn off, one eye gone. You hold a nail bat: tap (or press space) to swing. Hit him when
// he is close and his head comes off; the body stands a moment, pumping blood, then falls. The name
// of the game is written in blood, and the menu fades in.

import { play, unlockAudio } from './audio';

// ------------------------------------------------------------------ tiny pixel painter

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);
const colCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = colCache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    colCache.set(hex, c);
  }
  return c;
}

const L = (() => { const x = -0.5, y = -0.6, z = 0.65, n = Math.hypot(x, y, z); return [x / n, y / n, z / n]; })();

class Spr {
  readonly img: ImageData;
  constructor(readonly w: number, readonly h: number) { this.img = new ImageData(w, h); }
  px(x: number, y: number, hex: string, a = 255) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b] = rgb(hex);
    const i = (y * this.w + x) * 4;
    const d = this.img.data;
    if (a >= 255) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; return; }
    const k = a / 255;
    d[i] = d[i] * (1 - k) + r * k; d[i + 1] = d[i + 1] * (1 - k) + g * k; d[i + 2] = d[i + 2] * (1 - k) + b * k; d[i + 3] = Math.max(d[i + 3], a);
  }
  has(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.img.data[(y * this.w + x) * 4 + 3] > 0;
  }
  rect(x: number, y: number, w: number, h: number, hex: string) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, hex);
  }
  /** a lit, dithered ball: the main building block for organic shapes */
  blob(cx: number, cy: number, rx: number, ry: number, ramp: string[], bias = 0, keep?: (x: number, y: number) => boolean) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        const d = nx * nx + ny * ny;
        if (d > 1 || (keep && !keep(x, y))) continue;
        const nz = Math.sqrt(1 - d);
        const l = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const v = l * 0.95 + 0.05 + bias + BAYER[(y & 3) * 4 + (x & 3)] * 0.32;
        const k = Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length)));
        this.px(x, y, ramp[k]);
      }
  }
  /** a lit limb: a tube from (x0,y0) to (x1,y1) whose radius goes from r0 to r1 */
  capsule(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, ramp: string[], bias = 0) {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
    const R = Math.max(r0, r1);
    for (let y = Math.floor(Math.min(y0, y1) - R); y <= Math.ceil(Math.max(y0, y1) + R); y++)
      for (let x = Math.floor(Math.min(x0, x1) - R); x <= Math.ceil(Math.max(x0, x1) + R); x++) {
        const qx = x + 0.5 - x0, qy = y + 0.5 - y0;
        const t = Math.max(0, Math.min(1, (qx * dx + qy * dy) / len2));
        const rr = r0 + (r1 - r0) * t;
        const ax = x0 + dx * t, ay = y0 + dy * t;
        const ox = x + 0.5 - ax, oy = y + 0.5 - ay;
        const d = Math.hypot(ox, oy);
        if (d > rr) continue;
        const nx = ox / rr, ny = oy / rr, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const l = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const v = l * 0.95 + 0.05 + bias + BAYER[(y & 3) * 4 + (x & 3)] * 0.32;
        this.px(x, y, ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length)))]);
      }
  }
  /** a flat dithered ellipse (stains, shadows) */
  stain(cx: number, cy: number, rx: number, ry: number, hex: string, density = 1) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        if (density < 1 && BAYER[(y & 3) * 4 + (x & 3)] + 0.5 > density * (1.3 - d)) continue;
        if (this.has(x, y)) this.px(x, y, hex);
      }
  }
  line(x0: number, y0: number, x1: number, y1: number, hex: string, w = 1) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) this.px(x + i - (w >> 1), y + j - (w >> 1), hex);
    }
  }
  /** dark outline around everything painted so far */
  outline(hex = '#08060a') {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (!this.has(x, y) && (this.has(x + 1, y) || this.has(x - 1, y) || this.has(x, y + 1) || this.has(x, y - 1))) add.push(x, y);
    for (let k = 0; k < add.length; k += 2) this.px(add[k], add[k + 1], hex);
  }
  canvas() {
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    c.getContext('2d')!.putImageData(this.img, 0, 0);
    return c;
  }
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ------------------------------------------------------------------ the zombie, painted once

// pale, grey-yellow dead skin with a cold tint
const SKIN = ['#1e1c1c', '#3a3634', '#5c5650', '#807868', '#a49a86', '#c4b9a2'];
const SKIN_DARK = ['#161414', '#2a2524', '#433a38', '#5e5450', '#7a6e66'];
const BRUISE = '#4e3e4c';
const JACKET = ['#141210', '#24201a', '#3a3228', '#544838', '#6e5e48', '#86745a'];
const SHIRT = ['#141412', '#26241f', '#3c3830', '#545044', '#6c6656'];
const JEANS = ['#0e1218', '#1a2028', '#28303c', '#38424f', '#4a5564'];
const BLOOD = ['#2a0303', '#4a0606', '#6e0b0b', '#961414', '#c02020'];

function paintHead() {
  const s = new Spr(60, 66);
  const r = rng(77);
  // ears, then skull and sunken cheeks
  s.blob(9, 30, 4, 6, SKIN, -0.15);
  s.blob(51, 30, 4, 6, SKIN, -0.1);
  s.blob(30, 24, 20, 20, SKIN, 0.05);
  s.blob(30, 38, 15, 15, SKIN, 0);
  s.stain(14, 35, 4, 7, SKIN[1], 0.7);
  s.stain(46, 35, 4, 7, SKIN[1], 0.7);
  s.stain(13, 20, 3, 6, SKIN[2], 0.5);
  // bruises and dark veins under the skin
  s.stain(17, 15, 5, 4, BRUISE, 0.45);
  s.stain(44, 40, 4, 5, BRUISE, 0.5);
  s.line(15, 12, 19, 19, '#3e3a44'); s.line(19, 19, 17, 24, '#3e3a44');
  s.line(45, 20, 48, 26, '#3e3a44'); s.line(41, 44, 44, 49, '#3e3a44');
  // a heavy brow over deep sockets
  s.blob(30, 24, 18, 4, SKIN, 0.25);
  s.stain(21, 29, 6, 4.5, '#141010');
  s.stain(39, 29, 6, 4.5, '#141010');
  // the eye on the left of the screen: milky and dead
  s.rect(18, 28, 5, 3, '#cfcabb');
  s.rect(19, 28, 3, 2, '#e4e0d4');
  s.px(20, 29, '#8a8a80');
  s.px(18, 30, '#a04040'); s.px(22, 30, '#a04040');
  // the other eye is gone: a raw hole with blood running down the cheek
  s.stain(39, 29, 5, 4, '#3a0404');
  s.stain(39, 30, 3, 2.5, '#120202');
  s.px(37, 28, BLOOD[3]); s.px(41, 31, BLOOD[2]); s.px(40, 27, '#d8ccb0');
  for (const [x, l] of [[38, 16], [40, 11], [42, 7]] as const) { s.line(x, 33, x + (x - 40) * 0.2, 33 + l, BLOOD[2]); s.px(x + (x - 40) * 0.2, 33 + l, BLOOD[3]); }
  // nose: a ridge and two holes
  s.line(30, 26, 29, 34, SKIN[4]);
  s.px(28, 35, '#140e0e'); s.px(31, 35, '#140e0e');
  // the gaping mouth with broken teeth
  s.stain(30, 45, 10, 7, '#1a0303');
  s.stain(30, 47, 8, 4, '#4a0808');
  s.stain(30, 49, 6, 2, '#7a1414', 0.8);
  for (let x = 21; x <= 38; x += 2) {
    if (r() < 0.25) continue;
    const l = 2 + Math.floor(r() * 3);
    s.rect(x, 39, 2, l, '#d8cfa0'); s.px(x + 1, 39 + l - 1, '#9a8a5a');
  }
  for (let x = 23; x <= 36; x += 2) {
    if (r() < 0.35) continue;
    const l = 2 + Math.floor(r() * 2);
    s.rect(x, 52 - l, 2, l, '#ccc296'); s.px(x, 52 - l, '#ece4c4');
  }
  s.line(20, 38, 40, 38, SKIN[1]);
  s.line(22, 52, 38, 52, SKIN[1]);
  // a split in the scalp
  for (let k = 0; k < 8; k++) {
    const x = 20 + k, y = 8 + k * 0.6;
    s.rect(x, y - 1, 2, 3, '#4a0606');
    if (k > 1 && k < 6) s.px(x, y, '#d8ccb0');
  }
  // thin, matted hair
  for (let k = 0; k < 12; k++) {
    const x0 = 12 + r() * 36;
    s.line(x0, 4 + r() * 4, x0 + (r() - 0.5) * 12, 10 + r() * 16, r() < 0.5 ? '#141210' : '#262019');
  }
  // blood from the mouth down the chin
  for (const [x, l] of [[23, 10], [27, 7], [33, 12], [30, 5]] as const) { s.line(x, 50, x, 50 + l, BLOOD[2]); s.px(x, 50 + l, BLOOD[3]); }
  s.outline();
  return s.canvas();
}

function paintBody() {
  const s = new Spr(130, 120);
  const r = rng(5);
  // the torso: a slumped trapezoid lit like a cylinder
  for (let y = 14; y < 116; y++) {
    const ty = (y - 14) / 102;
    let half = 38 - ty * 7;
    if (y < 30) half -= Math.pow((30 - y) / 16, 2) * 16;
    for (let x = Math.floor(65 - half); x <= Math.ceil(65 + half); x++) {
      const nx = (x + 0.5 - 65) / half;
      if (Math.abs(nx) > 1) continue;
      const nz = Math.sqrt(1 - nx * nx);
      const l = Math.max(0, nx * L[0] - 0.15 * L[1] + nz * L[2]) - ty * 0.25;
      const v = l * 0.95 + 0.12 + BAYER[(y & 3) * 4 + (x & 3)] * 0.32;
      s.px(x, y, JACKET[Math.max(0, Math.min(JACKET.length - 1, Math.floor(v * JACKET.length)))]);
    }
  }
  // the neck
  s.capsule(65, 0, 65, 16, 7, 8, SKIN, -0.1);
  s.line(61, 4, 62, 14, SKIN[1]); s.line(69, 4, 68, 14, SKIN[1]);
  // the open collar: a filthy shirt
  for (let y = 16; y < 76; y++) {
    const half = Math.max(0, 12 - (y - 16) * 0.2);
    for (let x = Math.floor(65 - half); x <= 65 + half; x++) {
      const v = 0.55 - ((x - 65) / 14) * 0.35 + BAYER[(y & 3) * 4 + (x & 3)] * 0.4 - (y - 16) / 140;
      s.px(x, y, SHIRT[Math.max(0, Math.min(4, Math.floor(v * 5)))]);
    }
  }
  for (const side of [-1, 1]) {
    for (let y = 16; y < 60; y++) {
      const x = 65 + side * (12 - (y - 16) * 0.2);
      s.px(x, y, JACKET[4]); s.px(x + side, y, JACKET[3]); s.px(x + side * 2, y, JACKET[2]);
    }
  }
  // the arm on the left of the screen is torn off: a ragged sleeve, meat and bone
  s.stain(29, 30, 10, 9, '#0c0806');
  s.blob(29, 31, 8, 7, ['#3a0404', '#5a0808', '#7a1010', '#962020', '#b03030'], 0.1);
  s.blob(28, 30, 3, 3, ['#a89c84', '#c8bca2', '#e4dac4'], 0.2);
  for (let k = 0; k < 7; k++) s.line(21 + k * 2.4, 24 + (k % 2) * 2, 20 + k * 2.4, 38 + (k % 3) * 2, k % 2 ? JACKET[1] : '#0c0806');
  for (const [x, l] of [[24, 34], [27, 50], [31, 26], [34, 42]] as const) { s.line(x, 36, x - 1, 36 + l, BLOOD[2], 2); s.px(x - 1, 36 + l, BLOOD[3]); }
  // the chest through the torn shirt: ribs
  s.blob(65, 30, 6, 6, SKIN_DARK, 0.1);
  for (let k = 0; k < 3; k++) s.line(61, 28 + k * 3, 69, 29 + k * 3, SKIN_DARK[0]);
  // tears showing the skin, a bite wound
  for (const [cx, cy, rx, ry] of [[86, 80, 7, 5], [56, 98, 5, 4]] as const) {
    s.stain(cx, cy, rx + 1, ry + 1, '#0c0806');
    s.blob(cx, cy, rx, ry, SKIN_DARK, 0, (x, y) => s.has(x, y));
  }
  s.stain(86, 80, 4, 3, BLOOD[1]);
  // seams, pockets, a ragged hem
  for (let x = 32; x < 98; x += 3) if (r() < 0.6) s.rect(x, 110 + Math.floor(r() * 4), 2, 4, '#0c0806');
  s.line(44, 22, 40, 112, JACKET[1]);
  s.line(86, 22, 90, 112, JACKET[1]);
  s.rect(76, 86, 16, 2, JACKET[1]);
  // old and fresh blood all down the front
  for (let k = 0; k < 10; k++) s.stain(40 + r() * 50, 28 + r() * 76, 3 + r() * 7, 4 + r() * 10, r() < 0.5 ? BLOOD[0] : BLOOD[1], 0.75);
  for (let k = 0; k < 7; k++) { const x = 50 + r() * 30, y = 20 + r() * 30; s.line(x, y, x, y + 8 + r() * 18, BLOOD[2]); }
  s.outline();
  return s.canvas();
}

/** the right arm reaching out at you, pivot at its shoulder (bottom left of the sprite) */
function paintArm() {
  const s = new Spr(80, 90);
  s.capsule(12, 80, 34, 52, 10, 8, JACKET, 0.05);
  for (let k = 0; k < 6; k++) s.rect(28 + k * 3, 46 + (k % 2) * 2, 2, 3, JACKET[1]);
  s.capsule(37, 49, 50, 30, 6, 5, SKIN, 0);
  s.line(40, 44, 48, 33, SKIN[2]);
  s.stain(43, 41, 3, 5, BRUISE, 0.6);
  s.blob(53, 25, 9, 8, SKIN, 0.05);
  const fingers: [number, number, number, number][] = [[46, 20, 38, 5], [51, 17, 49, 1], [56, 17, 60, 2], [60, 20, 69, 8], [61, 27, 72, 23]];
  for (const [x0, y0, x1, y1] of fingers) {
    const mx = (x0 + x1) / 2 + 1, my = (y0 + y1) / 2 + 1;
    s.capsule(x0, y0, mx, my, 2, 1.6, SKIN);
    s.capsule(mx, my, x1, y1, 1.6, 1.1, SKIN, -0.1);
    s.px(x1, y1 - 1, '#5a5040'); s.px(x1, y1, '#3a3028');
  }
  s.stain(53, 28, 5, 3, BLOOD[1], 0.7);
  s.outline();
  return s.canvas();
}

/** a dirty, blood-spattered Santa hat */
function paintHat() {
  const s = new Spr(54, 36);
  const red = ['#3a0606', '#5a0a0a', '#8a1212', '#b01a1a', '#d02828'];
  // the cone, flopping over to one side
  for (let y = 2; y < 28; y++) {
    const k = (y - 2) / 26;
    const cx = 34 - Math.pow(1 - k, 2) * -10 - k * 8, half = 3 + k * 18;
    for (let x = Math.floor(cx - half); x <= cx + half; x++) {
      const v = 0.55 - ((x - cx) / half) * 0.35 + BAYER[(y & 3) * 4 + (x & 3)] * 0.35;
      s.px(x, y, red[Math.max(0, Math.min(4, Math.floor(v * 5)))]);
    }
  }
  // fluffy white trim and pom-pom, grey with dirt
  const fur = ['#7a7670', '#a8a49c', '#cfcbc2', '#ebe8e0'];
  for (let x = 6; x < 50; x += 3) s.blob(x, 30, 3.4, 3.2, fur, 0.1);
  s.blob(44, 4, 5, 5, fur, 0.15);
  s.stain(20, 30, 5, 3, '#6a0a0a', 0.7);
  s.stain(36, 14, 4, 3, '#4a0606', 0.6);
  s.outline();
  return s.canvas();
}

/** one leg in torn jeans and a worn shoe; pivot at the hip (top middle) */
function paintLeg(seed: number) {
  const s = new Spr(30, 92);
  const r = rng(seed);
  s.capsule(15, 6, 15, 46, 10, 8, JEANS, 0.05);
  s.capsule(15, 46, 14, 80, 8, 6, JEANS, 0);
  // a rip at the knee and blood soaked into the denim
  s.stain(15, 46, 5, 3, '#0a0c10');
  s.blob(15, 46, 4, 2, SKIN_DARK, 0, (x, y) => s.has(x, y));
  for (let k = 0; k < 3; k++) s.stain(10 + r() * 10, 12 + r() * 50, 2 + r() * 4, 3 + r() * 6, BLOOD[0], 0.7);
  // a shoe
  s.blob(15, 85, 8, 5, ['#0c0a08', '#1c1814', '#2e2820', '#40382c']);
  s.outline();
  return s.canvas();
}

function paintBat() {
  // the bat points along +x; the handle starts at x=0
  const s = new Spr(118, 20);
  const r = rng(3);
  for (let x = 0; x < 106; x++) {
    const t = x / 106;
    const half = 2.2 + Math.pow(t, 1.6) * 4.6;
    for (let y = Math.floor(10 - half); y <= Math.ceil(10 + half); y++) {
      const ny = (y + 0.5 - 10) / half;
      if (Math.abs(ny) > 1) continue;
      const v = 0.75 - ny * 0.55 + BAYER[(y & 3) * 4 + (x & 3)] * 0.3;
      const ramp = x < 30 ? ['#121212', '#202020', '#343434', '#4a4a4a'] : ['#3a200c', '#5e3616', '#8a5426', '#b47a3c', '#d8a060'];
      s.px(x, y, ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length)))]);
    }
  }
  // the knob and tape
  s.blob(2, 10, 3, 4, ['#121212', '#2a2a2a', '#444444']);
  for (let x = 4; x < 30; x += 5) s.line(x, 7, x + 2, 13, '#d8d8d0');
  // nails through the barrel, sticking out both sides
  for (let k = 0; k < 7; k++) {
    const x = 70 + k * 5 + Math.floor(r() * 2);
    const up = k % 2 === 0;
    const half = 2.2 + Math.pow(x / 106, 1.6) * 4.6;
    const y0 = up ? 10 - half : 10 + half;
    const y1 = up ? y0 - 4 - r() * 2 : y0 + 4 + r() * 2;
    s.line(x, y0, x + (r() - 0.5) * 2, y1, '#9aa0a4');
    s.px(x, y0, '#5a5e62');
    s.px(x, Math.round(y1), '#e0e4e8');
  }
  // old blood on the end
  for (let k = 0; k < 6; k++) s.stain(80 + r() * 25, 6 + r() * 8, 2 + r() * 3, 2 + r() * 2, k % 2 ? BLOOD[1] : BLOOD[2], 0.9);
  s.outline();
  return s.canvas();
}

function paintHands() {
  // two fists around the grip in olive sleeves, seen from behind
  const s = new Spr(44, 40);
  const sleeve = ['#1c2010', '#2c3418', '#424d24', '#5c6a32', '#76853f'];
  const skin = ['#5a3420', '#8a5434', '#b47450', '#d89870', '#ecb896'];
  s.blob(30, 30, 14, 11, sleeve, 0);
  s.blob(15, 30, 13, 10, sleeve, -0.05);
  s.blob(28, 16, 9, 8, skin, 0.05);
  s.blob(14, 18, 8, 7, skin, 0);
  for (let k = 0; k < 4; k++) { s.line(22 + k * 3, 11, 22 + k * 3, 14, skin[1]); }
  s.outline();
  return s.canvas();
}

// ------------------------------------------------------------------ the scene

interface P { x: number; y: number; vx: number; vy: number; c: string; s: number; life: number; tooth?: boolean; mist?: boolean }
interface Splat { x: number; y: number; r: number; drip: number; speed: number; c: string; seed: number }

export function playIntro(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'intro';
    const cv = document.createElement('canvas');
    const gate = document.createElement('div');
    gate.className = 'intro-gate';
    gate.innerHTML = '<b>Projekt Hope</b><em>Frohe Weihnachten …</em><span>Tippen zum Starten</span><small>Mit Ton spielen</small>';
    const prompt = document.createElement('div');
    prompt.className = 'intro-prompt';
    prompt.innerHTML = '<b>Schlag zu!</b><small>Tippen · Leertaste</small>';
    const early = document.createElement('div');
    early.className = 'intro-early';
    const skip = document.createElement('div');
    skip.className = 'intro-skip';
    skip.textContent = 'Überspringen ›';
    root.append(cv, gate, prompt, early, skip);
    document.body.append(root);
    const out = cv.getContext('2d')!;
    document.fonts?.load('80px "Bebas Neue"').catch(() => {});

    const HEAD = paintHead(), BODY = paintBody(), ARM = paintArm(), BAT = paintBat(), HANDS = paintHands(), HAT = paintHat();
    const LEG_A = paintLeg(11), LEG_B = paintLeg(12);
    const buf = document.createElement('canvas');
    const ctx = buf.getContext('2d')!;
    const bg = document.createElement('canvas');

    // the low resolution the scene is painted at; the screen shows it with big square pixels
    let BW = 320, BH = 180, U = 1, W = 0, H = 0;
    let logo: { px: Int16Array; n: number; delay: Float32Array; edge: Uint8Array; drips: { x: number; y: number; len: number; sp: number; st: number }[] } | null = null;
    const size = () => {
      W = window.innerWidth; H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      if (W / H >= 1.2) { BH = 180; BW = Math.round((180 * W) / H); }
      else { BW = 220; BH = Math.round((220 * H) / W); }
      U = Math.min(BW / 1.5, BH) / 180;
      buf.width = BW; buf.height = BH;
      paintBackground();
      logo = null;
    };

    const groundY = () => Math.round(BH * 0.64);

    const paintBackground = () => {
      bg.width = BW; bg.height = BH;
      lights.length = 0;
      const s = new Spr(BW, BH);
      const r = rng(9);
      const gy = groundY();
      const sky = ['#06050c', '#0b0a16', '#121022', '#1b162e', '#251d3a', '#2f2442', '#3a2c44'];
      for (let y = 0; y < gy; y++)
        for (let x = 0; x < BW; x++) {
          const v = (y / gy) * (sky.length - 1) + BAYER[(y & 3) * 4 + (x & 3)] * 0.9;
          s.px(x, y, sky[Math.max(0, Math.min(sky.length - 1, Math.round(v)))]);
        }
      for (let k = 0; k < BW * BH * 0.002; k++) s.px(r() * BW, r() * gy * 0.7, r() < 0.3 ? '#d8d4c0' : '#6a6478');
      const mx = Math.round(BW * 0.28), my = Math.round(BH * 0.22), mr = Math.round(20 * U + 6);
      s.stain(mx, my, mr * 2, mr * 2, '#2c2440', 0.5);
      s.stain(mx, my, mr * 1.45, mr * 1.45, '#3a3050', 0.6);
      s.blob(mx, my, mr, mr, ['#8a8878', '#aeac94', '#cfccb0', '#e8e4c6', '#f6f2d8'], 0.25);
      for (let k = 0; k < 7; k++) s.stain(mx + (r() - 0.5) * mr * 1.3, my + (r() - 0.5) * mr * 1.3, 1 + r() * mr * 0.22, 1 + r() * mr * 0.18, '#a8a690', 0.9);
      const hill = (x: number) => gy - 14 * U - Math.sin(x * 0.03) * 5 * U - Math.sin(x * 0.011 + 1) * 8 * U;
      for (let x = 0; x < BW; x++) for (let y = Math.floor(hill(x)); y < gy; y++) s.px(x, y, y < hill(x) + 2 ? '#1a1626' : '#110f1a');
      const cx = Math.round(BW * 0.7), cb = Math.round(hill(BW * 0.7));
      const chH = Math.round(24 * U), chW = Math.round(10 * U);
      s.rect(cx - chW, cb - chH * 0.45, chW * 2.4, chH * 0.45, '#0c0a12');
      s.rect(cx - 3 * U, cb - chH, 6 * U, chH, '#0c0a12');
      s.blob(cx, cb - chH - 3 * U, 5 * U, 6 * U, ['#0c0a12']);
      s.line(cx, cb - chH - 9 * U, cx, cb - chH - 15 * U, '#0c0a12');
      s.line(cx - 2 * U, cb - chH - 13 * U, cx + 2 * U, cb - chH - 13 * U, '#0c0a12');
      s.rect(cx + chW * 0.4, cb - chH * 0.3, 2, 2, '#c08a3a');
      const tree = (x: number, base: number, h: number) => {
        s.line(x, base, x, base - h, '#0a0810', Math.max(1, Math.round(U * 1.6)));
        for (let k = 0; k < 6; k++) {
          const y = base - h * (0.4 + k * 0.1), d = (k % 2 ? 1 : -1) * h * (0.25 + r() * 0.2);
          s.line(x, y, x + d, y - h * 0.18, '#0a0810');
          s.line(x + d * 0.6, y - h * 0.1, x + d * 0.8, y - h * 0.25, '#0a0810');
        }
      };
      tree(Math.round(BW * 0.08), gy + 2, 52 * U);
      tree(Math.round(BW * 0.93), gy + 4, 60 * U);
      tree(Math.round(BW * 0.45), Math.round(hill(BW * 0.45)) + 2, 20 * U);
      const ground = ['#0b0d0a', '#12160f', '#1a2015', '#222a1b'];
      for (let y = gy; y < BH; y++)
        for (let x = 0; x < BW; x++) {
          const v = 0.35 + ((y - gy) / (BH - gy)) * 0.5 + BAYER[(y & 3) * 4 + (x & 3)] * 0.5 + Math.sin(x * 0.4 + y) * 0.06;
          s.px(x, y, ground[Math.max(0, Math.min(3, Math.floor(v * 3)))]);
        }
      // a thin layer of snow
      for (let y = gy; y < BH; y++)
        for (let x = 0; x < BW; x++) {
          const n = Math.sin(x * 0.13 + y * 0.31) + Math.sin(x * 0.047 - y * 0.11) * 1.3 + BAYER[(y & 3) * 4 + (x & 3)] * 1.2;
          if (n > 0.9) s.px(x, y, n > 1.7 ? '#c8ccd8' : '#8e93a4');
        }
      // a path of trodden earth leading to you
      for (let y = gy; y < BH; y++) {
        const k = (y - gy) / (BH - gy);
        const half = (4 + k * 50) * U, c = BW * 0.5 + 30 * U * (1 - k);
        for (let x = Math.floor(c - half); x <= c + half; x++)
          if (BAYER[(y & 3) * 4 + (x & 3)] + 0.5 < 0.75 - Math.abs(x - c) / half * 0.5) s.px(x, y, k < 0.5 ? '#1e1a14' : '#2a2418');
      }
      const stone = ['#1e1e26', '#2c2c36', '#3e3e4a', '#54545e', '#6a6a72'];
      const grave = (x: number, y: number, h: number, kind: number) => {
        const w = Math.round(h * 0.6);
        if (kind === 0) { s.rect(x - w / 2, y - h * 0.7, w, h * 0.7, stone[2]); s.blob(x, y - h * 0.7, w / 2, h * 0.3, stone, 0.1); s.rect(x - w / 2, y - h * 0.7, 1, h * 0.7, stone[4]); }
        else if (kind === 1) { s.rect(x - 1, y - h, 3, h, stone[1]); s.rect(x - w / 2, y - h * 0.72, w, 2, stone[1]); s.line(x - w / 3, y - h * 0.5, x + w / 3, y - h * 0.58, stone[1]); }
        else { s.rect(x - w / 2, y - h * 0.8, w, h * 0.8, stone[1]); s.rect(x - w / 2, y - h * 0.8, w, 1, stone[3]); }
        s.rect(x - w / 2 - 1, y, w + 2, 1, '#07080a');
        // snow on top
        const top = kind === 1 ? y - h : y - h * (kind === 0 ? 1 : 0.8);
        s.rect(x - (kind === 1 ? 1 : w / 2), top - 1, kind === 1 ? 3 : w, 2, '#d8dce6');
      };
      for (let k = 0; k < 10; k++) {
        const side = k % 2 ? 1 : -1;
        const x = BW / 2 + side * (BW * 0.24 + r() * BW * 0.25);
        const y = gy + 3 + r() * (BH - gy) * 0.35;
        grave(x, y, (8 + r() * 6) * U * (1 + (y - gy) / (BH - gy)), Math.floor(r() * 3));
      }
      // a little fir tree someone decorated, long ago
      const fx = Math.round(BW * 0.2), fy = gy + Math.round(10 * U), fh = Math.round(34 * U);
      const fir = ['#0a140c', '#10200f', '#183018', '#204020'];
      for (let k = 0; k < 4; k++) {
        const top = fy - fh + k * fh * 0.2, bot = top + fh * 0.38, half = (6 + k * 4) * U;
        for (let y = Math.round(top); y < bot; y++) {
          const hw = ((y - top) / (bot - top)) * half;
          for (let x = Math.round(fx - hw); x <= fx + hw; x++) s.px(x, y, fir[Math.min(3, Math.floor((BAYER[(y & 3) * 4 + (x & 3)] + 0.5) * 2 + (x < fx ? 1 : 0)))]);
          if (y === Math.round(bot) - 1) for (let x = Math.round(fx - hw); x <= fx + hw; x += 2) s.px(x, y - 1, '#c8ccd8');
        }
        for (let n = 0; n < 4 + k * 2; n++) lights.push({ x: Math.round(fx + (n / (3 + k * 2) - 0.5) * half * 1.6), y: Math.round(top + fh * 0.3), c: n });
      }
      s.rect(fx - 1, fy, 3, 3 * U, '#2a1a0a');
      star = { x: fx, y: Math.round(fy - fh - 2) };
      // fairy lights along the church roof
      for (let n = 0; n < 9; n++) lights.push({ x: Math.round(cx - chW + (n / 8) * chW * 2.4), y: Math.round(cb - chH * 0.45) - 1, c: n + 3 });
      // the big R.I.P. stone
      const gx = Math.round(BW * 0.5 + 44 * U), gyy = gy + Math.round(4 * U);
      s.blob(gx, gyy - 22 * U, 13 * U, 9 * U, stone, 0.15);
      s.rect(gx - 13 * U, gyy - 22 * U, 26 * U, 22 * U, stone[2]);
      for (let y = Math.round(gyy - 22 * U); y < gyy; y++) { s.px(gx - 13 * U, y, stone[4]); s.px(gx + 13 * U - 1, y, stone[0]); }
      const lx = gx - 8 * U, ly = gyy - 20 * U, p = Math.max(1, Math.round(U * 1.4));
      const glyph = (rows: string[], ox: number) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') s.rect(ox + i * p, ly + j * p, p, p, '#121218'); }));
      glyph(['##.', '#.#', '##.', '#.#', '#.#'], lx);
      glyph(['#', '#', '#', '#', '#'], lx + 5 * p);
      glyph(['##.', '#.#', '##.', '#..', '#..'], lx + 8 * p);
      // snow on the stone
      s.rect(gx - 12 * U, gyy - 30 * U, 24 * U, 2, '#d8dce6');
      s.outline('#050407');
      bg.getContext('2d')!.putImageData(s.img, 0, 0);
    };
    /** twinkling lights and falling snow, drawn every frame */
    const lights: { x: number; y: number; c: number }[] = [];
    let star = { x: 0, y: 0 };
    const fr = rng(4242);
    const flakes = Array.from({ length: 260 }, (_, k) => ({ x: fr(), y: fr(), s: fr() < 0.15 ? 2 : 1, sp: 0.04 + fr() * 0.08, ph: k * 1.7 }));
    const drawWinter = (time: number, dt: number) => {
      const cols = ['#ff3030', '#30d040', '#ffd030', '#3080ff', '#ff80e0'];
      for (const l of lights) {
        const on = Math.sin(time * 3 + l.c * 1.7) > -0.2;
        ctx.fillStyle = on ? cols[l.c % cols.length] : '#202020';
        ctx.fillRect(l.x, l.y, 1, 1);
        if (on) { ctx.fillStyle = 'rgba(255,240,200,0.18)'; ctx.fillRect(l.x - 1, l.y - 1, 3, 3); }
      }
      const tw = 0.7 + Math.sin(time * 4) * 0.3;
      ctx.fillStyle = `rgba(255, 220, 90, ${tw})`;
      ctx.fillRect(star.x - 1, star.y, 3, 1); ctx.fillRect(star.x, star.y - 1, 1, 3);
      ctx.fillStyle = `rgba(255, 230, 140, ${tw * 0.25})`;
      ctx.fillRect(star.x - 2, star.y - 2, 5, 5);
      for (const f of flakes) {
        f.y += f.sp * dt; f.x += Math.sin(time * 0.8 + f.ph) * 0.004 * dt;
        if (f.y > 1) { f.y -= 1; f.x = (f.x + 0.37) % 1; }
        ctx.fillStyle = f.s > 1 ? 'rgba(240,244,255,0.95)' : 'rgba(220,226,240,0.7)';
        ctx.fillRect(Math.round(((f.x % 1) + 1) % 1 * BW), Math.round(f.y * BH), f.s, f.s);
      }
    };

    /** the PROJEKT HOPE letters as a pixel mask, revealed as if splattered in blood */
    const buildLogo = () => {
      const m = document.createElement('canvas');
      m.width = BW; m.height = BH;
      const g = m.getContext('2d')!;
      const big = Math.round(Math.min(BW * 0.24, BH * 0.36));
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = `${big}px "Bebas Neue", Impact, sans-serif`;
      const cy = BH * 0.5;
      g.fillText('HOPE', BW / 2, cy + big * 0.38);
      g.font = `${Math.round(big * 0.36)}px "Bebas Neue", Impact, sans-serif`;
      g.fillText('PROJEKT', BW / 2, cy - big * 0.5);
      const d = g.getImageData(0, 0, BW, BH).data;
      const pts: number[] = [];
      for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (d[(y * BW + x) * 4 + 3] > 110) pts.push(x, y);
      const n = pts.length / 2;
      const px = new Int16Array(pts);
      // splats that hit first and spread
      const r = rng(31);
      const seeds = Array.from({ length: 14 }, () => ({ x: BW * (0.28 + r() * 0.44), y: cy - big * 0.6 + r() * big, t: r() * 0.7 }));
      const delay = new Float32Array(n);
      const has = (x: number, y: number) => x >= 0 && y >= 0 && x < BW && y < BH && d[(y * BW + x) * 4 + 3] > 110;
      const edge = new Uint8Array(n);
      for (let k = 0; k < n; k++) {
        const x = px[k * 2], y = px[k * 2 + 1];
        let best = 9;
        for (const sd of seeds) best = Math.min(best, sd.t + Math.hypot(x - sd.x, y - sd.y) / (BW * 0.35));
        delay[k] = best + BAYER[(y & 3) * 4 + (x & 3)] * 0.08;
        edge[k] = !has(x, y - 1) ? 1 : !has(x, y + 1) ? 2 : 0;
      }
      // drips hang from the bottom edges
      const drips: { x: number; y: number; len: number; sp: number; st: number }[] = [];
      for (let k = 0; k < n; k++) if (edge[k] === 2 && r() < 0.06) drips.push({ x: px[k * 2], y: px[k * 2 + 1], len: (4 + r() * 22) * U, sp: (6 + r() * 14) * U, st: delay[k] + 0.2 + r() * 0.6 });
      logo = { px, n, delay, edge, drips };
    };

    const drawLogo = (k: number) => {
      if (!logo) buildLogo();
      const L2 = logo!;
      const ramp = ['#3a0404', '#5a0707', '#7c0c0c', '#a01414', '#c42222'];
      // splatter flecks around the letters
      const rr = rng(57);
      for (let n = 0; n < 90; n++) {
        const x = BW * (0.2 + rr() * 0.6), y = BH * (0.22 + rr() * 0.56), t = rr() * 1.1, sz = 1 + Math.floor(rr() * 3 * U);
        if (k > t) { ctx.fillStyle = ramp[1 + Math.floor(rr() * 3)]; ctx.fillRect(Math.round(x), Math.round(y), sz, sz); } else rr();
      }
      for (let i = 0; i < L2.n; i++) {
        const age = k - L2.delay[i];
        if (age <= 0) continue;
        const x = L2.px[i * 2], y = L2.px[i * 2 + 1];
        // fresh blood is bright, then darkens as it settles
        let v = 2.6 - Math.min(1, age * 1.5) * 0.9 + BAYER[(y & 3) * 4 + (x & 3)] * 0.9;
        if (L2.edge[i] === 1) v += 1.4;
        else if (L2.edge[i] === 2) v -= 1.2;
        ctx.fillStyle = ramp[Math.max(0, Math.min(4, Math.round(v)))];
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.fillStyle = ramp[1];
      for (const d of L2.drips) {
        const run = Math.min(d.len, Math.max(0, k - d.st) * d.sp);
        if (run <= 0) continue;
        ctx.fillRect(d.x, d.y, 1, Math.round(run));
        ctx.fillStyle = ramp[3]; ctx.fillRect(d.x, d.y + Math.round(run), 1, 1); ctx.fillStyle = ramp[1];
      }
    };

    size();
    window.addEventListener('resize', size);

    // ------------------------------------------------------------------ state

    let started = false;
    let last = performance.now();
    let t = 0;                // scene time (stops for a moment on the hit)
    let swingAt = -1;         // when the swing started
    let hitAt = -1;           // when the bat connected
    const whiffs: number[] = [];
    let stopUntil = 0;
    let done = false, fading = false;
    let groanAt = 1.2, boomed = false, landed = false, fadeAt = -1;
    const parts: P[] = [];
    const splats: Splat[] = [];
    let head = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, bounced: false };
    let shake = 0, flash = 0, spurtSnd = 0;
    const r = rng(1312);

    const WALK = 7.5;
    const progress = (tt: number) => Math.max(0, Math.min(1, tt / WALK));
    const inRange = () => progress(t) > 0.55;

    const finish = (slow = false) => {
      if (done) return;
      done = true;
      root.style.transition = `opacity ${slow ? 2.6 : 0.6}s ease`;
      root.classList.add('out');
      setTimeout(() => { root.remove(); window.removeEventListener('resize', size); window.removeEventListener('keydown', onKey); resolve(); }, slow ? 2700 : 650);
    };

    const begin = () => {
      started = true;
      last = performance.now();
      gate.classList.add('gone');
      play('intro');
    };

    const swing = () => {
      if (!started) { begin(); return; }
      if (hitAt >= 0) { if (t - hitAt > 1.2) { fading = true; finish(true); } return; }
      if (swingAt >= 0) return;
      if (!inRange()) {
        if (whiffs.length && t - whiffs[whiffs.length - 1] < 0.45) return;
        whiffs.push(t);
        play('whoosh');
        early.textContent = 'Noch zu weit weg!';
        early.classList.remove('show'); void early.offsetWidth; early.classList.add('show');
        return;
      }
      swingAt = t;
      play('whoosh');
      prompt.classList.remove('show');
    };

    const onInput = (e: Event) => {
      e.preventDefault();
      unlockAudio();
      if (e.target === skip) { finish(); return; }
      swing();
    };
    root.addEventListener('pointerdown', onInput);
    const onKey = (e: KeyboardEvent) => {
      if (done) return;
      unlockAudio();
      if (e.key === 'Escape') { finish(); return; }
      e.preventDefault();
      swing();
    };
    window.addEventListener('keydown', onKey);
    (window as unknown as { __introSwing?: () => void }).__introSwing = swing;

    // ------------------------------------------------------------------ the hit

    const connect = (zx: number, zy: number, sc: number) => {
      hitAt = t;
      stopUntil = t + 0.11;
      shake = 8; flash = 1;
      play('headpop');
      play('smash');
      head = { x: zx, y: zy, vx: -120 * U, vy: -210 * U, rot: 0, vr: -11, bounced: false };
      // a burst of blood, a red mist, bits of skull and brain, teeth
      for (let k = 0; k < 220; k++) {
        const a = Math.PI + (r() - 0.6) * 1.9;
        const sp = (30 + r() * 230) * U;
        parts.push({ x: zx + (r() - 0.5) * 10 * sc, y: zy + (r() - 0.5) * 10 * sc, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40 * U, c: BLOOD[1 + Math.floor(r() * 4)], s: r() < 0.3 ? 2 : 1, life: 0 });
      }
      for (let k = 0; k < 70; k++) {
        const a = Math.PI + (r() - 0.5) * 2.4;
        const sp = (10 + r() * 70) * U;
        parts.push({ x: zx, y: zy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 10 * U, c: 'rgba(150,10,10,0.35)', s: 2 + Math.floor(r() * 3), life: 0, mist: true });
      }
      for (let k = 0; k < 14; k++) parts.push({ x: zx, y: zy - 6 * sc, vx: (-40 - r() * 160) * U, vy: (-80 - r() * 140) * U, c: r() < 0.5 ? '#d8ccb0' : '#c87878', s: 2 + (r() < 0.3 ? 1 : 0), life: 0, tooth: true });
      for (let k = 0; k < 6; k++) parts.push({ x: zx, y: zy + 8 * sc, vx: (-60 - r() * 120) * U, vy: (-60 - r() * 120) * U, c: '#ece4c0', s: 2, life: 0, tooth: true });
      for (let k = 0; k < 9; k++)
        splats.push({ x: BW * (0.1 + r() * 0.8), y: BH * (0.05 + r() * 0.65), r: (3 + r() * 10) * U, drip: 0, speed: (4 + r() * 10) * U, c: r() < 0.5 ? BLOOD[2] : BLOOD[3], seed: r() * 1000 });
    };

    // ------------------------------------------------------------------ drawing

    const drawScene = (dt: number) => {
      const gy = groundY();
      ctx.imageSmoothingEnabled = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const sx = shake ? Math.round((Math.random() - 0.5) * shake) : 0, sy = shake ? Math.round((Math.random() - 0.5) * shake) : 0;
      ctx.translate(sx, sy);
      ctx.drawImage(bg, 0, 0);

      // fog drifting along the ground
      for (let band = 0; band < 3; band++) {
        const y0 = gy - 10 * U + band * 9 * U;
        ctx.fillStyle = `rgba(150, 150, 170, ${0.05 + band * 0.02})`;
        for (let x = -20; x < BW + 20; x += 2) {
          const h = Math.round((3 + Math.sin(x * 0.07 + t * (0.4 + band * 0.2) + band) * 3 + Math.sin(x * 0.023 - t * 0.3) * 2) * U);
          if (h > 0) ctx.fillRect(x, Math.round(y0 - h), 2, h * 2);
        }
      }

      // the zombie walks slowly up the path, dragging one foot
      const after = hitAt >= 0 ? t - hitAt : -1;
      const walkT = hitAt >= 0 ? hitAt : t;
      const p = progress(walkT);
      const e = p * p * (3 - 2 * p);
      const sc = (0.26 + e * 0.66) * U;
      const step = walkT * 2.1;
      const stride = p < 1 ? 1 : 0.25;
      const feetY = gy + 6 * U + (BH + 64 * U - (gy + 6 * U)) * e;
      let baseX = BW * 0.5 + 30 * U * (1 - e) + Math.sin(step) * 3 * sc * stride;
      let neckY = feetY - 185 * sc - Math.abs(Math.sin(step)) * 3 * sc * stride;
      let bodyRot = Math.sin(step) * 0.05 * stride + Math.sin(t * 1.3) * 0.02;
      // after the hit it stands a moment, sways, then folds and falls
      let fall = 0;
      if (after > 0) {
        bodyRot = Math.sin(after * 5) * 0.04 * Math.max(0, 1 - after);
        if (after > 0.95) {
          const k = Math.min(1, (after - 0.95) / 0.55);
          fall = k * k;
          neckY += (after - 0.95 < 0.25 ? (after - 0.95) * 50 * sc : 12 * sc);
        }
      }
      ctx.save();
      // pivot at the feet when it topples
      ctx.translate(Math.round(baseX), Math.round(feetY));
      ctx.rotate(bodyRot * 0.3 + fall * 1.45);
      ctx.translate(0, Math.round(neckY - feetY));
      ctx.rotate(bodyRot);
      // legs behind the body: one swings, the other drags
      const legSwing = Math.sin(step) * 0.28 * stride;
      const hipY = Math.round(100 * sc);
      for (const [img, ang, dx] of [[LEG_A, legSwing, -15], [LEG_B, -legSwing * 0.6, 15]] as [HTMLCanvasElement, number, number][]) {
        ctx.save();
        ctx.translate(Math.round(dx * sc), hipY);
        ctx.rotate(ang + (after > 0.95 ? -fall * 0.4 : 0));
        ctx.drawImage(img, Math.round(-15 * sc), 0, Math.round(30 * sc), Math.round(92 * sc));
        ctx.restore();
      }
      // the one arm it has left reaches for you, then drops
      const reach = after < 0 ? Math.sin(t * 2.3) * 0.1 - e * 0.25 : Math.min(2.2, 0.2 + after * after * 2.5);
      ctx.save();
      ctx.translate(Math.round(26 * sc), Math.round(22 * sc));
      ctx.rotate(reach);
      ctx.drawImage(ARM, 0, Math.round(-80 * sc), Math.round(80 * sc), Math.round(90 * sc));
      ctx.restore();
      ctx.drawImage(BODY, Math.round(-65 * sc), Math.round(-6 * sc), Math.round(130 * sc), Math.round(120 * sc));
      if (after >= 0) {
        // a torn neck: raw meat and the spine
        ctx.fillStyle = BLOOD[2];
        ctx.fillRect(Math.round(-8 * sc), Math.round(-8 * sc), Math.round(16 * sc), Math.max(2, Math.round(6 * sc)));
        ctx.fillStyle = BLOOD[3];
        ctx.fillRect(Math.round(-5 * sc), Math.round(-10 * sc), Math.round(4 * sc), Math.max(1, Math.round(3 * sc)));
        ctx.fillStyle = '#d8ccb0';
        ctx.fillRect(Math.round(-1 * sc), Math.round(-12 * sc), Math.max(1, Math.round(3 * sc)), Math.max(2, Math.round(5 * sc)));
      } else {
        const hr = Math.sin(t * 1.7) * 0.08 + Math.sin(step) * 0.05;
        ctx.save();
        ctx.translate(0, Math.round(-6 * sc));
        ctx.rotate(hr);
        ctx.drawImage(HEAD, Math.round(-30 * sc), Math.round(-58 * sc), Math.round(60 * sc), Math.round(66 * sc));
        ctx.drawImage(HAT, Math.round(-26 * sc), Math.round(-80 * sc), Math.round(54 * sc), Math.round(36 * sc));
        ctx.restore();
      }
      // where the stump is, for the spurts
      const m = ctx.getTransform();
      const stump = { x: m.e - sx, y: m.f - sy - 8 * sc, ang: Math.atan2(m.b, m.a) };
      // blood dripping from the torn shoulder
      const shoulder = m.transformPoint(new DOMPoint(-36 * sc, 30 * sc));
      ctx.restore();
      if (after < 0 && r() < 0.35) parts.push({ x: shoulder.x - sx, y: shoulder.y - sy, vx: (r() - 0.5) * 6 * U, vy: 10 * U, c: BLOOD[2 + Math.floor(r() * 2)], s: 1, life: 0 });

      // the flying head
      if (after >= 0 && after < 3.5) {
        if (t >= stopUntil) {
          head.vy += 520 * U * dt;
          head.x += head.vx * dt; head.y += head.vy * dt; head.rot += head.vr * dt;
          if (!head.bounced && head.y > gy + 30 * U && head.vy > 0) {
            head.bounced = true; head.vy *= -0.3; head.vx *= 0.4; head.vr *= 0.3; play('thud');
          } else if (head.bounced && head.y > gy + 30 * U) { head.y = gy + 30 * U; head.vy = 0; head.vx *= 0.9; head.vr *= 0.9; }
          if (r() < 0.8 && !head.bounced) parts.push({ x: head.x, y: head.y + 10 * sc, vx: (r() - 0.5) * 40 * U, vy: (r() - 0.2) * 40 * U, c: BLOOD[2 + Math.floor(r() * 2)], s: 1, life: 0 });
        }
        ctx.save();
        ctx.translate(Math.round(head.x), Math.round(head.y));
        ctx.rotate(head.rot);
        const hs = head.bounced ? sc * 0.8 : sc;
        ctx.drawImage(HEAD, Math.round(-30 * hs), Math.round(-40 * hs), Math.round(60 * hs), Math.round(66 * hs));
        ctx.drawImage(HAT, Math.round(-26 * hs), Math.round(-62 * hs), Math.round(54 * hs), Math.round(36 * hs));
        ctx.restore();
        // the neck pumps in beats while the heart still goes
        if (after < 1.6 && t >= stopUntil) {
          const beat = Math.pow(Math.max(0, Math.sin(after * 9)), 3);
          const n = Math.round(1 + beat * 7);
          for (let k = 0; k < n; k++) {
            const a = -Math.PI / 2 + stump.ang + (r() - 0.5) * 0.5;
            const sp = (40 + r() * 150) * U * (0.4 + beat) * (1.7 - after);
            parts.push({ x: stump.x, y: stump.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: BLOOD[1 + Math.floor(r() * 4)], s: r() < 0.3 ? 2 : 1, life: 0 });
          }
          if (beat > 0.9 && t > spurtSnd) { spurtSnd = t + 0.3; play('gore'); }
        }
        // it hits the ground
        if (after > 1.5 && !landed) {
          landed = true; shake = 6; play('thud');
          for (let k = 0; k < 30; k++) parts.push({ x: BW * 0.5 + (r() - 0.5) * 80 * U, y: BH - 4, vx: (r() - 0.5) * 60 * U, vy: -r() * 60 * U, c: 'rgba(60,50,40,0.6)', s: 2, life: 1.8, mist: true });
        }
      }
      return { sc, x: baseX, y: neckY - 30 * sc, p };
    };

    const drawParticles = (dt: number) => {
      const gy = groundY();
      for (let k = parts.length - 1; k >= 0; k--) {
        const q = parts[k];
        if (t >= stopUntil) {
          q.vy += (q.mist ? 40 : 420) * U * dt;
          if (q.mist) { q.vx *= 1 - dt * 2.5; q.vy *= 1 - dt * 2.5; }
          q.x += q.vx * dt; q.y += q.vy * dt;
          q.life += dt;
        }
        if (q.y > BH + 5 || q.life > (q.mist ? 2.2 : 3.5)) { parts.splice(k, 1); continue; }
        if (!q.mist && q.y > gy + 10 * U && q.vy > 0 && !q.tooth && r() < 0.3) { q.vx *= 0.2; q.vy = 0; q.life = Math.max(q.life, 3); }
        ctx.fillStyle = q.c;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), q.s, q.s);
      }
    };

    const drawBat = () => {
      const hx0 = BW * 0.86, hy0 = BH + 4 * U;
      const idle = -1.95 + Math.sin(t * 2) * 0.05;
      let ang = idle, hx = hx0, hy = hy0;
      const lastWhiff = whiffs.length ? t - whiffs[whiffs.length - 1] : 9;
      const swingT = swingAt >= 0 ? t - swingAt : lastWhiff < 0.45 ? lastWhiff : -1;
      if (swingT >= 0) {
        const wind = Math.min(1, swingT / 0.05);
        const go = Math.max(0, Math.min(1, (swingT - 0.05) / 0.1));
        const goE = go * go;
        ang = idle + 0.35 * wind * (1 - go) - 1.75 * goE;
        hx = hx0 - goE * BW * 0.22; hy = hy0 - goE * 12 * U;
        if (swingT > 0.15) {
          const back = Math.min(1, (swingT - 0.15) / 0.5);
          ang = idle - 1.75 - 0.4 * Math.sin(back * Math.PI * 0.5) + (hitAt >= 0 ? 0 : back * 2.15);
          hx = hx0 - BW * 0.22 * (hitAt >= 0 ? 1 : 1 - back) - (hitAt >= 0 ? back * 30 * U : 0);
          hy = hy0 - 12 * U + (hitAt >= 0 ? back * 50 * U : back * 12 * U);
        }
        if (go > 0 && go < 1) {
          ctx.globalAlpha = 0.35;
          for (let k = 1; k <= 3; k++) {
            ctx.save(); ctx.translate(Math.round(hx + k * 8 * U), Math.round(hy)); ctx.rotate(ang + k * 0.18);
            ctx.drawImage(BAT, -14 * U, -10 * U, 118 * U, 20 * U);
            ctx.restore();
          }
          ctx.globalAlpha = 1;
        }
      }
      ctx.save();
      ctx.translate(Math.round(hx), Math.round(hy));
      ctx.rotate(ang);
      ctx.drawImage(BAT, Math.round(-14 * U), Math.round(-10 * U), Math.round(118 * U), Math.round(20 * U));
      ctx.restore();
      ctx.drawImage(HANDS, Math.round(hx - 22 * U), Math.round(hy - 18 * U), Math.round(44 * U), Math.round(40 * U));
      return { swingT };
    };

    const drawCameraBlood = (dt: number) => {
      for (const s of splats) {
        if (t >= stopUntil) s.drip = Math.min(BH, s.drip + s.speed * dt);
        const q = rng(s.seed);
        ctx.fillStyle = s.c;
        for (let n = 0; n < 9; n++) {
          const a = q() * Math.PI * 2, d = q() * s.r;
          const rr = Math.max(1, Math.round(s.r * (0.25 + q() * 0.35)));
          ctx.beginPath(); ctx.arc(Math.round(s.x + Math.cos(a) * d), Math.round(s.y + Math.sin(a) * d), rr, 0, Math.PI * 2); ctx.fill();
        }
        const w = Math.max(1, Math.round(s.r * 0.3));
        ctx.fillRect(Math.round(s.x - w / 2), Math.round(s.y), w, Math.round(s.drip));
      }
    };

    const frame = (now: number) => {
      if (done && !fading) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!started) {
        // waiting for the first tap: just the dark and the moon
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(bg, 0, 0);
        ctx.fillStyle = 'rgba(0,0,0,0.86)';
        ctx.fillRect(0, 0, BW, BH);
        drawWinter(now / 1000, dt);
        out.imageSmoothingEnabled = false;
        out.drawImage(buf, 0, 0, cv.width, cv.height);
        requestAnimationFrame(frame);
        return;
      }
      t += dt;
      const z = drawScene(dt);
      const after = hitAt >= 0 ? t - hitAt : -1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawParticles(dt);
      drawWinter(t, dt);
      const bat = drawBat();
      if (swingAt >= 0 && hitAt < 0 && bat.swingT >= 0.11) connect(z.x, z.y, z.sc);
      drawCameraBlood(dt);

      // the logo, written in blood over the darkened graveyard
      if (after > 1.9) {
        const k = after - 1.9;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = `rgba(3, 2, 4, ${Math.min(0.82, k * 1.1)})`;
        ctx.fillRect(0, 0, BW, BH);
        drawLogo(k);
        if (!boomed) { boomed = true; play('boom'); play('gore'); }
        if (k > 3.2 && fadeAt < 0) { fadeAt = t; fading = true; finish(true); }
      }

      if (hitAt < 0 && z.p >= 1) {
        const pulse = (Math.sin(t * 6) * 0.5 + 0.5) * 0.25;
        const g = ctx.createRadialGradient(BW / 2, BH / 2, BH * 0.3, BW / 2, BH / 2, BW * 0.7);
        g.addColorStop(0, 'rgba(120,0,0,0)');
        g.addColorStop(1, `rgba(140,0,0,${pulse})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, BW, BH);
      }
      const v = ctx.createRadialGradient(BW / 2, BH / 2, BH * 0.35, BW / 2, BH / 2, BW * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.7)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, BW, BH);
      if (flash > 0) {
        ctx.fillStyle = flash > 0.6 ? `rgba(255,255,255,${flash})` : `rgba(200,10,10,${flash * 0.8})`;
        ctx.fillRect(0, 0, BW, BH);
        flash = Math.max(0, flash - dt * 5);
      }
      if (t < 1.6) { ctx.fillStyle = `rgba(0,0,0,${1 - t / 1.6})`; ctx.fillRect(0, 0, BW, BH); }
      shake = Math.max(0, shake - dt * 14);

      out.imageSmoothingEnabled = false;
      out.drawImage(buf, 0, 0, cv.width, cv.height);

      if (hitAt < 0) {
        if (t > groanAt) { play(z.p >= 1 ? 'growl' : 'groan'); groanAt = t + (z.p >= 1 ? 1.6 : 2.6); }
        prompt.classList.toggle('show', inRange() && swingAt < 0);
        prompt.classList.toggle('urgent', z.p >= 1);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
