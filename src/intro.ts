// Opening scene in pixel art: a night graveyard, a zombie claws its way out of a grave and
// shuffles towards you. You hold a nail bat: tap (or press space) to swing. Hit it when it is
// close and its head comes off in a fountain of blood, then the Projekt Hope logo slams in.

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

const SKIN = ['#13240f', '#1f3a18', '#2f5a22', '#43802e', '#5ea33c', '#86c454'];
const SKIN_DARK = ['#0e1a0b', '#172c12', '#22441a', '#2f5d24', '#3f7a2e'];
const JACKET = ['#1c0e05', '#331a09', '#55290e', '#7c3f14', '#a65a20', '#c97a33'];
const SHIRT = ['#1a1712', '#2c271e', '#463d2e', '#5f5440', '#7a6d52'];
const BLOOD = ['#2a0303', '#4a0606', '#6e0b0b', '#961414', '#c02020'];

function paintHead() {
  const s = new Spr(60, 66);
  const r = rng(77);
  // ears, then skull and cheeks
  s.blob(9, 30, 4, 6, SKIN, -0.15);
  s.blob(51, 30, 4, 6, SKIN, -0.1);
  s.blob(30, 24, 20, 20, SKIN, 0.05);
  s.blob(30, 38, 16, 15, SKIN, 0);
  // the sunken cheeks and temples
  s.stain(14, 34, 4, 7, SKIN[1], 0.6);
  s.stain(46, 34, 4, 7, SKIN[1], 0.7);
  s.stain(13, 20, 3, 6, SKIN[2], 0.5);
  // a heavy brow over deep sockets
  s.blob(30, 24, 18, 4, SKIN, 0.25);
  s.stain(21, 29, 6, 4.5, '#0a1408');
  s.stain(39, 29, 6, 4.5, '#0a1408');
  s.stain(21, 31, 5, 2, SKIN[0], 0.8);
  s.stain(39, 31, 5, 2, SKIN[0], 0.8);
  // glowing red eyes
  for (const ex of [20, 38]) {
    s.rect(ex - 1, 28, 4, 2, '#d81810');
    s.rect(ex, 28, 2, 1, '#ff5a2a');
    s.px(ex + 1, 28, '#ffe0b0');
  }
  // nose: a ridge and two holes
  s.line(30, 26, 29, 34, SKIN[4]);
  s.px(28, 35, '#0a1408'); s.px(31, 35, '#0a1408'); s.px(27, 35, SKIN[1]);
  // the gaping mouth with broken teeth
  s.stain(30, 45, 10, 7, '#1a0303');
  s.stain(30, 47, 8, 4, '#4a0808');
  s.stain(30, 49, 6, 2, '#7a1414', 0.8);
  for (let x = 21; x <= 38; x += 2) {
    if (r() < 0.2) continue;
    const l = 2 + Math.floor(r() * 3);
    s.rect(x, 39, 2, l, '#e4dcae'); s.px(x + 1, 39 + l - 1, '#a89868');
  }
  for (let x = 23; x <= 36; x += 2) {
    if (r() < 0.3) continue;
    const l = 2 + Math.floor(r() * 2);
    s.rect(x, 52 - l, 2, l, '#d8cfa0'); s.px(x, 52 - l, '#f4eccc');
  }
  // lips: torn and dark
  s.line(20, 38, 40, 38, SKIN[1]);
  s.line(22, 52, 38, 52, SKIN[1]);
  // a split in the skull showing bone
  for (let k = 0; k < 9; k++) {
    const x = 35 + k, y = 8 + k * 0.7;
    s.rect(x, y - 1, 2, 4, '#4a0606');
    if (k > 1 && k < 7) { s.px(x, y, '#d8ccb0'); s.px(x + 1, y + 1, '#b8ac90'); }
  }
  s.line(36, 15, 35, 22, BLOOD[2]); s.line(44, 15, 45, 19, BLOOD[2]);
  // veins
  s.line(15, 14, 18, 20, SKIN[2]); s.line(18, 20, 16, 24, SKIN[2]);
  s.line(46, 22, 48, 26, SKIN[2]);
  // a few long dirty hair strands
  for (let k = 0; k < 9; k++) {
    const x0 = 14 + r() * 32;
    s.line(x0, 5 + r() * 4, x0 + (r() - 0.5) * 10, 10 + r() * 12, r() < 0.5 ? '#1a160e' : '#2b241a');
  }
  // blood from the mouth down the chin
  for (const [x, l] of [[23, 9], [27, 6], [35, 11], [31, 4]] as const) { s.line(x, 50, x, 50 + l, BLOOD[2]); s.px(x, 50 + l, BLOOD[3]); }
  s.outline();
  return s.canvas();
}

function paintBody() {
  const s = new Spr(130, 120);
  const r = rng(5);
  // the hanging left arm (screen left): sleeve, rotten forearm and a claw
  s.capsule(30, 30, 22, 62, 11, 9, JACKET, -0.05);
  for (let k = 0; k < 5; k++) s.rect(15 + k * 3, 62 + (k % 2) * 2, 2, 3, JACKET[1]);
  s.capsule(21, 64, 17, 92, 6, 5, SKIN, -0.05);
  s.blob(17, 97, 6, 6, SKIN, 0);
  for (let k = 0; k < 4; k++) {
    const fx = 12 + k * 3.2;
    s.line(fx, 100, fx - 2 + k, 110, SKIN[2], 2);
    s.px(fx - 2 + k, 111, '#d8d0b0');
  }
  // the torso: a slumped trapezoid lit like a cylinder
  for (let y = 14; y < 116; y++) {
    const ty = (y - 14) / 102;
    let half = 40 - ty * 8;
    if (y < 30) half -= Math.pow((30 - y) / 16, 2) * 16; // rounded shoulders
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
  // the open collar: a filthy shirt, lapels folded out
  for (let y = 16; y < 76; y++) {
    const half = Math.max(0, 13 - (y - 16) * 0.22);
    for (let x = Math.floor(65 - half); x <= 65 + half; x++) {
      const v = 0.55 - ((x - 65) / 14) * 0.35 + BAYER[(y & 3) * 4 + (x & 3)] * 0.4 - (y - 16) / 140;
      s.px(x, y, SHIRT[Math.max(0, Math.min(4, Math.floor(v * 5)))]);
    }
  }
  for (const side of [-1, 1]) {
    for (let y = 16; y < 60; y++) {
      const x = 65 + side * (13 - (y - 16) * 0.22);
      s.px(x, y, JACKET[4]); s.px(x + side, y, JACKET[3]); s.px(x + side * 2, y, JACKET[2]);
    }
  }
  // the chest through the torn shirt: green skin and ribs
  s.blob(65, 30, 7, 7, SKIN_DARK, 0.1);
  for (let k = 0; k < 3; k++) s.line(60, 28 + k * 3, 70, 29 + k * 3, SKIN_DARK[0]);
  // tears in the jacket showing rotten skin and ribs
  for (const [cx, cy, rx, ry] of [[42, 62, 6, 8], [88, 84, 7, 5], [55, 98, 5, 4]] as const) {
    s.stain(cx, cy, rx + 1, ry + 1, '#120804');
    s.blob(cx, cy, rx, ry, SKIN_DARK, 0, (x, y) => s.has(x, y));
    for (let k = -1; k <= 1; k++) s.line(cx - rx + 2, cy + k * 3, cx + rx - 2, cy + k * 3 + 1, SKIN_DARK[0]);
  }
  // a ragged hem, seams, pockets and buttons
  for (let x = 30; x < 100; x += 3) if (r() < 0.6) s.rect(x, 110 + Math.floor(r() * 4), 2, 4, '#120804');
  s.line(43, 22, 38, 112, JACKET[1]);
  s.line(87, 22, 92, 112, JACKET[1]);
  s.rect(40, 86, 16, 2, JACKET[1]); s.rect(76, 86, 16, 2, JACKET[1]);
  for (let y = 50; y < 106; y += 14) s.rect(48, y, 2, 2, '#2a1a10');
  // dried and fresh blood down the front
  for (let k = 0; k < 9; k++) s.stain(42 + r() * 46, 28 + r() * 72, 3 + r() * 7, 4 + r() * 9, r() < 0.5 ? BLOOD[0] : BLOOD[1], 0.75);
  for (let k = 0; k < 6; k++) { const x = 50 + r() * 30, y = 22 + r() * 26; s.line(x, y, x, y + 6 + r() * 14, BLOOD[2]); }
  s.outline();
  return s.canvas();
}

/** the right arm reaching out at you, pivot at its shoulder (bottom left of the sprite) */
function paintArm() {
  const s = new Spr(80, 90);
  // sleeve from the shoulder up and out, a torn cuff
  s.capsule(12, 80, 34, 52, 11, 9, JACKET, 0.05);
  for (let k = 0; k < 6; k++) s.rect(28 + k * 3, 46 + (k % 2) * 2, 2, 3, JACKET[1]);
  // a bony forearm
  s.capsule(37, 49, 50, 30, 6, 5, SKIN, 0);
  s.line(40, 44, 48, 33, SKIN[2]);
  // the open claw
  s.blob(53, 25, 9, 8, SKIN, 0.05);
  const fingers: [number, number, number, number][] = [[46, 20, 38, 5], [51, 17, 49, 1], [56, 17, 60, 2], [60, 20, 69, 8], [61, 27, 72, 23]];
  for (const [x0, y0, x1, y1] of fingers) {
    const mx = (x0 + x1) / 2 + 1, my = (y0 + y1) / 2 + 1;
    s.capsule(x0, y0, mx, my, 2, 1.6, SKIN);
    s.capsule(mx, my, x1, y1, 1.6, 1.1, SKIN, -0.1);
    s.px(x1, y1 - 1, '#e8e0c0'); s.px(x1, y1, '#d0c8a0');
  }
  s.stain(53, 28, 5, 3, BLOOD[1], 0.6);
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

interface P { x: number; y: number; vx: number; vy: number; c: string; s: number; life: number; screen?: boolean; tooth?: boolean }
interface Splat { x: number; y: number; r: number; drip: number; speed: number; c: string; seed: number }

export function playIntro(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'intro';
    const cv = document.createElement('canvas');
    const logoBox = document.createElement('div');
    logoBox.className = 'intro-logo';
    const src = document.querySelector('#title .logo-svg');
    if (src) logoBox.append(src.cloneNode(true));
    const prompt = document.createElement('div');
    prompt.className = 'intro-prompt';
    prompt.innerHTML = '<b>Schlag zu!</b><small>Tippen · Leertaste</small>';
    const early = document.createElement('div');
    early.className = 'intro-early';
    const tap = document.createElement('div');
    tap.className = 'intro-tap';
    tap.textContent = 'Tippen zum Starten';
    const skip = document.createElement('div');
    skip.className = 'intro-skip';
    skip.textContent = 'Überspringen ›';
    root.append(cv, logoBox, prompt, early, tap, skip);
    document.body.append(root);
    const out = cv.getContext('2d')!;

    const HEAD = paintHead(), BODY = paintBody(), ARM = paintArm(), BAT = paintBat(), HANDS = paintHands();
    const buf = document.createElement('canvas');
    const ctx = buf.getContext('2d')!;
    const bg = document.createElement('canvas');

    // the low resolution the scene is painted at; the screen shows it with big square pixels
    let BW = 320, BH = 180, U = 1, W = 0, H = 0;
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
    };

    const groundY = () => Math.round(BH * 0.64);

    const paintBackground = () => {
      bg.width = BW; bg.height = BH;
      const s = new Spr(BW, BH);
      const r = rng(9);
      const gy = groundY();
      // sky bands, dithered between steps
      const sky = ['#06050c', '#0b0a16', '#121022', '#1b162e', '#251d3a', '#2f2442', '#3a2c44'];
      for (let y = 0; y < gy; y++)
        for (let x = 0; x < BW; x++) {
          const v = (y / gy) * (sky.length - 1) + BAYER[(y & 3) * 4 + (x & 3)] * 0.9;
          s.px(x, y, sky[Math.max(0, Math.min(sky.length - 1, Math.round(v)))]);
        }
      for (let k = 0; k < BW * BH * 0.002; k++) s.px(r() * BW, r() * gy * 0.7, r() < 0.3 ? '#d8d4c0' : '#6a6478');
      // a big sick moon with a halo
      const mx = Math.round(BW * 0.28), my = Math.round(BH * 0.22), mr = Math.round(20 * U + 6);
      s.stain(mx, my, mr * 2, mr * 2, '#2c2440', 0.5);
      s.stain(mx, my, mr * 1.45, mr * 1.45, '#3a3050', 0.6);
      s.blob(mx, my, mr, mr, ['#8a8878', '#aeac94', '#cfccb0', '#e8e4c6', '#f6f2d8'], 0.25);
      for (let k = 0; k < 7; k++) s.stain(mx + (r() - 0.5) * mr * 1.3, my + (r() - 0.5) * mr * 1.3, 1 + r() * mr * 0.22, 1 + r() * mr * 0.18, '#a8a690', 0.9);
      // distant hills with a village: an onion dome church and dead trees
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
      // the graveyard ground
      const ground = ['#0b0d0a', '#12160f', '#1a2015', '#222a1b'];
      for (let y = gy; y < BH; y++)
        for (let x = 0; x < BW; x++) {
          const v = 0.35 + ((y - gy) / (BH - gy)) * 0.5 + BAYER[(y & 3) * 4 + (x & 3)] * 0.5 + Math.sin(x * 0.4 + y) * 0.06;
          s.px(x, y, ground[Math.max(0, Math.min(3, Math.floor(v * 3)))]);
        }
      // gravestones and crosses on both sides, a broken fence
      const stone = ['#1e1e26', '#2c2c36', '#3e3e4a', '#54545e', '#6a6a72'];
      const grave = (x: number, y: number, h: number, kind: number) => {
        const w = Math.round(h * 0.6);
        if (kind === 0) { s.rect(x - w / 2, y - h * 0.7, w, h * 0.7, stone[2]); s.blob(x, y - h * 0.7, w / 2, h * 0.3, stone, 0.1); s.rect(x - w / 2, y - h * 0.7, 1, h * 0.7, stone[4]); }
        else if (kind === 1) { s.rect(x - 1, y - h, 3, h, stone[1]); s.rect(x - w / 2, y - h * 0.72, w, 2, stone[1]); s.line(x - w / 3, y - h * 0.5, x + w / 3, y - h * 0.58, stone[1]); }
        else { s.rect(x - w / 2, y - h * 0.8, w, h * 0.8, stone[1]); s.rect(x - w / 2, y - h * 0.8, w, 1, stone[3]); }
        s.rect(x - w / 2 - 1, y, w + 2, 1, '#07080a');
      };
      for (let k = 0; k < 9; k++) {
        const side = k % 2 ? 1 : -1;
        const x = BW / 2 + side * (BW * 0.22 + r() * BW * 0.26);
        const y = gy + 3 + r() * (BH - gy) * 0.35;
        grave(x, y, (8 + r() * 6) * U * (1 + (y - gy) / (BH - gy)), Math.floor(r() * 3));
      }
      // the open grave: a mound of dirt and a big R.I.P. stone
      const gx = Math.round(BW * 0.5 + 34 * U), gyy = gy + Math.round(6 * U);
      s.blob(gx, gyy - 22 * U, 13 * U, 9 * U, stone, 0.15);
      s.rect(gx - 13 * U, gyy - 22 * U, 26 * U, 22 * U, stone[2]);
      for (let y = Math.round(gyy - 22 * U); y < gyy; y++) s.px(gx - 13 * U, y, stone[4]);
      for (let y = Math.round(gyy - 22 * U); y < gyy; y++) s.px(gx + 13 * U - 1, y, stone[0]);
      // R I P carved in
      const lx = gx - 8 * U, ly = gyy - 20 * U, p = Math.max(1, Math.round(U * 1.4));
      const glyph = (rows: string[], ox: number) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') s.rect(ox + i * p, ly + j * p, p, p, '#121218'); }));
      glyph(['##.', '#.#', '##.', '#.#', '#.#'], lx);
      glyph(['#', '#', '#', '#', '#'], lx + 5 * p);
      glyph(['##.', '#.#', '##.', '#..', '#..'], lx + 8 * p);
      s.stain(gx - 4 * U, gyy - 6 * U, 5 * U, 3 * U, '#1e3a1a', 0.5);
      outlineGround(s, gx, gyy);
      s.outline('#050407');
      bg.getContext('2d')!.putImageData(s.img, 0, 0);
    };
    const outlineGround = (s: Spr, gx: number, gyy: number) => {
      // the hole in the ground, in front of the stone
      s.blob(gx - 28 * U, gyy + 4 * U, 22 * U, 5 * U, ['#050403', '#0a0705', '#140d08']);
      s.blob(gx - 46 * U, gyy + 3 * U, 9 * U, 5 * U, ['#1a1008', '#2c1c0e', '#3e2a16', '#52381e'], 0.1);
      s.blob(gx - 8 * U, gyy + 5 * U, 8 * U, 4 * U, ['#1a1008', '#2c1c0e', '#3e2a16', '#52381e'], 0.1);
    };

    size();
    window.addEventListener('resize', size);

    // ------------------------------------------------------------------ state

    let last = performance.now();
    let t = 0;                // scene time (stops for a moment on the hit)
    let swingAt = -1;         // when the swing started
    let hitAt = -1;           // when the bat connected
    const whiffs: number[] = [];
    let stopUntil = 0;
    let done = false;
    let logoShown = false, tapShown = false, groanAt = 1.6, boomed = false;
    const parts: P[] = [];
    const splats: Splat[] = [];
    let head = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0 };
    let shake = 0, flash = 0;
    const r = rng(1312);

    const RISE = 1.6, WALK = 3.4;
    const progress = (tt: number) => Math.max(0, Math.min(1, (tt - RISE) / WALK));
    const inRange = () => progress(t) > 0.3;

    const finish = () => {
      if (done) return;
      done = true;
      root.classList.add('out');
      setTimeout(() => { root.remove(); window.removeEventListener('resize', size); window.removeEventListener('keydown', onKey); resolve(); }, 600);
    };

    const swing = () => {
      if (swingAt >= 0 && hitAt < 0) return;
      if (hitAt >= 0) { if (t - hitAt > 0.9) finish(); return; }
      if (!inRange()) {
        // too far away: a swing at nothing
        if (whiffs.length && t - whiffs[whiffs.length - 1] < 0.45) return;
        whiffs.push(t);
        play('whoosh');
        early.textContent = t < RISE ? 'Warte …' : 'Zu weit weg!';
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
      stopUntil = t + 0.09;
      shake = 7; flash = 1;
      play('headpop');
      play('smash');
      setTimeout(() => play('thud'), 900);
      head = { x: zx, y: zy, vx: -150 * U, vy: -190 * U, rot: 0, vr: -9 };
      // a fountain from the neck and a cloud thrown off to the left
      for (let k = 0; k < 160; k++) {
        const a = Math.PI + (r() - 0.65) * 1.6;
        const sp = (40 + r() * 190) * U;
        parts.push({ x: zx + (r() - 0.5) * 8 * sc, y: zy + (r() - 0.5) * 8 * sc, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30 * U, c: BLOOD[1 + Math.floor(r() * 4)], s: r() < 0.25 ? 2 : 1, life: 0 });
      }
      for (let k = 0; k < 6; k++) parts.push({ x: zx, y: zy + 8 * sc, vx: (-60 - r() * 120) * U, vy: (-60 - r() * 120) * U, c: '#ece4c0', s: 2, life: 0, tooth: true });
      // blood thrown onto the "camera"
      for (let k = 0; k < 7; k++)
        splats.push({ x: BW * (0.15 + r() * 0.7), y: BH * (0.08 + r() * 0.6), r: (3 + r() * 9) * U, drip: 0, speed: (4 + r() * 10) * U, c: r() < 0.5 ? BLOOD[2] : BLOOD[3], seed: r() * 1000 });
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

      // the zombie
      const p = progress(t);
      const e = p * p * (3 - 2 * p);
      const sc = (0.42 + e * 0.5) * U;
      const rise = Math.min(1, t / RISE);
      const riseE = 1 - Math.pow(1 - rise, 2);
      const gx = BW * 0.5 + 34 * U;
      const baseX = gx - 28 * U + (BW * 0.5 - (gx - 28 * U)) * e + Math.sin(t * 2.6) * 2 * U;
      const neckY0 = gy - 28 * U;
      let neckY = neckY0 + (BH * 0.42 - neckY0) * e + Math.abs(Math.sin(t * 2.6)) * 2 * U + (1 - riseE) * 140 * sc;
      const clipY = gy + 4 * U + (BH + 40 - gy) * e;
      const after = hitAt >= 0 ? t - hitAt : -1;
      let bodyRot = Math.sin(t * 1.3) * 0.04;
      if (after > 0) { bodyRot -= Math.min(1, after * 1.4) * 0.25; neckY += Math.max(0, after - 0.4) * after * 160 * U; }
      ctx.save();
      ctx.beginPath(); ctx.rect(-10, -10, BW + 20, clipY + 10); ctx.clip();
      ctx.translate(Math.round(baseX), Math.round(neckY));
      ctx.rotate(bodyRot);
      // arm reaching for you, sways; behind the hit it flops
      const reach = after < 0 ? Math.sin(t * 3.1) * 0.12 - e * 0.25 : 0.6 + Math.min(1.2, after * 2);
      ctx.save();
      ctx.translate(Math.round(26 * sc), Math.round(22 * sc));
      ctx.rotate(reach);
      ctx.drawImage(ARM, 0, Math.round(-80 * sc), Math.round(80 * sc), Math.round(90 * sc));
      ctx.restore();
      ctx.drawImage(BODY, Math.round(-65 * sc), Math.round(-6 * sc), Math.round(130 * sc), Math.round(120 * sc));
      if (after >= 0) {
        // the neck stump, spurting
        ctx.fillStyle = BLOOD[2];
        ctx.fillRect(Math.round(-8 * sc), Math.round(-6 * sc), Math.round(16 * sc), Math.max(1, Math.round(4 * sc)));
        ctx.fillStyle = '#d8ccb0';
        ctx.fillRect(Math.round(-1 * sc), Math.round(-6 * sc), Math.max(1, Math.round(2 * sc)), Math.max(1, Math.round(2 * sc)));
      } else {
        // the head bobs on top
        const hr = Math.sin(t * 1.7) * 0.08 + (p > 0.95 ? Math.sin(t * 14) * 0.03 : 0);
        ctx.save();
        ctx.translate(0, Math.round(-6 * sc));
        ctx.rotate(hr);
        ctx.drawImage(HEAD, Math.round(-30 * sc), Math.round(-58 * sc), Math.round(60 * sc), Math.round(66 * sc));
        ctx.restore();
      }
      ctx.restore();

      // the red glow of its eyes
      if (after < 0 && t > 0.6) {
        const ey = neckY - 34 * sc, a = 0.25 + Math.sin(t * 5) * 0.08;
        ctx.globalCompositeOperation = 'lighter';
        for (const ex of [-10, 8]) {
          const g = ctx.createRadialGradient(baseX + ex * sc, ey, 0, baseX + ex * sc, ey, 9 * sc);
          g.addColorStop(0, `rgba(255, 40, 20, ${a})`);
          g.addColorStop(1, 'rgba(255, 40, 20, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(baseX + ex * sc - 9 * sc, ey - 9 * sc, 18 * sc, 18 * sc);
        }
        ctx.globalCompositeOperation = 'source-over';
      }

      // the flying head
      if (after >= 0 && after < 3) {
        if (t >= stopUntil) {
          head.vy += 520 * U * dt;
          head.x += head.vx * dt; head.y += head.vy * dt; head.rot += head.vr * dt;
          if (r() < 0.8) parts.push({ x: head.x, y: head.y + 10 * sc, vx: (r() - 0.5) * 40 * U, vy: (r() - 0.2) * 40 * U, c: BLOOD[2 + Math.floor(r() * 2)], s: 1, life: 0 });
        }
        ctx.save();
        ctx.translate(Math.round(head.x), Math.round(head.y));
        ctx.rotate(head.rot);
        ctx.drawImage(HEAD, Math.round(-30 * sc), Math.round(-40 * sc), Math.round(60 * sc), Math.round(66 * sc));
        ctx.restore();
        // the stump keeps pumping for a while
        if (after < 1.5 && t >= stopUntil) {
          for (let k = 0; k < 4; k++) {
            const a = -Math.PI / 2 + (r() - 0.5) * 0.7 + bodyRot;
            const sp = (60 + r() * 120) * U * (1.5 - after);
            parts.push({ x: baseX, y: neckY - 6 * sc, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: BLOOD[1 + Math.floor(r() * 4)], s: r() < 0.3 ? 2 : 1, life: 0 });
          }
        }
      }
      return { sc, x: baseX, y: neckY - 30 * sc, p, gy };
    };

    const drawParticles = (dt: number) => {
      const gy = groundY();
      for (let k = parts.length - 1; k >= 0; k--) {
        const q = parts[k];
        if (t >= stopUntil) {
          q.vy += 420 * U * dt;
          q.x += q.vx * dt; q.y += q.vy * dt;
          q.life += dt;
        }
        if (q.y > BH + 5 || q.life > 3) { parts.splice(k, 1); continue; }
        if (q.y > gy + 10 * U && q.vy > 0 && !q.tooth && r() < 0.3) { q.vx *= 0.3; q.vy = 0; q.life = Math.max(q.life, 2.6); }
        ctx.fillStyle = q.c;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), q.s, q.s);
      }
    };

    const drawBat = () => {
      // pivot at the hands, bottom right of the screen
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
          // follow-through, then lower it back
          const back = Math.min(1, (swingT - 0.15) / 0.5);
          ang = idle - 1.75 - 0.4 * Math.sin(back * Math.PI * 0.5) + (hitAt >= 0 ? 0 : back * 2.15);
          hx = hx0 - BW * 0.22 * (hitAt >= 0 ? 1 : 1 - back) - (hitAt >= 0 ? back * 30 * U : 0);
          hy = hy0 - 12 * U + (hitAt >= 0 ? back * 50 * U : back * 12 * U);
        }
        // a pale smear along the arc while it moves fast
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
      return { ang, swingT };
    };

    const drawSplash = (k: number) => {
      // the big blood star behind the logo
      const cx = BW / 2, cy = BH * 0.47;
      const grow = Math.min(1, k / 0.22), e = 1 - Math.pow(1 - grow, 3);
      const R = Math.min(BW, BH * 1.6) * 0.27 * e;
      const s = rng(44);
      ctx.fillStyle = BLOOD[2];
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      for (let n = 0; n < 26; n++) {
        const a = s() * Math.PI * 2, len = R * (1.3 + s() * 0.9), w = 0.05 + s() * 0.08;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a + w) * R * 0.8, cy + Math.sin(a + w) * R * 0.8);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.lineTo(cx + Math.cos(a - w) * R * 0.8, cy + Math.sin(a - w) * R * 0.8);
        ctx.fill();
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * len, cy + Math.sin(a) * len, R * w * 0.9, 0, Math.PI * 2); ctx.fill();
      }
      for (let n = 0; n < 30; n++) {
        const a = s() * Math.PI * 2, d = R * (1.1 + s() * 1.2);
        ctx.fillRect(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), 1 + Math.round(s() * 3 * U), 1 + Math.round(s() * 3 * U));
      }
      ctx.fillStyle = BLOOD[3];
      ctx.beginPath(); ctx.arc(cx - R * 0.2, cy - R * 0.25, R * 0.55, 0, Math.PI * 2); ctx.fill();
      // drips running down
      ctx.fillStyle = BLOOD[2];
      for (let n = 0; n < 9; n++) {
        const x = cx + (s() - 0.5) * R * 1.6, sp = 8 + s() * 22, st = s() * 0.5;
        const run = Math.max(0, k - 0.3 - st) * sp * U;
        if (run <= 0) continue;
        const y0 = cy + Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx))) * 0.85;
        const w = Math.max(1, Math.round((1 + s() * 2) * U));
        ctx.fillRect(Math.round(x), Math.round(y0), w, Math.round(run));
        ctx.fillRect(Math.round(x) - 1, Math.round(y0 + run), w + 2, w + 1);
      }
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
      if (done) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      const z = drawScene(dt);
      const after = hitAt >= 0 ? t - hitAt : -1;

      // darken everything once the logo comes
      if (after > 0.35) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = `rgba(4, 3, 6, ${Math.min(0.7, (after - 0.35) * 1.6)})`;
        ctx.fillRect(0, 0, BW, BH);
        drawSplash(after - 0.35);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawParticles(dt);
      const bat = drawBat();
      // the bat meets the head
      if (swingAt >= 0 && hitAt < 0 && bat.swingT >= 0.11) connect(z.x, z.y, z.sc);
      drawCameraBlood(dt);

      // the zombie is right in front of you: red pulse
      if (hitAt < 0 && z.p >= 1) {
        const pulse = (Math.sin(t * 6) * 0.5 + 0.5) * 0.25;
        const g = ctx.createRadialGradient(BW / 2, BH / 2, BH * 0.3, BW / 2, BH / 2, BW * 0.7);
        g.addColorStop(0, 'rgba(120,0,0,0)');
        g.addColorStop(1, `rgba(140,0,0,${pulse})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, BW, BH);
      }
      // vignette and flash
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
      if (t < 0.8) { ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.8})`; ctx.fillRect(0, 0, BW, BH); }
      shake = Math.max(0, shake - dt * 14);

      // to the screen with big square pixels
      out.imageSmoothingEnabled = false;
      out.drawImage(buf, 0, 0, cv.width, cv.height);

      // sound and words
      if (hitAt < 0) {
        if (t > groanAt) { play(z.p >= 1 ? 'growl' : 'groan'); groanAt = t + (z.p >= 1 ? 1.6 : 2.4); }
        prompt.classList.toggle('show', inRange() && swingAt < 0);
        prompt.classList.toggle('urgent', z.p >= 1);
      }
      if (after > 0.45 && !logoShown) { logoShown = true; logoBox.classList.add('show'); }
      if (after > 0.45 && !boomed) { boomed = true; play('boom'); }
      if (after > 1.6 && !tapShown) { tapShown = true; tap.classList.add('show'); }
      if (after > 6.5) finish();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
