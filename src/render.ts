// Isometric renderer: the world is seen from above at an angle, like a model railway.
// Flat ground is cached in chunks; walls, roofs, trees, furniture and people are drawn
// every frame back to front, so things in front cover things behind.

import { Game, Zombie } from './game';
import { World, T, O, Building } from './world';
import { hash2 } from './rng';
import { ITEMS } from './items';
import type { Input } from './input';
import { settings, onSettingsChange } from './settings';

const ZOOM = { nah: 1.3, normal: 1, weit: 0.75 };
const NIGHT = { hell: { dark: 0.7, pool: 5.5 }, normal: { dark: 0.9, pool: 4.5 }, dunkel: { dark: 0.97, pool: 3.3 } };

export const TS = 32; // size of one ground texture tile (drawn flat, then skewed)
const TW = 64; // width of a tile diamond in world pixels
const TH = 32; // height of a tile diamond
const WH = 60; // wall height
const CUT = 9; // wall height when cut away (you are inside)
const CH = 12; // tiles per ground chunk
const MAX_CHUNKS = 40;

const WALL_STYLE: Record<string, { fill: string; line: string }> = {
  fachwerk: { fill: '#efe6d2', line: '#4a3222' },
  holz: { fill: '#8a6038', line: '#5a3c21' },
  putz: { fill: '#d9d2c5', line: '#9a9285' },
  ziegel: { fill: '#a9533c', line: '#723224' },
};

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + amt * 255)));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

function inPoly(x: number, y: number, pts: number[][]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** world (tiles) to world pixels */
function isoX(x: number, y: number) { return (x - y) * (TW / 2); }
function isoY(x: number, y: number) { return (x + y) * (TH / 2); }

type Faces = { top: string; left: string; right: string };
function faces(c: string, light = 0): Faces {
  return { top: shade(c, 0.06 + light), left: shade(c, -0.04 + light), right: shade(c, -0.14 + light) };
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  dpr = 1;
  tilePx = 64; // CSS px width of one tile diamond on screen
  camX = 0;
  camY = 0;
  minimap: HTMLCanvasElement;
  showPlayer = true;
  cssW = 0;
  cssH = 0;
  private chunks = new Map<number, { c: HTMLCanvasElement; used: number }>();
  private frame = 0;
  private light: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private visible = new Set<Zombie>();
  private ro: ResizeObserver | null = null;
  private zoom = 1; // CSS px per world px
  private camSX = 0;
  private camSY = 0;
  // per frame
  private insideB = -1;
  private fadeB = new Set<number>();

  constructor(canvas: HTMLCanvasElement, private game: Game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.light = document.createElement('canvas');
    this.lctx = this.light.getContext('2d')!;
    this.minimap = this.buildMinimap();
    game.world.onChange = (i) => this.invalidate(i);
    this.camX = game.player.x;
    this.camY = game.player.y;
    this.resize();
    this.watchSize();
    onSettingsChange(() => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    const w = Math.round(r.width) || window.innerWidth, h = Math.round(r.height) || window.innerHeight;
    this.cssW = w;
    this.cssH = h;
    const bw = Math.round(w * this.dpr), bh = Math.round(h * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.light.width = Math.ceil(w / 2);
    this.light.height = Math.ceil(h / 2);
    // about 7 tile widths across the short side
    const short = Math.min(w, h);
    this.tilePx = Math.max(40, Math.min(120, short / (short < 430 ? 6 : 7.5)));
    this.tilePx *= ZOOM[settings.zoom];
    this.zoom = this.tilePx / TW;
  }

  watchSize() {
    this.ro?.disconnect();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.canvas);
  }
  stopWatching() {
    this.ro?.disconnect();
    this.ro = null;
  }

  /** player position on screen (CSS px) */
  playerScreen() {
    const p = this.game.player;
    return {
      x: (isoX(p.x, p.y) - this.camSX) * this.zoom + this.cssW / 2,
      y: (isoY(p.x, p.y) - 22 - this.camSY) * this.zoom + this.cssH / 2,
    };
  }

  /** the ground point under a screen position (CSS px), in tiles */
  screenToWorld(sx: number, sy: number) {
    const wx = (sx - this.cssW / 2) / this.zoom + this.camSX;
    const wy = (sy - this.cssH / 2) / this.zoom + this.camSY;
    const a = wx / (TW / 2), b = wy / (TH / 2); // a = x - y, b = x + y
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  /** aim angle (world) from the player towards a screen position */
  aimAt(sx: number, sy: number) {
    const p = this.game.player;
    // aim at chest height: shift the mouse down a little
    const w = this.screenToWorld(sx, sy + 18 * this.zoom);
    return Math.atan2(w.y - p.y, w.x - p.x);
  }

  invalidate(i: number) {
    const w = this.game.world;
    const x = i % w.W, y = Math.floor(i / w.W);
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = Math.floor((x + dx) / CH), cy = Math.floor((y + dy) / CH);
      this.chunks.delete(cy * 1000 + cx);
    }
  }

  // ------------------------------------------------------------------ frame

  draw(input: Input, dt: number) {
    const { ctx, game } = this;
    const w = game.world;
    const p = game.player;
    this.frame++;
    const k = 1 - Math.pow(0.0005, dt);
    this.camX += (p.x - this.camX) * k;
    this.camY += (p.y - this.camY) * k;
    const sh = settings.shake ? game.shake * 4 : 0;
    this.camSX = isoX(this.camX, this.camY) + (Math.random() - 0.5) * sh;
    this.camSY = isoY(this.camX, this.camY) - 20 + (Math.random() - 0.5) * sh;

    const W = this.canvas.width, H = this.canvas.height;
    const z = this.zoom * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b4a66';
    ctx.fillRect(0, 0, W, H);
    const ox = W / 2 - this.camSX * z, oy = H / 2 - this.camSY * z;
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.imageSmoothingEnabled = true;

    // visible world rectangle (generous at the bottom for tall things)
    const corners = [[0, -2 * TH], [this.cssW, -2 * TH], [0, this.cssH + 5 * TH], [this.cssW, this.cssH + 5 * TH]].map(([sx, sy]) => {
      const wx = (sx - this.cssW / 2) / this.zoom + this.camSX, wy = (sy - this.cssH / 2) / this.zoom + this.camSY;
      const a = wx / (TW / 2), b = wy / (TH / 2);
      return { x: (a + b) / 2, y: (b - a) / 2 };
    });
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - 1);
    const x1 = Math.min(w.W - 1, Math.ceil(Math.max(...corners.map((c) => c.x))) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - 1);
    const y1 = Math.min(w.H - 1, Math.ceil(Math.max(...corners.map((c) => c.y))) + 1);
    const viewL = this.camSX - this.cssW / 2 / this.zoom - TW, viewRt = this.camSX + this.cssW / 2 / this.zoom + TW;
    const viewT = this.camSY - this.cssH / 2 / this.zoom - TH * 4, viewB = this.camSY + this.cssH / 2 / this.zoom + TH * 6;
    const onScreen = (x: number, y: number) => {
      const sx = isoX(x, y), sy = isoY(x, y);
      return sx > viewL && sx < viewRt && sy > viewT && sy < viewB;
    };

    // ground chunks
    for (let cy = Math.floor(y0 / CH); cy <= Math.floor(y1 / CH); cy++)
      for (let cx = Math.floor(x0 / CH); cx <= Math.floor(x1 / CH); cx++) {
        const sx = isoX(cx * CH, cy * CH), sy = isoY(cx * CH, cy * CH);
        if (sx + CH * TW / 2 < viewL || sx - CH * TW / 2 > viewRt || sy > viewB || sy + CH * TH < viewT) continue;
        const c = this.chunk(cx, cy);
        if (c) ctx.drawImage(c, sx - (CH * TW) / 2 - 1, sy - 1, CH * TW + 2, CH * TH + 2);
      }
    this.evictChunks();

    // flat things on the ground: blood, shells, corpses
    this.groundTransform(ox, oy, z);
    for (const d of game.decals) {
      if (!settings.blood && d.kind === 'blood') continue;
      if (d.x < x0 || d.x > x1 || d.y < y0 || d.y > y1) continue;
      if (d.kind === 'blood') {
        ctx.fillStyle = 'rgba(110,10,10,0.55)';
        ctx.beginPath();
        ctx.ellipse(d.x * TS, d.y * TS, d.r * TS, d.r * TS * 0.7, d.a, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#c9a227';
        ctx.fillRect(d.x * TS - 2, d.y * TS - 1, 4, 2);
      }
    }
    // who can the player see?
    const dark = game.darkness();
    const night = NIGHT[settings.nights];
    const lightR = game.hasLight() ? 9 : night.pool;
    const viewR = dark > 0.6 ? lightR + 1.5 : 30;
    this.visible.clear();
    for (const zb of game.zombies) {
      if (zb.x < x0 || zb.x > x1 || zb.y < y0 || zb.y > y1) continue;
      const d = Math.hypot(zb.x - p.x, zb.y - p.y);
      if (d > viewR) continue;
      if (d < 1.2 || game.los(p.x, p.y, zb.x, zb.y)) this.visible.add(zb);
    }
    for (const zb of game.zombies) if (zb.dead && this.visible.has(zb)) this.drawCorpse(zb);
    // interaction highlight on the floor
    const target = game.over || !this.showPlayer ? null : game.findTarget();
    if (target) {
      ctx.strokeStyle = 'rgba(255,240,170,0.95)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(target.x * TS + 2, target.y * TS + 2, TS - 4, TS - 4);
      ctx.setLineDash([]);
    }
    ctx.setTransform(z, 0, 0, z, ox, oy);

    // which buildings are cut open or see-through?
    this.insideB = this.showPlayer ? game.playerBuilding() : -1;
    this.fadeB.clear();
    if (this.showPlayer) {
      const ps = { x: isoX(p.x, p.y), y: isoY(p.x, p.y) - 20 };
      for (const b of w.buildings) {
        if (b.id === this.insideB) continue;
        if (b.x > x1 + 2 || b.y > y1 + 2 || b.x + b.w < x0 - 2 || b.y + b.h < y0 - 2) continue;
        const front = b.x + b.w + b.y + b.h - 2;
        if (p.x + p.y > front) continue;
        // the building's outline on screen: its footprint pulled up by walls and roof
        const top = WH + Math.min(46, Math.min(b.w, b.h) * 7 + 6) * 0.7;
        const xa = b.x - 0.2, ya = b.y - 0.2, xb = b.x + b.w + 0.2, yb = b.y + b.h + 0.2;
        const hull = [
          [isoX(xa, ya), isoY(xa, ya) - top], [isoX(xb, ya), isoY(xb, ya) - top], [isoX(xb, ya), isoY(xb, ya)],
          [isoX(xb, yb), isoY(xb, yb)], [isoX(xa, yb), isoY(xa, yb)], [isoX(xa, yb), isoY(xa, yb) - top],
        ];
        if (inPoly(ps.x, ps.y, hull) || inPoly(ps.x, ps.y + 18, hull)) this.fadeB.add(b.id);
      }
    }

    // people, sorted into the diagonals they stand on
    const people = new Map<number, (() => void)[]>();
    const addAt = (x: number, y: number, fn: () => void) => {
      const s = Math.floor(x) + Math.floor(y);
      let l = people.get(s);
      if (!l) people.set(s, (l = []));
      l.push(fn);
    };
    for (const zb of game.zombies) if (!zb.dead && this.visible.has(zb)) addAt(zb.x, zb.y, () => this.drawZombie(zb));
    if (this.showPlayer) addAt(p.x, p.y, () => this.drawPlayer());
    for (const i of game.piles) {
      const px = i % w.W, py = Math.floor(i / w.W);
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) addAt(px + 0.5, py + 0.5, () => this.drawPile(px + 0.5, py + 0.5));
    }
    // roofs go after the front-most wall of their building
    const roofs = new Map<number, Building[]>();
    const sMin = x0 + y0, sMax = x1 + y1;
    for (const b of w.buildings) {
      if (b.id === this.insideB) continue;
      if (b.x > x1 + 1 || b.y > y1 + 1 || b.x + b.w < x0 - 1 || b.y + b.h < y0 - 1) continue;
      const s = Math.min(sMax, b.x + b.w - 1 + b.y + b.h - 1);
      let l = roofs.get(s);
      if (!l) roofs.set(s, (l = []));
      l.push(b);
    }

    // back to front, one diagonal at a time
    for (let s = sMin; s <= sMax; s++) {
      const xa = Math.max(x0, s - y1), xb = Math.min(x1, s - y0);
      for (let x = xa; x <= xb; x++) {
        const y = s - x;
        const o = w.obj[w.idx(x, y)];
        if (o !== O.NONE && onScreen(x + 0.5, y + 0.5)) this.drawObject(w, x, y, o);
      }
      const ppl = people.get(s);
      if (ppl) for (const fn of ppl) fn();
      const rf = roofs.get(s);
      if (rf) for (const b of rf) this.drawRoof(b);
    }

    // a faint ghost of the player on top, so trees and walls never hide you completely
    if (this.showPlayer && !game.over) {
      ctx.globalAlpha = 0.3;
      this.drawPlayer();
      ctx.globalAlpha = 1;
    }

    // shots
    ctx.lineCap = 'round';
    for (const t of game.tracers) {
      ctx.strokeStyle = `rgba(255,230,150,${Math.min(1, t.t * 14)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(isoX(t.x0, t.y0), isoY(t.x0, t.y0) - 26);
      ctx.lineTo(isoX(t.x1, t.y1), isoY(t.x1, t.y1) - 26);
      ctx.stroke();
      t.t -= dt;
    }
    game.tracers = game.tracers.filter((t) => t.t > 0);

    if (dark > 0.02) this.drawLight(dark, lightR);

    // screen-space overlays
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (p.hurtT > 0 || p.hp < 30) {
      const a = Math.max(p.hurtT * 1.4, p.hp < 30 ? 0.25 + Math.sin(this.frame * 0.1) * 0.1 : 0);
      const cw = this.cssW, chh = this.cssH;
      const g = ctx.createRadialGradient(cw / 2, chh / 2, Math.min(cw, chh) * 0.3, cw / 2, chh / 2, Math.max(cw, chh) * 0.7);
      g.addColorStop(0, 'rgba(120,0,0,0)');
      g.addColorStop(1, `rgba(140,0,0,${Math.min(0.7, a)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, chh);
    }
    if (input.joy) {
      const j = input.joy;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(j.ox, j.oy, input.joyRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      const dx = j.x - j.ox, dy = j.y - j.oy, d = Math.hypot(dx, dy), m = Math.min(d, input.joyRadius);
      ctx.arc(j.ox + (d ? (dx / d) * m : 0), j.oy + (d ? (dy / d) * m : 0), 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** draw on the ground with the old flat 32px-per-tile coordinates */
  private groundTransform(ox: number, oy: number, z: number) {
    const k = z / TS;
    this.ctx.setTransform((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k, ox, oy);
  }

  private drawLight(dark: number, lightR: number) {
    const { lctx, light, game } = this;
    const p = game.player;
    const s = 0.5;
    const lw = light.width, lh = light.height;
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lw, lh);
    const night = NIGHT[settings.nights];
    lctx.fillStyle = `rgba(4,6,18,${night.dark * dark})`;
    lctx.fillRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'destination-out';
    const ps = this.playerScreen();
    const px = ps.x * s, py = (ps.y + 16 * this.zoom) * s;
    const tile = this.tilePx * 0.75 * s;
    const r = night.pool * tile;
    // the light pool is a flat ellipse on the ground
    lctx.save();
    lctx.translate(px, py);
    lctx.scale(1, 0.6);
    let g = lctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g;
    lctx.beginPath();
    lctx.arc(0, 0, r, 0, Math.PI * 2);
    lctx.fill();
    if (game.hasLight()) {
      const R = lightR * tile;
      // world angle to screen angle
      const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
      const sang = Math.atan2(((ca + sa) / 2) / 0.6, ca - sa);
      g = lctx.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.moveTo(0, 0);
      lctx.arc(0, 0, R, sang - 0.5, sang + 0.5);
      lctx.closePath();
      lctx.fill();
    }
    lctx.restore();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(light, 0, 0, this.canvas.width, this.canvas.height);
  }

  // ------------------------------------------------------------------ ground chunks

  private chunk(cx: number, cy: number): HTMLCanvasElement | null {
    const w = this.game.world;
    if (cx < 0 || cy < 0 || cx * CH >= w.W || cy * CH >= w.H) return null;
    const key = cy * 1000 + cx;
    let ch = this.chunks.get(key);
    if (!ch) {
      const c = document.createElement('canvas');
      c.width = CH * TW;
      c.height = CH * TH;
      const g = c.getContext('2d')!;
      const k = 1 / TS;
      for (let y = 0; y < CH; y++)
        for (let x = 0; x < CH; x++) {
          const wx = cx * CH + x, wy = cy * CH + y;
          if (!w.inside(wx, wy)) continue;
          // map the flat 32x32 tile onto its diamond
          g.setTransform((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k, (CH * TW) / 2 + (x - y) * (TW / 2), (x + y) * (TH / 2));
          this.drawGround(g, w, wx, wy);
          this.drawFlat(g, w, wx, wy);
        }
      ch = { c, used: this.frame };
      this.chunks.set(key, ch);
    }
    ch.used = this.frame;
    return ch.c;
  }

  private evictChunks() {
    if (this.chunks.size <= MAX_CHUNKS) return;
    const list = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let k = 0; k < list.length - MAX_CHUNKS; k++) this.chunks.delete(list[k][0]);
  }

  /** flat details painted into the ground: rugs under beds, door sills, broken door splinters */
  private drawFlat(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const i = w.idx(x, y);
    const o = w.obj[i];
    if (o === O.DOOR_OPEN && w.doorBroken(i)) {
      g.fillStyle = '#5a391d';
      g.fillRect(4, 6, 8, 3); g.fillRect(18, 22, 9, 3); g.fillRect(10, 16, 3, 7);
    }
    if (o === O.BED) {
      g.fillStyle = 'rgba(120,40,40,0.35)';
      g.fillRect(-2, -2, TS + 4, TS + 4);
    }
  }

  private drawGround(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const t = w.terrain[w.idx(x, y)];
    const h = hash2(x, y, w.seed);
    const h2 = hash2(x + 17, y - 3, w.seed);
    switch (t) {
      case T.DEEP:
        g.fillStyle = shade('#1d5272', (h - 0.5) * 0.03);
        g.fillRect(0, 0, TS, TS);
        if (h < 0.15) { g.strokeStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(6, 16); g.quadraticCurveTo(12, 12, 18, 16); g.stroke(); }
        break;
      case T.SHALLOW:
        g.fillStyle = shade('#3a87a3', (h - 0.5) * 0.04);
        g.fillRect(0, 0, TS, TS);
        if (h < 0.25) { g.strokeStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(8, 20); g.quadraticCurveTo(14, 16, 22, 20); g.stroke(); }
        break;
      case T.SAND:
        g.fillStyle = shade('#d6c38c', (h - 0.5) * 0.05);
        g.fillRect(0, 0, TS, TS);
        g.fillStyle = 'rgba(120,100,60,0.25)';
        for (let k = 0; k < 4; k++) g.fillRect(hash2(x, y, k) * TS, hash2(y, x, k) * TS, 1.5, 1.5);
        break;
      case T.GRASS:
      case T.FOREST: {
        const base = t === T.FOREST ? '#46692f' : '#557e3b';
        g.fillStyle = shade(base, (h - 0.5) * 0.025);
        g.fillRect(0, 0, TS, TS);
        g.strokeStyle = t === T.FOREST ? 'rgba(30,55,20,0.5)' : 'rgba(110,160,70,0.45)';
        g.lineWidth = 1;
        for (let k = 0; k < 5; k++) {
          const gx = hash2(x * 3 + k, y, w.seed) * TS, gy = hash2(x, y * 3 + k, w.seed) * TS;
          g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + 1, gy - 4); g.stroke();
        }
        if (t === T.GRASS && h2 < 0.04) {
          // wild flowers
          g.fillStyle = h < 0.5 ? '#f2e36b' : '#e98bb3';
          for (let k = 0; k < 3; k++) g.fillRect(hash2(x, k, 9) * 26 + 3, hash2(k, y, 9) * 26 + 3, 3, 3);
        }
        break;
      }
      case T.DIRT:
        g.fillStyle = shade('#8b6d47', (h - 0.5) * 0.05);
        g.fillRect(0, 0, TS, TS);
        g.fillStyle = 'rgba(60,40,20,0.35)';
        for (let k = 0; k < 5; k++) g.fillRect(hash2(x, y, k + 3) * TS, hash2(y, x, k + 3) * TS, 2, 2);
        break;
      case T.ROAD:
        g.fillStyle = shade('#4c4e53', (h - 0.5) * 0.04);
        g.fillRect(0, 0, TS, TS);
        if (h < 0.12) {
          g.strokeStyle = 'rgba(20,20,20,0.5)';
          g.beginPath(); g.moveTo(h * 200 % 30, 4); g.lineTo(14, 18); g.lineTo(22, 30); g.stroke();
        }
        break;
      case T.COBBLE:
        g.fillStyle = '#7f776b';
        g.fillRect(0, 0, TS, TS);
        g.fillStyle = '#958c7e';
        for (let yy = 0; yy < 4; yy++)
          for (let xx = 0; xx < 4; xx++) {
            const off = yy % 2 ? 4 : 0;
            g.fillRect(xx * 8 + off + 0.5, yy * 8 + 0.5, 6.5, 6.5);
          }
        break;
      case T.WOOD: {
        g.fillStyle = shade('#8d6a45', (h - 0.5) * 0.04);
        g.fillRect(0, 0, TS, TS);
        g.strokeStyle = 'rgba(60,40,20,0.45)';
        g.lineWidth = 1;
        for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(0, k * 8 + 0.5); g.lineTo(TS, k * 8 + 0.5); g.stroke(); }
        const sx = Math.floor(h * 4) * 8;
        g.beginPath(); g.moveTo(sx + 0.5, 0); g.lineTo(sx + 0.5, 8); g.moveTo((sx + 16) % 32 + 0.5, 16); g.lineTo((sx + 16) % 32 + 0.5, 24); g.stroke();
        break;
      }
      case T.TILE:
        g.fillStyle = (x + y) % 2 ? '#bdb6a8' : '#aaa395';
        g.fillRect(0, 0, TS, TS);
        break;
      case T.FIELD:
        g.fillStyle = '#6e5534';
        g.fillRect(0, 0, TS, TS);
        g.strokeStyle = '#7f9a3a';
        g.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          g.beginPath(); g.moveTo(2, k * 8 + 4); g.lineTo(TS - 2, k * 8 + 4); g.setLineDash([3, 3]); g.stroke();
        }
        g.setLineDash([]);
        break;
    }
  }

  // ------------------------------------------------------------------ 3D helpers

  /** a box from (x0,y0) to (x1,y1) on the ground, from height z0 to z1 */
  private box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, f: Faces, deco?: (face: 'left' | 'right' | 'top', pts: number[][]) => void) {
    const { ctx } = this;
    const P = (x: number, y: number, zz: number) => [isoX(x, y), isoY(x, y) - zz];
    const poly = (pts: number[][], fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      ctx.fill();
    };
    const left = [P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)];
    const right = [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)];
    const top = [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)];
    poly(left, f.left);
    if (deco) deco('left', left);
    poly(right, f.right);
    if (deco) deco('right', right);
    poly(top, f.top);
    if (deco) deco('top', top);
  }

  private shadowAt(x: number, y: number, rx: number, ry: number, a = 0.28) {
    const { ctx } = this;
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.beginPath();
    ctx.ellipse(isoX(x, y), isoY(x, y), rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private wallLike(w: World, x: number, y: number) {
    const o = w.o(x, y);
    if (o === O.WALL || o === O.WINDOW || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN || o === O.DOOR) return true;
    if (o === O.DOOR_OPEN && w.bid[w.idx(x, y)] >= 0) {
      const b = w.buildings[w.bid[w.idx(x, y)]];
      if (x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1) return true;
      const ow = (xx: number, yy: number) => w.o(xx, yy) === O.WALL;
      return (ow(x - 1, y) && ow(x + 1, y)) || (ow(x, y - 1) && ow(x, y + 1));
    }
    return false;
  }

  /** decorate a wall face according to the house style */
  private wallDeco(style: string, line: string, h: number) {
    const { ctx } = this;
    return (face: 'left' | 'right' | 'top', pts: number[][]) => {
      if (face === 'top' || h < 20) return;
      // pts: bottom-a, bottom-b, top-b, top-a
      const [a, b, , ta] = pts;
      const lerp = (p: number[], q: number[], t: number) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      ctx.strokeStyle = line;
      if (style === 'fachwerk') {
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        ctx.moveTo(ta[0], ta[1]); ctx.lineTo(ta[0] + (b[0] - a[0]), ta[1] + (b[1] - a[1]));
        ctx.moveTo(a[0], a[1]); ctx.lineTo(ta[0], ta[1]);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(ta[0] + (b[0] - a[0]), ta[1] + (b[1] - a[1]));
        ctx.stroke();
      } else if (style === 'holz' || style === 'ziegel') {
        ctx.lineWidth = style === 'holz' ? 1.2 : 0.8;
        if (style === 'ziegel') ctx.strokeStyle = 'rgba(230,210,190,0.45)';
        const n = style === 'holz' ? 6 : 9;
        ctx.beginPath();
        for (let k = 1; k < n; k++) {
          const p0 = lerp(a, ta, k / n), p1 = [p0[0] + (b[0] - a[0]), p0[1] + (b[1] - a[1])];
          ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]);
        }
        ctx.stroke();
      }
    };
  }

  // ------------------------------------------------------------------ objects with height

  private drawObject(w: World, x: number, y: number, o: number) {
    const { ctx } = this;
    const i = w.idx(x, y);
    const bidx = w.bid[i];
    const b = bidx >= 0 ? w.buildings[bidx] : null;
    const cut = b !== null && b.id === this.insideB;
    const fade = b !== null && this.fadeB.has(b.id);
    if (fade) ctx.globalAlpha = 0.28;
    // walls in front of the player fade as well, so you never lose sight of yourself
    const p = this.game.player;
    if (!fade && this.showPlayer && (o === O.WALL || o === O.WINDOW || o === O.DOOR || o === O.TREE)) {
      const ds = x + y - (Math.floor(p.x) + Math.floor(p.y));
      const dd = Math.abs((x - y) - (p.x - p.y));
      if (ds >= 1 && ds <= (o === O.TREE ? 3 : 2) && dd < 1.6) ctx.globalAlpha = 0.35;
    }
    switch (o) {
      case O.WALL:
      case O.WINDOW:
      case O.WINDOW_BROKEN:
      case O.WINDOW_OPEN:
      case O.DOOR:
      case O.DOOR_OPEN:
        this.drawWallTile(w, x, y, o, b, cut);
        break;
      case O.TREE: this.drawTree(w, x, y); break;
      case O.BUSH: {
        const h = hash2(x, y, w.seed + 5);
        const cx = isoX(x + 0.5, y + 0.5), cy = isoY(x + 0.5, y + 0.5);
        this.shadowAt(x + 0.5, y + 0.5, 16, 8);
        ctx.fillStyle = shade('#3e7032', (h - 0.5) * 0.1);
        ctx.beginPath(); ctx.arc(cx - 7, cy - 10, 10, 0, Math.PI * 2); ctx.arc(cx + 7, cy - 11, 11, 0, Math.PI * 2); ctx.arc(cx, cy - 18, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = shade('#4f8a40', (h - 0.5) * 0.1);
        ctx.beginPath(); ctx.arc(cx - 2, cy - 20, 6, 0, Math.PI * 2); ctx.fill();
        if (h < 0.3) { ctx.fillStyle = '#c0353d'; ctx.fillRect(cx + 4, cy - 16, 3, 3); ctx.fillRect(cx - 8, cy - 9, 3, 3); }
        break;
      }
      case O.FENCE: {
        const f = (xx: number, yy: number) => w.o(xx, yy) === O.FENCE;
        const wood = faces('#8a6a43');
        if (f(x, y - 1)) this.box(x + 0.46, y, x + 0.54, y + 0.5, 6, 14, wood);
        if (f(x - 1, y)) this.box(x, y + 0.46, x + 0.5, y + 0.54, 6, 14, wood);
        this.box(x + 0.42, y + 0.42, x + 0.58, y + 0.58, 0, 20, faces('#6a4e2c'));
        if (f(x + 1, y)) this.box(x + 0.5, y + 0.46, x + 1, y + 0.54, 6, 14, wood);
        if (f(x, y + 1)) this.box(x + 0.46, y + 0.5, x + 0.54, y + 1, 6, 14, wood);
        break;
      }
      case O.CAR: this.drawCar(w, x, y); break;
      case O.WELL: {
        const stone = faces('#8c857a');
        this.shadowAt(x + 0.5, y + 0.5, 26, 13);
        this.box(x + 0.12, y + 0.12, x + 0.88, y + 0.88, 0, 14, stone);
        // water inside
        ctx.fillStyle = '#1e4a63';
        ctx.beginPath();
        const P = (xx: number, yy: number) => [isoX(xx, yy), isoY(xx, yy) - 14];
        for (const [xx, yy] of [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]) { const q = P(x + xx, y + yy); ctx.lineTo(q[0], q[1]); }
        ctx.fill();
        const wood = faces('#5e4527');
        this.box(x + 0.15, y + 0.45, x + 0.25, y + 0.55, 14, 44, wood);
        this.box(x + 0.75, y + 0.45, x + 0.85, y + 0.55, 14, 44, wood);
        this.box(x + 0.1, y + 0.3, x + 0.9, y + 0.7, 44, 50, faces('#7a3a2c'));
        break;
      }
      case O.CROSS: {
        const wood = faces('#5e4527');
        this.shadowAt(x + 0.5, y + 0.5, 10, 5);
        this.box(x + 0.45, y + 0.45, x + 0.55, y + 0.55, 0, 52, wood);
        this.box(x + 0.25, y + 0.46, x + 0.75, y + 0.54, 34, 40, wood);
        this.box(x + 0.35, y + 0.35, x + 0.65, y + 0.65, 52, 55, faces('#3f3f3f'));
        ctx.fillStyle = '#e04a4a';
        ctx.fillRect(isoX(x + 0.5, y + 0.6) - 2, isoY(x + 0.5, y + 0.6) - 6, 4, 4);
        break;
      }
      case O.BED: {
        const blankets = ['#7a2f3a', '#2f4f7a', '#3f6b3a', '#8a6a2f'];
        const h = hash2(x, y, w.seed + 5);
        this.box(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 0, 12, faces('#5a3c22'));
        this.box(x + 0.12, y + 0.35, x + 0.88, y + 0.88, 12, 16, faces(blankets[Math.floor(h * 4)]));
        this.box(x + 0.15, y + 0.12, x + 0.85, y + 0.32, 12, 18, faces('#eeeeee'));
        break;
      }
      case O.TABLE:
        this.box(x + 0.12, y + 0.12, x + 0.2, y + 0.2, 0, 16, faces('#5a3c22'));
        this.box(x + 0.8, y + 0.12, x + 0.88, y + 0.2, 0, 16, faces('#5a3c22'));
        this.box(x + 0.12, y + 0.8, x + 0.2, y + 0.88, 0, 16, faces('#5a3c22'));
        this.box(x + 0.8, y + 0.8, x + 0.88, y + 0.88, 0, 16, faces('#5a3c22'));
        this.box(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 16, 20, faces('#7a5532'));
        break;
      case O.CONTAINER: this.drawContainer(w, x, y); break;
    }
    ctx.globalAlpha = 1;
  }

  private drawWallTile(w: World, x: number, y: number, o: number, b: Building | null, cut: boolean) {
    const st = WALL_STYLE[b?.style ?? 'putz'];
    const f = faces(st.fill);
    const H = cut ? CUT : WH;
    const deco = cut ? undefined : this.wallDeco(b?.style ?? 'putz', st.line, H);
    const L = this.wallLike(w, x - 1, y), R = this.wallLike(w, x + 1, y), U = this.wallLike(w, x, y - 1), D = this.wallLike(w, x, y + 1);
    const t0 = 0.36, t1 = 0.64;
    const i = w.idx(x, y);
    const planks = w.planks.get(i) ?? 0;
    if (o === O.WALL) {
      if (U) this.box(x + t0, y, x + t1, y + t0, 0, H, f, deco);
      if (L) this.box(x, y + t0, x + t0, y + t1, 0, H, f, deco);
      this.box(x + t0, y + t0, x + t1, y + t1, 0, H, f, deco);
      if (R) this.box(x + t1, y + t0, x + 1, y + t1, 0, H, f, deco);
      if (D) this.box(x + t0, y + t1, x + t1, y + 1, 0, H, f, deco);
      return;
    }
    // openings: the wall runs along x (horiz) or along y
    const horiz = L || R || !(U || D);
    const seg = (a0: number, a1: number, z0: number, z1: number, ff: Faces = f, dd = deco) =>
      horiz ? this.box(x + a0, y + t0, x + a1, y + t1, z0, z1, ff, dd) : this.box(x + t0, y + a0, x + t1, y + a1, z0, z1, ff, dd);
    const thin = (a0: number, a1: number, z0: number, z1: number, ff: Faces, c0 = 0.46, c1 = 0.54) =>
      horiz ? this.box(x + a0, y + c0, x + a1, y + c1, z0, z1, ff) : this.box(x + c0, y + a0, x + c1, y + a1, z0, z1, ff);
    const glass: Faces = { top: 'rgba(190,225,240,0.7)', left: 'rgba(160,205,225,0.55)', right: 'rgba(140,190,215,0.55)' };
    const wood = faces('#6b4423');

    if (o === O.WINDOW || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN) {
      if (cut) {
        seg(0, 1, 0, H);
        thin(0.1, 0.9, H, H + 2, glass);
      } else {
        seg(0, 1, 0, 22);
        if (o === O.WINDOW) thin(0.08, 0.92, 22, 46, glass);
        if (o === O.WINDOW_OPEN) thin(0.08, 0.2, 22, 46, glass, 0.3, 0.7);
        if (o === O.WINDOW_BROKEN) {
          thin(0.08, 0.3, 22, 30, glass);
          thin(0.7, 0.92, 22, 34, glass);
        }
        seg(0, 0.08, 22, 46);
        seg(0.92, 1, 22, 46);
        seg(0, 1, 46, H);
      }
    } else {
      // door
      const broken = w.doorBroken(i);
      if (cut) {
        seg(0, 0.1, 0, H);
        seg(0.9, 1, 0, H);
        if (o === O.DOOR) thin(0.1, 0.9, 0, H, wood);
      } else {
        seg(0, 0.1, 0, H);
        if (o === O.DOOR) {
          thin(0.1, 0.9, 0, 46, wood, 0.44, 0.56);
          // door handle
          const hx = horiz ? x + 0.78 : x + 0.56, hy = horiz ? y + 0.56 : y + 0.78;
          this.ctx.fillStyle = '#d8b35a';
          this.ctx.fillRect(isoX(hx, hy) - 1.5, isoY(hx, hy) - 24, 3, 3);
        } else if (!broken) {
          // open leaf swung into the room
          if (horiz) this.box(x + 0.1, y + 0.56, x + 0.18, y + 1.25, 0, 46, wood);
          else this.box(x + 0.56, y + 0.1, x + 1.25, y + 0.18, 0, 46, wood);
        }
        seg(0.9, 1, 0, H);
        seg(0.1, 0.9, 46, H);
      }
    }
    // barricade boards across the front
    if (planks > 0) {
      const board = faces('#b88c58');
      for (let k = 0; k < planks; k++) {
        const zc = cut ? CUT + 2 + k * 2 : 10 + k * 10;
        if (horiz) this.box(x - 0.05, y + t1, x + 1.05, y + t1 + 0.06, zc, zc + 6, board);
        else this.box(x + t1, y - 0.05, x + t1 + 0.06, y + 1.05, zc, zc + 6, board);
      }
    }
  }

  private drawTree(w: World, x: number, y: number) {
    const { ctx } = this;
    const h = hash2(x, y, w.seed + 5);
    const pine = hash2(x, y, w.seed + 11) < 0.45;
    const cx = isoX(x + 0.5, y + 0.5), cy = isoY(x + 0.5, y + 0.5);
    const tall = 0.85 + h * 0.35;
    this.shadowAt(x + 0.7, y + 0.7, 30, 14, 0.22);
    this.box(x + 0.44, y + 0.44, x + 0.56, y + 0.56, 0, 34 * tall, faces('#5a3d22'));
    if (pine) {
      for (let k = 0; k < 4; k++) {
        const base = cy - 20 * tall - k * 16 * tall, half = (30 - k * 6) * tall;
        ctx.fillStyle = shade('#2f5a32', (k % 2 ? 0.03 : -0.02) + (h - 0.5) * 0.05);
        ctx.beginPath();
        ctx.moveTo(cx - half, base);
        ctx.lineTo(cx, base - 30 * tall);
        ctx.lineTo(cx + half, base);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.beginPath();
        ctx.moveTo(cx, base - 30 * tall);
        ctx.lineTo(cx + half, base);
        ctx.lineTo(cx, base);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const top = cy - 62 * tall;
      const blob = (dx: number, dy: number, r: number, c: string) => {
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.arc(cx + dx, top + dy, r, 0, Math.PI * 2); ctx.fill();
      };
      const base = shade('#3f7a35', (h - 0.5) * 0.08);
      blob(-14, 10, 20 * tall, shade('#2f6328', (h - 0.5) * 0.08));
      blob(14, 12, 19 * tall, shade('#2f6328', (h - 0.5) * 0.08));
      blob(0, 0, 25 * tall, base);
      blob(-8, -10, 15 * tall, shade('#4f8d40', (h - 0.5) * 0.08));
      blob(9, -4, 11 * tall, shade('#5a9a48', (h - 0.5) * 0.08));
    }
  }

  private drawCar(w: World, x: number, y: number) {
    const h = hash2(x, y, w.seed + 5);
    const colors = ['#8a2d24', '#3d5a80', '#c9c1a8', '#4a6b3a', '#6b6b6b', '#d1a13a'];
    const c = colors[Math.floor(h * colors.length)];
    const along = w.t(x - 1, y) === w.t(x, y) && w.t(x + 1, y) === w.t(x, y);
    this.shadowAt(x + 0.55, y + 0.55, 40, 20, 0.3);
    const tyre = faces('#202020');
    if (along) {
      this.box(x - 0.15, y + 0.2, x + 0.05, y + 0.32, 0, 9, tyre);
      this.box(x + 0.95, y + 0.2, x + 1.15, y + 0.32, 0, 9, tyre);
      this.box(x - 0.25, y + 0.25, x + 1.25, y + 0.8, 6, 20, faces(c));
      this.box(x + 0.1, y + 0.3, x + 0.8, y + 0.75, 20, 32, { top: shade(c, 0.1), left: '#2a3a44', right: '#22303a' });
      this.box(x - 0.15, y + 0.68, x + 0.05, y + 0.8, 0, 9, tyre);
      this.box(x + 0.95, y + 0.68, x + 1.15, y + 0.8, 0, 9, tyre);
    } else {
      this.box(x + 0.2, y - 0.15, x + 0.32, y + 0.05, 0, 9, tyre);
      this.box(x + 0.2, y + 0.95, x + 0.32, y + 1.15, 0, 9, tyre);
      this.box(x + 0.25, y - 0.25, x + 0.8, y + 1.25, 6, 20, faces(c));
      this.box(x + 0.3, y + 0.1, x + 0.75, y + 0.8, 20, 32, { top: shade(c, 0.1), left: '#2a3a44', right: '#22303a' });
      this.box(x + 0.68, y - 0.15, x + 0.8, y + 0.05, 0, 9, tyre);
      this.box(x + 0.68, y + 0.95, x + 0.8, y + 1.15, 0, 9, tyre);
    }
    // rust
    this.ctx.fillStyle = 'rgba(90,45,20,0.55)';
    this.ctx.fillRect(isoX(x + 0.5, y + 0.6) - 6, isoY(x + 0.5, y + 0.6) - 16, 9, 5);
  }

  private drawContainer(w: World, x: number, y: number) {
    const c = w.containers.get(w.idx(x, y));
    if (!c) return;
    const { ctx } = this;
    const B = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, col: string) => this.box(x + x0, y + y0, x + x1, y + y1, z0, z1, faces(col));
    this.shadowAt(x + 0.55, y + 0.55, 22, 11, 0.2);
    switch (c.type) {
      case 'kuehlschrank':
        B(0.18, 0.18, 0.82, 0.82, 0, 46, '#e8ecef');
        ctx.strokeStyle = '#a9b1b8'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(isoX(x + 0.18, y + 0.82), isoY(x + 0.18, y + 0.82) - 30); ctx.lineTo(isoX(x + 0.82, y + 0.82), isoY(x + 0.82, y + 0.82) - 30); ctx.stroke();
        break;
      case 'schrank':
        B(0.12, 0.15, 0.88, 0.85, 0, 38, '#8a5f37');
        break;
      case 'kommode':
        B(0.12, 0.2, 0.88, 0.8, 0, 22, '#6e4a2c');
        break;
      case 'regal_essen':
      case 'regal_medizin': {
        const goods = c.type === 'regal_essen' ? ['#d94c3a', '#e8c547', '#4a8f3a', '#3a6fd9', '#e88a3a'] : ['#ffffff', '#3ac0d9', '#d94c3a'];
        const filled = c.items === null || c.items.length > 0;
        B(0.1, 0.25, 0.9, 0.75, 0, 4, '#8a8a8a');
        for (let k = 0; k < 3; k++) {
          B(0.1, 0.25, 0.9, 0.75, 4 + k * 13, 6 + k * 13, '#a0a0a0');
          if (filled) for (let g = 0; g < 4; g++) B(0.15 + g * 0.18, 0.35, 0.27 + g * 0.18, 0.65, 6 + k * 13, 14 + k * 13, goods[(x + y + g + k) % goods.length]);
        }
        B(0.1, 0.25, 0.9, 0.75, 43, 45, '#a0a0a0');
        break;
      }
      case 'waffenschrank':
        B(0.15, 0.2, 0.85, 0.8, 0, 44, '#3d4246');
        break;
      case 'werkbank':
        B(0.1, 0.15, 0.18, 0.85, 0, 20, '#6b4f30');
        B(0.82, 0.15, 0.9, 0.85, 0, 20, '#6b4f30');
        B(0.05, 0.1, 0.95, 0.9, 20, 24, '#8c6a42');
        B(0.2, 0.3, 0.45, 0.45, 24, 28, '#555555');
        B(0.6, 0.5, 0.8, 0.65, 24, 30, '#a33333');
        break;
      case 'kiste':
        B(0.18, 0.18, 0.82, 0.82, 0, 18, '#a57d4d');
        break;
      case 'theke':
        B(0.05, 0.2, 0.95, 0.8, 0, 26, '#6e4a2c');
        B(0.3, 0.35, 0.55, 0.6, 26, 32, '#8a8f94');
        break;
      case 'altar':
        B(0.15, 0.25, 0.85, 0.75, 0, 22, '#e8e0cc');
        B(0.47, 0.47, 0.53, 0.53, 22, 46, '#c9a227');
        B(0.35, 0.47, 0.65, 0.53, 34, 38, '#c9a227');
        break;
      default:
        B(0.2, 0.2, 0.8, 0.8, 0, 20, '#888888');
    }
  }

  private drawPile(x: number, y: number) {
    const { ctx } = this;
    const cx = isoX(x, y), cy = isoY(x, y);
    this.shadowAt(x, y, 12, 6);
    ctx.fillStyle = '#c9b48a';
    ctx.beginPath(); ctx.ellipse(cx, cy - 8, 10, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a7650';
    ctx.fillRect(cx - 3, cy - 20, 6, 5);
    const pulse = 0.5 + Math.sin(this.frame * 0.08) * 0.5;
    ctx.strokeStyle = `rgba(255,240,170,${0.3 + pulse * 0.4})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(cx, cy, 16, 8, 0, 0, Math.PI * 2); ctx.stroke();
  }

  // ------------------------------------------------------------------ roofs

  private drawRoof(b: Building) {
    const { ctx } = this;
    const fade = this.fadeB.has(b.id);
    if (fade) ctx.globalAlpha = 0.25;
    const e = 0.18; // eaves
    const x0 = b.x - e, y0 = b.y - e, x1 = b.x + b.w + e, y1 = b.y + b.h + e;
    const base = WH - 2;
    const rise = Math.min(46, Math.min(b.w, b.h) * 7 + 6);
    const P = (x: number, y: number, z: number) => [isoX(x, y), isoY(x, y) - z];
    const poly = (pts: number[][], fill: string, stroke?: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
    };
    const lines = (a: number[], bb: number[], c: number[], d: number[], n: number, col: string) => {
      // n lines parallel to a-b, between edge a-b and edge d-c
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 1; k < n; k++) {
        const t = k / n;
        ctx.moveTo(a[0] + (d[0] - a[0]) * t, a[1] + (d[1] - a[1]) * t);
        ctx.lineTo(bb[0] + (c[0] - bb[0]) * t, bb[1] + (c[1] - bb[1]) * t);
      }
      ctx.stroke();
    };
    const wall = WALL_STYLE[b.style];
    const dark = shade(b.roof, -0.22);
    if (b.w >= b.h) {
      // ridge runs along x
      const ym = (y0 + y1) / 2, zr = base + rise;
      const back = [P(x0, y0, base), P(x1, y0, base), P(x1, ym, zr), P(x0, ym, zr)];
      const front = [P(x0, ym, zr), P(x1, ym, zr), P(x1, y1, base), P(x0, y1, base)];
      const gable = [P(b.x + b.w, b.y, base), P(b.x + b.w, b.y + b.h, base), P(b.x + b.w, ym, zr - 3)];
      poly(back, shade(b.roof, 0.1), dark);
      lines(back[0], back[1], back[2], back[3], Math.max(3, b.h), 'rgba(0,0,0,0.15)');
      poly(gable, shade(wall.fill, -0.12));
      poly(front, shade(b.roof, -0.04), dark);
      lines(front[3], front[2], front[1], front[0], Math.max(3, b.h), 'rgba(0,0,0,0.18)');
      ctx.strokeStyle = shade(b.roof, -0.3); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(front[0][0], front[0][1]); ctx.lineTo(front[1][0], front[1][1]); ctx.stroke();
    } else {
      // ridge runs along y
      const xm = (x0 + x1) / 2, zr = base + rise;
      const back = [P(x0, y0, base), P(xm, y0, zr), P(xm, y1, zr), P(x0, y1, base)];
      const front = [P(xm, y0, zr), P(x1, y0, base), P(x1, y1, base), P(xm, y1, zr)];
      const gable = [P(b.x, b.y + b.h, base), P(b.x + b.w, b.y + b.h, base), P(xm, b.y + b.h, zr - 3)];
      poly(back, shade(b.roof, 0.04), dark);
      lines(back[0], back[3], back[2], back[1], Math.max(3, b.w), 'rgba(0,0,0,0.15)');
      poly(gable, shade(wall.fill, -0.05));
      poly(front, shade(b.roof, -0.12), dark);
      lines(front[1], front[2], front[3], front[0], Math.max(3, b.w), 'rgba(0,0,0,0.18)');
      ctx.strokeStyle = shade(b.roof, -0.3); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(front[0][0], front[0][1]); ctx.lineTo(front[3][0], front[3][1]); ctx.stroke();
    }
    // chimney
    if (b.kind === 'haus' || b.kind === 'gasthaus') {
      const hx = b.x + b.w * (0.25 + hash2(b.x, b.y, 3) * 0.5), hy = b.y + b.h * 0.35;
      this.box(hx - 0.2, hy - 0.2, hx + 0.2, hy + 0.2, base + rise * 0.6, base + rise + 14, faces('#7a3a2c'));
    }
    if (b.kind === 'kirche') this.drawSteeple(b, base + rise);
    if (b.label) {
      const cx = isoX(b.x + b.w / 2, b.y + b.h / 2), cy = isoY(b.x + b.w / 2, b.y + b.h / 2) - base - rise - (b.kind === 'kirche' ? 70 : 16);
      this.drawSign(b.label, cx, cy);
    }
    ctx.globalAlpha = 1;
  }

  private drawSteeple(b: Building, top: number) {
    const { ctx } = this;
    const cx = b.x + b.w / 2, cy = b.y + Math.min(2.5, b.h / 3);
    const tw = 0.9;
    const wall = WALL_STYLE[b.style].fill;
    this.box(cx - tw, cy - tw, cx + tw, cy + tw, top - 30, top + 34, faces(wall));
    const sx = isoX(cx, cy), sy = isoY(cx, cy) - top - 34;
    if (b.dome === 'zwiebel') {
      // onion dome
      const g = ctx.createRadialGradient(sx - 8, sy - 26, 3, sx, sy - 18, 32);
      g.addColorStop(0, '#fff3b0');
      g.addColorStop(0.45, '#d9a925');
      g.addColorStop(1, '#7a560c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx - 26, sy);
      ctx.bezierCurveTo(sx - 34, sy - 26, sx - 10, sy - 34, sx, sy - 56);
      ctx.bezierCurveTo(sx + 10, sy - 34, sx + 34, sy - 26, sx + 26, sy);
      ctx.closePath();
      ctx.fill();
      // Orthodox cross
      ctx.strokeStyle = '#f5e6a0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 56); ctx.lineTo(sx, sy - 82);
      ctx.moveTo(sx - 7, sy - 74); ctx.lineTo(sx + 7, sy - 74);
      ctx.moveTo(sx - 5, sy - 64); ctx.lineTo(sx + 5, sy - 67);
      ctx.stroke();
    } else {
      // pointed spire
      const P = (x: number, y: number, z: number) => [isoX(x, y), isoY(x, y) - z];
      const apex = P(cx, cy, top + 110);
      const c1 = P(cx + tw, cy - tw, top + 34), c2 = P(cx + tw, cy + tw, top + 34), c3 = P(cx - tw, cy + tw, top + 34);
      ctx.fillStyle = '#4d5866';
      ctx.beginPath(); ctx.moveTo(c3[0], c3[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(apex[0], apex[1]); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3c4552';
      ctx.beginPath(); ctx.moveTo(c2[0], c2[1]); ctx.lineTo(c1[0], c1[1]); ctx.lineTo(apex[0], apex[1]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d9a925';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(apex[0], apex[1]); ctx.lineTo(apex[0], apex[1] - 16); ctx.moveTo(apex[0] - 6, apex[1] - 10); ctx.lineTo(apex[0] + 6, apex[1] - 10); ctx.stroke();
    }
  }

  private drawSign(text: string, x: number, y: number) {
    const { ctx } = this;
    ctx.font = 'bold 13px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(25,25,30,0.85)';
    const pad = 6;
    ctx.beginPath();
    ctx.roundRect(x - tw / 2 - pad, y - 11, tw + pad * 2, 22, 4);
    ctx.fill();
    ctx.fillStyle = '#f2e6c4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
  }

  // ------------------------------------------------------------------ people

  private drawPerson(x: number, y: number, angle: number, o: {
    body: string; pants: string; skin: string; hair: string; anim: number; moving: boolean; zombie: boolean;
    weapon?: string | null; swing?: number; muzzle?: boolean;
  }) {
    const { ctx } = this;
    const cx = isoX(x, y), cy = isoY(x, y);
    // facing direction on screen
    const ca = Math.cos(angle), sa = Math.sin(angle);
    let fx = ca - sa, fy = (ca + sa) / 2;
    const fl = Math.hypot(fx, fy) || 1;
    fx /= fl; fy /= fl;
    const away = fy < -0.15; // back turned to the camera
    const side = Math.sign(fx) || 1;
    this.shadowAt(x, y, 13, 6.5, 0.32);
    const step = o.moving ? Math.sin(o.anim * 5) : 0;
    const lean = o.zombie ? 3 : 0;
    // legs
    ctx.fillStyle = o.pants;
    ctx.fillRect(cx - 6 + step * 2 * side, cy - 18, 5, 17 + (step > 0 ? 0 : 0));
    ctx.fillRect(cx + 1 - step * 2 * side, cy - 18, 5, 17);
    ctx.fillStyle = '#222';
    ctx.fillRect(cx - 7 + step * 2 * side, cy - 3, 6, 3);
    ctx.fillRect(cx + 1 - step * 2 * side, cy - 3, 6, 3);
    const shoulderY = cy - 33;
    const handX = cx + fx * 13 + lean * fx, handY = shoulderY + 7 + fy * 6;
    const arms = () => {
      ctx.strokeStyle = o.zombie ? o.skin : o.body;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (o.zombie) {
        const reach = 15 + Math.sin(o.anim * 3) * 2;
        ctx.moveTo(cx - 5, shoulderY + 2); ctx.lineTo(cx - 5 + fx * reach, shoulderY + 1 + fy * reach * 0.6);
        ctx.moveTo(cx + 5, shoulderY + 2); ctx.lineTo(cx + 5 + fx * reach, shoulderY + 3 + fy * reach * 0.6);
      } else {
        ctx.moveTo(cx - 6, shoulderY + 2); ctx.lineTo(handX - 2, handY);
        ctx.moveTo(cx + 6, shoulderY + 2); ctx.lineTo(handX + 2, handY);
      }
      ctx.stroke();
      if (o.weapon) this.drawWeapon(o.weapon, handX, handY, fx, fy, o.swing ?? 0, !!o.muzzle);
      ctx.fillStyle = o.skin;
      if (!o.zombie) { ctx.beginPath(); ctx.arc(handX, handY, 2.6, 0, Math.PI * 2); ctx.fill(); }
    };
    if (away) arms();
    // torso
    ctx.fillStyle = o.body;
    ctx.beginPath();
    ctx.roundRect(cx - 8 + lean * fx * 0.5, cy - 36, 16, 20, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(cx + (side > 0 ? -8 : 3) + lean * fx * 0.5, cy - 34, 5, 16);
    // head
    const hx = cx + fx * 1.5 + lean * fx, hy = cy - 43 + (o.zombie ? 2 : 0);
    ctx.fillStyle = o.skin;
    ctx.beginPath(); ctx.arc(hx, hy, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = o.hair;
    ctx.beginPath();
    if (away) ctx.arc(hx, hy, 7.2, 0, Math.PI * 2);
    else { ctx.arc(hx - fx * 2, hy - 1, 7.2, Math.PI * 1.05, Math.PI * 1.95); }
    ctx.fill();
    if (!away) {
      // eyes
      ctx.fillStyle = o.zombie ? '#e8e0a0' : '#222';
      const ex = hx + fx * 3, ey = hy + 0.5;
      ctx.fillRect(ex - 3, ey, 2, 2);
      ctx.fillRect(ex + 1.5, ey, 2, 2);
    }
    if (!away) arms();
  }

  private drawWeapon(id: string, hx: number, hy: number, fx: number, fy: number, swing: number, muzzle: boolean) {
    const { ctx } = this;
    const w = ITEMS[id];
    let a = Math.atan2(fy, fx);
    if (swing > 0 && w.kind !== 'gun') a += (swing / 0.25 - 0.5) * 2;
    const dx = Math.cos(a), dy = Math.sin(a) * 0.7;
    const len = w.kind === 'gun' ? (id === 'flinte' ? 22 : 11) : Math.min(30, (w.reach ?? 1) * 20);
    const lift = w.kind === 'gun' ? 0 : -10;
    ctx.lineCap = 'round';
    ctx.strokeStyle = w.kind === 'gun' ? '#1e1e1e' : ['axt', 'schaufel', 'schlaeger'].includes(id) ? '#7a5532' : '#9aa0a6';
    ctx.lineWidth = w.kind === 'gun' ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    const tx = hx + dx * len, ty = hy + dy * len + lift;
    ctx.lineTo(tx, ty);
    ctx.stroke();
    if (id === 'axt') { ctx.fillStyle = '#b0b6bb'; ctx.fillRect(tx - 4, ty - 4, 8, 8); }
    if (id === 'schaufel') { ctx.fillStyle = '#8a9096'; ctx.fillRect(tx - 4, ty - 3, 8, 9); }
    if (muzzle) {
      ctx.fillStyle = '#ffe07a';
      ctx.beginPath(); ctx.arc(tx + dx * 4, ty + dy * 4, 7, 0, Math.PI * 2); ctx.fill();
    }
  }

  private drawZombie(zb: Zombie) {
    const look = zb.look;
    const shirts = ['#5a6b7a', '#7a5a4a', '#4a5a3a', '#6b4a5a', '#8a8a7a', '#3a4a6a', '#7a6a3a', '#5a3a3a'];
    const pants = ['#2f3640', '#3d3326', '#2b3a2b', '#45403a'];
    const skins = ['#8fa07f', '#9aa58c', '#7d8f6e', '#a3a88f'];
    const hairs = ['#2a2018', '#4a3a28', '#777', '#1a1a1a', '#6b4a2a'];
    this.drawPerson(zb.x, zb.y, zb.angle, {
      body: shirts[look % shirts.length],
      pants: pants[(look >> 2) % pants.length],
      skin: skins[(look >> 3) % skins.length],
      hair: hairs[(look >> 5) % hairs.length],
      anim: zb.anim * 0.6,
      moving: zb.state !== 'idle',
      zombie: true,
    });
    const { ctx } = this;
    const cx = isoX(zb.x, zb.y), cy = isoY(zb.x, zb.y);
    ctx.fillStyle = settings.blood ? 'rgba(130,10,10,0.75)' : 'rgba(0,0,0,0)';
    ctx.beginPath(); ctx.arc(cx + ((look >> 7) % 7) - 3, cy - 28 + ((look >> 9) % 7), 3, 0, Math.PI * 2); ctx.fill();
    if (zb.hp < zb.maxHp) {
      const f = Math.max(0, zb.hp / zb.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx - 11, cy - 60, 22, 4);
      ctx.fillStyle = f > 0.5 ? '#c9b03a' : '#c9452f';
      ctx.fillRect(cx - 11, cy - 60, 22 * f, 4);
    }
  }

  private drawCorpse(zb: Zombie) {
    // drawn flat on the ground (ground transform is active)
    const { ctx } = this;
    ctx.save();
    ctx.translate(zb.x * TS, zb.y * TS);
    ctx.rotate(zb.angle + 1.2);
    ctx.globalAlpha = Math.max(0.35, 1 - zb.deadT / 600);
    ctx.fillStyle = settings.blood ? 'rgba(100,10,10,0.6)' : 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(2, 0, 15, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ['#5a6b7a', '#7a5a4a', '#4a5a3a', '#6b4a5a'][zb.look % 4];
    ctx.fillRect(-12, -7, 20, 14);
    ctx.fillStyle = '#2f3640';
    ctx.fillRect(-22, -6, 11, 5); ctx.fillRect(-22, 1, 11, 5);
    ctx.fillStyle = '#8fa07f';
    ctx.beginPath(); ctx.arc(12, 0, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawPlayer() {
    const { ctx, game } = this;
    const p = game.player;
    this.drawPerson(p.x, p.y, p.angle, {
      body: '#2f5d8a', pants: '#3a3f4a', skin: '#e0b090', hair: '#5a3a1e', anim: p.anim * 0.4, moving: p.moving, zombie: false,
      weapon: p.weapon ? p.weapon.id : null, swing: p.swing, muzzle: p.muzzle > 0,
    });
    const cx = isoX(p.x, p.y), cy = isoY(p.x, p.y);
    if (p.swing > 0 && !(p.weapon && ITEMS[p.weapon.id].kind === 'gun')) {
      // swing arc on the ground
      const r = ((p.weapon ? ITEMS[p.weapon.id].reach ?? 0.8 : 0.8) + 0.2);
      ctx.strokeStyle = `rgba(255,255,255,${p.swing * 2})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) {
        const a = p.angle - 0.9 + (1.8 * k) / 12;
        const wx = p.x + Math.cos(a) * r, wy = p.y + Math.sin(a) * r;
        const sx = isoX(wx, wy), sy = isoY(wx, wy) - 16;
        if (k) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
      }
      ctx.stroke();
    }
    if (game.busy) {
      const f = game.busy.t / game.busy.total;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(cx - 16, cy - 64, 32, 5);
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(cx - 16, cy - 64, 32 * f, 5);
    }
  }

  // ------------------------------------------------------------------ minimap

  private buildMinimap() {
    const w = this.game.world;
    const c = document.createElement('canvas');
    c.width = w.W;
    c.height = w.H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w.W, w.H);
    const col: Record<number, [number, number, number]> = {
      [T.DEEP]: [29, 82, 114], [T.SHALLOW]: [58, 135, 163], [T.SAND]: [214, 195, 140], [T.GRASS]: [85, 126, 59],
      [T.FOREST]: [52, 88, 40], [T.DIRT]: [150, 118, 76], [T.ROAD]: [70, 72, 77], [T.COBBLE]: [127, 119, 107],
      [T.WOOD]: [160, 90, 60], [T.TILE]: [160, 90, 60], [T.FIELD]: [130, 110, 60],
    };
    for (let i = 0; i < w.W * w.H; i++) {
      let [r, gg, b] = col[w.terrain[i]] ?? [0, 0, 0];
      const o = w.obj[i];
      if (w.bid[i] >= 0) {
        const roof = w.buildings[w.bid[i]].roof;
        const n = parseInt(roof.slice(1), 16);
        r = n >> 16; gg = (n >> 8) & 255; b = n & 255;
      } else if (o === O.TREE) { r = 36; gg = 66; b = 30; }
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = gg;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

}
