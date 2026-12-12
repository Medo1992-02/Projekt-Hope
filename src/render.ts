import { character } from './character';
// Isometric renderer: the world is seen from above at an angle, like a model railway.
// Flat ground is cached in chunks; walls, roofs, trees, furniture and people are drawn
// every frame back to front, so things in front cover things behind.

import { Game, Zombie, Decal, Particle, Prop, zombieKind } from './game';
import { World, T, O, B, Building } from './world';
import { hash2 } from './rng';
import { groundColor, waterDepth, buildMinimap } from './colors';
import { ITEMS } from './items';
import type { Input } from './input';
import { settings, onSettingsChange } from './settings';
import { quality, onQualityChange, Quality } from './quality';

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

/** lighten (amt > 0) or darken a colour given as #rrggbb or rgb(r,g,b) */
function shade(col: string, amt: number) {
  let r: number, g: number, b: number;
  if (col[0] === '#') {
    const n = parseInt(col.slice(1), 16);
    r = n >> 16; g = (n >> 8) & 255; b = n & 255;
  } else {
    [r, g, b] = col.replace(/[^\d,]/g, '').split(',').map(Number);
  }
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + amt * 255)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function h2(x: number, y: number, w: World) { return hash2(x + 17, y - 3, w.seed); }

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
/** extra light on the two visible wall sides, set every frame from the sun */
let SUN_L = 0, SUN_R = 0;
function faces(c: string, light = 0): Faces {
  return { top: shade(c, 0.06 + light), left: shade(c, -0.04 + light + SUN_L), right: shade(c, -0.14 + light + SUN_R) };
}

/** convex hull of points (monotone chain) */
function hull(pts: number[][]) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], up: number[][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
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
  private time = 0; // seconds, for animations
  private windTime = 0; // stands still on low quality
  private q: Quality = quality();
  private shadowCv: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private vignette: HTMLCanvasElement | null = null;
  private grain: CanvasPattern | null = null;
  private depth: Uint8Array; // distance of water from the shore
  private fires: { x: number; y: number }[] = [];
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
    this.shadowCv = document.createElement('canvas');
    this.sctx = this.shadowCv.getContext('2d')!;
    this.depth = this.waterDepth();
    this.minimap = this.buildMinimap();
    game.world.onChange = (i) => this.invalidate(i);
    game.onDecal = (d) => this.paintDecal(d);
    game.onBuildingBurned = (bid) => {
      const b = game.world.buildings[bid];
      for (let y = b.y; y < b.y + b.h; y += 4) for (let x = b.x; x < b.x + b.w; x += 4) this.invalidate(game.world.idx(x, y));
      this.invalidate(game.world.idx(b.x + b.w - 1, b.y + b.h - 1));
    };
    this.camX = game.player.x;
    this.camY = game.player.y;
    this.resize();
    this.watchSize();
    onSettingsChange(() => this.applyQuality());
    onQualityChange(() => this.applyQuality());
  }

  /** a new quality level: new resolution, and the cached ground is redrawn */
  private applyQuality() {
    const q = quality();
    const textures = q.textures !== this.q.textures;
    this.q = q;
    if (textures) this.chunks.clear();
    this.resize();
  }

  resize() {
    this.q = quality();
    this.dpr = Math.min(window.devicePixelRatio || 1, this.q.dprCap) * this.q.scale;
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
    if (this.q.castShadows) { this.shadowCv.width = bw; this.shadowCv.height = bh; }
    else { this.shadowCv.width = 1; this.shadowCv.height = 1; }
    this.vignette = null;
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
    this.time += dt;
    if (this.q.wind) this.windTime += dt;
    const sun = this.sun();
    // walls facing the sun are brighter
    SUN_L = sun ? Math.max(-0.06, Math.min(0.08, -sun.dy * 0.07 * sun.day)) : 0;
    SUN_R = sun ? Math.max(-0.06, Math.min(0.1, -sun.dx * 0.08 * sun.day)) : 0;
    this.fires.length = 0;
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

    // living ground: glittering water and drifting cloud shadows
    this.groundTransform(ox, oy, z);
    this.drawWaterAndClouds(x0, x1, y0, y1);
    if (this.q.castShadows && sun) this.drawCastShadows(sun, x0, x1, y0, y1, ox, oy, z);
    ctx.setTransform(z, 0, 0, z, ox, oy);
    if (this.q.grass) this.drawGrass(x0, x1, y0, y1, onScreen);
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
    // corpses first, so the living stand on top of them
    for (const zb of game.zombies) if (zb.dead && this.visible.has(zb)) addAt(zb.x - 0.5, zb.y - 0.5, () => this.drawCorpse(zb));
    for (const zb of game.zombies) if (!zb.dead && this.visible.has(zb)) addAt(zb.x, zb.y, () => this.drawZombie(zb));
    if (this.showPlayer && !game.driving) addAt(p.x, p.y, () => this.drawPlayer());
    for (const v of game.vehicles) addAt(v.x, v.y, () => this.drawVehicle(v));
    for (const an of game.animals) {
      if (Math.abs(an.x - p.x) > 30 || Math.abs(an.y - p.y) > 30) continue;
      addAt(an.x, an.y, () => {
        const sx = isoX(an.x, an.y), sy = isoY(an.x, an.y);
        const big = an.kind === 'hirsch';
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(sx, sy, big ? 14 : 6, big ? 7 : 3, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = big ? '#8a5a32' : '#8a7a62';
        if (an.dead) { ctx.beginPath(); ctx.ellipse(sx, sy - 3, big ? 14 : 6, big ? 5 : 3, 0, 0, Math.PI * 2); ctx.fill(); return; }
        const bob = an.flee > 0 ? Math.abs(Math.sin(an.anim * 1.5)) * 4 : 0;
        ctx.beginPath(); ctx.ellipse(sx, sy - (big ? 20 : 6) - bob, big ? 12 : 5, big ? 7 : 4, 0, 0, Math.PI * 2); ctx.fill();
        if (big) { ctx.fillRect(sx - 9, sy - 18 - bob, 2, 16); ctx.fillRect(sx + 7, sy - 18 - bob, 2, 16); ctx.fillRect(sx + (Math.cos(an.a) > 0 ? 8 : -12), sy - 34 - bob, 4, 12); }
      });
    }
    for (const c of game.crops) {
      if (Math.abs(c.x - p.x) > 30 || Math.abs(c.y - p.y) > 30) continue;
      addAt(c.x + 0.5, c.y + 0.5, () => {
        const grow = Math.min(1, (game.time - c.at) / 60 / 48);
        ctx.fillStyle = grow >= 1 ? '#8ac03a' : grow > 0.4 ? '#4a8a2a' : '#6a5a3a';
        for (const [ox, oy] of [[0.3, 0.3], [0.7, 0.35], [0.5, 0.72]]) {
          const sx = isoX(c.x + ox, c.y + oy), sy = isoY(c.x + ox, c.y + oy);
          ctx.beginPath(); ctx.moveTo(sx - 4 - grow * 3, sy); ctx.lineTo(sx, sy - 5 - grow * 10); ctx.lineTo(sx + 4 + grow * 3, sy); ctx.fill();
        }
      });
    }
    const fb = game.boat;
    if (Math.abs(fb.x - p.x) < 30 && Math.abs(fb.y - p.y) < 30) addAt(fb.x, fb.y, () => {
      const sx = isoX(fb.x, fb.y), sy = isoY(fb.x, fb.y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(sx, sy, 34, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a5a8a'; ctx.beginPath(); ctx.ellipse(sx, sy - 8, 32, 12, -0.3, 0, Math.PI); ctx.fill();
      ctx.fillStyle = '#e8e4d8'; ctx.fillRect(sx - 30, sy - 12, 60, 4);
      ctx.fillStyle = '#7a5a3a'; ctx.fillRect(sx + 4, sy - 50, 3, 40);
    });
    const tr = game.trader;
    if (tr && Math.abs(tr.x - p.x) < 30 && Math.abs(tr.y - p.y) < 30) addAt(tr.x, tr.y, () => this.drawPerson(isoX(tr.x, tr.y), isoY(tr.x, tr.y), tr.a, {
      body: '#5a4a3a', pants: '#3a3a40', skin: '#d8b090', hair: '#3a4a2a', anim: 0, moving: false, zombie: false, weapon: 'flinte',
    }));
    for (const sv of game.survivors.list) {
      if (Math.abs(sv.x - p.x) > 30 || Math.abs(sv.y - p.y) > 30) continue;
      addAt(sv.x, sv.y, () => {
        if (sv.dead) {
          ctx.fillStyle = sv.look.shirt;
          ctx.beginPath(); ctx.ellipse(isoX(sv.x, sv.y), isoY(sv.x, sv.y) - 3, 14, 5, 0.3, 0, Math.PI * 2); ctx.fill();
          return;
        }
        this.drawPerson(isoX(sv.x, sv.y), isoY(sv.x, sv.y), sv.a, {
          body: sv.look.vest ?? sv.look.shirt, pants: sv.look.pants, skin: sv.look.skin, hair: sv.look.hair, anim: sv.anim, moving: sv.moving, zombie: false, weapon: sv.gun ? 'pistole' : 'axt', hit: sv.hitT,
        });
        if (sv.hostile) { ctx.fillStyle = '#ff3030'; ctx.beginPath(); ctx.moveTo(isoX(sv.x, sv.y) - 4, isoY(sv.x, sv.y) - 66); ctx.lineTo(isoX(sv.x, sv.y) + 4, isoY(sv.x, sv.y) - 66); ctx.lineTo(isoX(sv.x, sv.y), isoY(sv.x, sv.y) - 60); ctx.fill(); }
      });
    }
    const dg = game.dog;
    if (dg) addAt(dg.x, dg.y, () => {
      const sx = isoX(dg.x, dg.y), sy = isoY(dg.x, dg.y);
      const bob = dg.moving ? Math.abs(Math.sin(dg.anim * 1.6)) * 3 : 0;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(sx, sy, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a6a42';
      if (dg.dead) { ctx.beginPath(); ctx.ellipse(sx, sy - 3, 10, 4, 0, 0, Math.PI * 2); ctx.fill(); return; }
      ctx.beginPath(); ctx.ellipse(sx, sy - 11 - bob, 9, 5, 0, 0, Math.PI * 2); ctx.fill();
      const f = Math.cos(dg.a) - Math.sin(dg.a) > 0 ? 1 : -1;
      ctx.beginPath(); ctx.ellipse(sx + f * 9, sy - 16 - bob, 5, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c0392b'; ctx.fillRect(sx + f * 4 - 1, sy - 15 - bob, 3, 3);
    });
    for (const c of game.crows) {
      if (Math.abs(c.x - p.x) > 30 || Math.abs(c.y - p.y) > 30) continue;
      addAt(c.x, c.y, () => {
        ctx.fillStyle = '#141418';
        for (const bd of c.birds) {
          let x = c.x + bd.ox, y = c.y + bd.oy, h = 0;
          if (c.up > 0) { x += Math.cos(bd.ph) * c.up * 2.5; y += Math.sin(bd.ph) * c.up * 2.5; h = Math.min(200, c.up * 60); }
          const sx = isoX(x, y), sy = isoY(x, y) - h;
          const wing = c.up > 0 ? Math.sin(performance.now() / 50 + bd.ph) * 4 : 0;
          ctx.fillRect(sx - 3, sy - 3, 6, 3);
          if (c.up > 0) { ctx.fillRect(sx - 7, sy - 3 - wing, 4, 2); ctx.fillRect(sx + 3, sy - 3 - wing, 4, 2); }
        }
      });
    }
    for (const c of game.campfires) addAt(c.x, c.y, () => {
      const sx = isoX(c.x, c.y), sy = isoY(c.x, c.y), fl = Math.sin(performance.now() / 80) * 0.5 + 0.5;
      ctx.fillStyle = '#4a2e18'; ctx.fillRect(sx - 9, sy - 3, 18, 4);
      ctx.fillStyle = `rgba(255,${130 + fl * 80},30,0.85)`;
      ctx.beginPath(); ctx.ellipse(sx, sy - 9 - fl * 3, 6, 10 + fl * 4, 0, 0, Math.PI * 2); ctx.fill();
    });
    for (const q of game.particles) {
      if (q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) continue;
      addAt(q.x, q.y, () => this.drawParticle(q));
    }
    for (const pr of game.props) {
      if (pr.x < x0 || pr.x > x1 || pr.y < y0 || pr.y > y1) continue;
      addAt(pr.x, pr.y, () => this.drawProp(pr));
    }
    for (const i of game.piles) {
      const px = i % w.W, py = Math.floor(i / w.W);
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) addAt(px + 0.5, py + 0.5, () => this.drawPile(px + 0.5, py + 0.5));
    }
    // roofs go after the front-most wall of their building
    const roofs = new Map<number, Building[]>();
    const sMin = x0 + y0, sMax = x1 + y1;
    for (const b of w.buildings) {
      if (b.id === this.insideB || b.ruined) continue;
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

    // fires, thrown bottles and ringing clocks
    const tt = performance.now() / 1000;
    for (const fz of game.fires) {
      const k = Math.min(1, fz.t * 4) * (fz.t > fz.dur - 2 ? Math.max(0, (fz.dur - fz.t) / 2) : 1);
      for (let n = 0; n < 9; n++) {
        const a = n * 0.7 + fz.x, rr = n === 0 ? 0 : fz.r * 0.7 * ((n * 37) % 10) / 10;
        const fx = fz.x + Math.cos(a) * rr, fy = fz.y + Math.sin(a) * rr;
        const fl = Math.sin(tt * 12 + n) * 0.5 + 0.5;
        ctx.fillStyle = `rgba(255,${120 + fl * 80},30,${0.75 * k})`;
        ctx.beginPath(); ctx.ellipse(isoX(fx, fy), isoY(fx, fy) - 6 - fl * 4, 5 * k, (10 + fl * 6) * k, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    for (const zb of game.zombies) {
      if (zb.dead || !zb.burn || zb.burn <= 0) continue;
      const fl = Math.sin(tt * 14 + zb.x) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(255,${130 + fl * 70},30,0.8)`;
      ctx.beginPath(); ctx.ellipse(isoX(zb.x, zb.y), isoY(zb.x, zb.y) - 30, 7, 14 + fl * 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (const q of game.projectiles) {
      const f = Math.min(1, q.t / q.dur);
      ctx.fillStyle = q.id === 'molotow' ? '#6a8a4a' : q.id === 'granate' ? '#3a4820' : '#c0392b';
      ctx.fillRect(isoX(q.x, q.y) - 3, isoY(q.x, q.y) - 26 - Math.sin(f * Math.PI) * 40, 6, 8);
    }
    for (const sp of game.spits) {
      const f = Math.min(1, sp.t / sp.dur);
      ctx.fillStyle = '#9ac21a';
      ctx.beginPath(); ctx.arc(isoX(sp.x, sp.y), isoY(sp.x, sp.y) - 30 - Math.sin(f * Math.PI) * 20 + f * 26, 4, 0, Math.PI * 2); ctx.fill();
    }
    for (const f of game.fuses) {
      ctx.fillStyle = Math.floor(tt * 8) % 2 ? '#ff3020' : '#3a4820';
      ctx.beginPath(); ctx.arc(isoX(f.x, f.y), isoY(f.x, f.y) - 4, 4, 0, Math.PI * 2); ctx.fill();
    }
    for (const a of game.alarms) {
      ctx.fillStyle = Math.floor(tt * 4) % 2 ? '#ff3a2a' : '#8a1a12';
      ctx.fillRect(isoX(a.x, a.y) - 4, isoY(a.x, a.y) - 6, 8, 6);
    }

    this.drawWeather(x0, x1, y0, y1, ox, oy, z);
    // warm light at dawn and dusk
    const hr = game.hour;
    const warm = hr > 16.5 && hr < 20.5 ? Math.sin(((hr - 16.5) / 4) * Math.PI) : hr > 4.5 && hr < 7.5 ? Math.sin(((hr - 4.5) / 3) * Math.PI) * 0.6 : 0;
    if (warm > 0.01) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(255,120,40,${0.13 * warm})`;
      ctx.fillRect(0, 0, W, H);
      ctx.setTransform(z, 0, 0, z, ox, oy);
    }
    if (dark > 0.02) this.drawLight(dark, lightR);
    if (this.fires.length && this.q.fireLight) this.drawFireGlow(ox, oy, z, dark);
    if (this.q.post) this.drawPost(dark);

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
    if (game.screenBlood.length && settings.gore !== 'aus') this.drawScreenBlood();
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

  private drawWaterAndClouds(x0: number, x1: number, y0: number, y1: number) {
    const { ctx, game } = this;
    const w = game.world;
    const t = this.time;
    // little waves that come and go
    if (!this.q.water) return;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.4;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const tt = w.terrain[w.idx(x, y)];
        if (tt !== T.DEEP && tt !== T.SHALLOW) continue;
        const h = hash2(x, y, 77);
        if (h > 0.35) continue;
        const phase = t * (0.6 + h) + h * 40;
        const a = Math.max(0, Math.sin(phase));
        if (a < 0.05) continue;
        ctx.strokeStyle = `rgba(255,255,255,${(tt === T.SHALLOW ? 0.35 : 0.2) * a})`;
        const X = x * TS + 6 + h * 18 + Math.sin(phase * 0.5) * 3, Y = y * TS + 10 + hash2(y, x, 3) * 14;
        ctx.beginPath(); ctx.moveTo(X, Y); ctx.quadraticCurveTo(X + 5, Y - 3, X + 10, Y); ctx.stroke();
      }
    // cloud shadows drifting over the island in daylight
    const day = (1 - game.darkness()) * (1 - game.clouds * 0.8);
    if (day > 0.1 && this.q.clouds) {
      for (let k = 0; k < 5; k++) {
        const cxw = ((k * 53 + t * 0.6) % (w.W + 60)) - 30, cyw = ((k * 97 + t * 0.25) % (w.H + 60)) - 30;
        if (cxw < x0 - 25 || cxw > x1 + 25 || cyw < y0 - 25 || cyw > y1 + 25) continue;
        const R = (10 + (k % 3) * 5) * TS;
        const grad = ctx.createRadialGradient(cxw * TS, cyw * TS, R * 0.2, cxw * TS, cyw * TS, R);
        grad.addColorStop(0, `rgba(10,20,30,${0.14 * day})`);
        grad.addColorStop(1, 'rgba(10,20,30,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.ellipse(cxw * TS, cyw * TS, R, R * 0.7, 0.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  private drawParticle(q: Particle) {
    const { ctx } = this;
    const sx = isoX(q.x, q.y), sy = isoY(q.x, q.y);
    const fade = Math.max(0, 1 - q.life / q.max);
    switch (q.kind) {
      case 'blood':
        ctx.fillStyle = q.color;
        ctx.beginPath(); ctx.arc(sx, sy - q.z, q.size, 0, Math.PI * 2); ctx.fill();
        break;
      case 'smoke':
      case 'dust':
        ctx.fillStyle = q.kind === 'smoke' ? `rgba(200,200,200,${0.35 * fade})` : `rgba(170,150,120,${0.3 * fade})`;
        ctx.beginPath(); ctx.arc(sx, sy - q.z, q.size, 0, Math.PI * 2); ctx.fill();
        break;
      case 'head':
        this.shadowAt(q.x, q.y, 6, 3, 0.25);
        this.drawHead(sx, sy - q.z - 6, q.size, q.rot, q.look ?? 0);
        break;
      default:
        // gibs, bones, splinters, glass
        this.shadowAt(q.x, q.y, q.size, q.size * 0.5, 0.2);
        ctx.save();
        ctx.translate(sx, sy - q.z);
        ctx.rotate(q.rot);
        ctx.fillStyle = q.color;
        if (q.kind === 'bone') { ctx.fillRect(-q.size, -1.2, q.size * 2, 2.4); ctx.beginPath(); ctx.arc(-q.size, 0, 1.8, 0, 7); ctx.arc(q.size, 0, 1.8, 0, 7); ctx.fill(); }
        else if (q.kind === 'gib') { ctx.beginPath(); ctx.ellipse(0, 0, q.size, q.size * 0.7, 0, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,200,200,0.35)'; ctx.beginPath(); ctx.arc(-q.size * 0.3, -q.size * 0.2, q.size * 0.3, 0, 7); ctx.fill(); }
        else ctx.fillRect(-q.size, -q.size * 0.4, q.size * 2, q.size * 0.8);
        ctx.restore();
    }
  }

  /** body parts lying on the ground */
  private drawProp(pr: Prop) {
    const { ctx } = this;
    const sx = isoX(pr.x, pr.y), sy = isoY(pr.x, pr.y);
    if (pr.kind === 'head') { this.drawHead(sx, sy - 5, pr.size, pr.rot, pr.look); return; }
    ctx.save();
    ctx.translate(sx, sy - 2);
    ctx.rotate(pr.rot);
    ctx.scale(1, 0.6);
    ctx.fillStyle = pr.color;
    if (pr.kind === 'bone') { ctx.fillRect(-pr.size, -1.2, pr.size * 2, 2.4); ctx.beginPath(); ctx.arc(-pr.size, 0, 1.8, 0, 7); ctx.arc(pr.size, 0, 1.8, 0, 7); ctx.fill(); }
    else { ctx.beginPath(); ctx.ellipse(0, 0, pr.size, pr.size * 0.7, 0, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  /** a severed zombie head */
  private drawHead(x: number, y: number, r: number, rot: number, look: number) {
    const { ctx } = this;
    const skins = ['#c4bca8', '#b2b6ac', '#bcb0a0', '#a8aeac', '#c0b494'];
    const hairs = ['#2a2018', '#4a3a28', '#777', '#1a1a1a', '#6b4a2a'];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = skins[(look >> 3) % skins.length];
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hairs[(look >> 5) % hairs.length];
    ctx.beginPath(); ctx.arc(0, 0, r * 1.02, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    ctx.fillStyle = '#e8e0a0';
    ctx.fillRect(-3, -1, 2, 2); ctx.fillRect(1.5, -1, 2, 2);
    ctx.fillStyle = '#7a0b0b';
    ctx.beginPath(); ctx.ellipse(0, r * 0.85, r * 0.8, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawScreenBlood() {
    const { ctx, game } = this;
    const W = this.cssW, H = this.cssH, S = Math.min(W, H);
    for (const b of game.screenBlood) {
      const a = Math.min(1, b.t / 1.2);
      let s = b.seed || 1;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const X = b.x * W, Y = b.y * H, R = b.r * S;
      ctx.fillStyle = `rgba(110,0,0,${0.7 * a})`;
      // an uneven splash
      ctx.beginPath();
      const n = 12;
      for (let k = 0; k <= n; k++) {
        const ang = (k / n) * Math.PI * 2, rr = R * (0.55 + rnd() * 0.6);
        const px = X + Math.cos(ang) * rr, py = Y + Math.sin(ang) * rr;
        if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < 6; k++) {
        const ang = rnd() * Math.PI * 2, d = R * (1 + rnd() * 1.2), r = R * (0.05 + rnd() * 0.12);
        ctx.beginPath(); ctx.arc(X + Math.cos(ang) * d, Y + Math.sin(ang) * d, r, 0, Math.PI * 2); ctx.fill();
      }
      // drips running down
      const drip = (2.5 - b.t) * R * 0.9;
      for (let k = 0; k < 2; k++) {
        const dx = X + (rnd() - 0.5) * R;
        ctx.beginPath(); ctx.roundRect(dx - 1.5, Y, 3, drip * (0.5 + rnd()), 1.5); ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------------ light, weather and mood

  /** where the sun is: shadow offset per tile of height, and how strong daylight is */
  private sun() {
    const h = this.game.hour;
    if (h < 5.5 || h > 20.5) return null;
    const u = (h - 5.5) / 15;
    const ang = -2.356 + (u - 0.5) * 2.2;
    const len = 0.45 + Math.pow(Math.abs(u - 0.5) * 2, 2) * 1.8;
    return { dx: Math.cos(ang) * len, dy: Math.sin(ang) * len, day: Math.sin(u * Math.PI) };
  }

  private waterDepth() {
    return waterDepth(this.game.world);
  }

  /** real shadows: buildings, trees, cars and people cast them away from the sun */
  private drawCastShadows(sun: { dx: number; dy: number; day: number }, x0: number, x1: number, y0: number, y1: number, ox: number, oy: number, z: number) {
    const { sctx, game } = this;
    const w = game.world;
    const cv = this.shadowCv;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, cv.width, cv.height);
    const k = z / TS;
    sctx.setTransform((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k, ox, oy);
    sctx.fillStyle = '#000';
    const { dx, dy } = sun;
    const poly = (pts: number[][]) => {
      const h = hull(pts);
      sctx.beginPath();
      sctx.moveTo(h[0][0] * TS, h[0][1] * TS);
      for (let i = 1; i < h.length; i++) sctx.lineTo(h[i][0] * TS, h[i][1] * TS);
      sctx.closePath();
      sctx.fill();
    };
    const blob = (x: number, y: number, height: number, width: number, start = 0.25) => {
      // an elongated shadow from (x,y) away from the sun
      const L = Math.hypot(dx, dy) * height;
      const ang = Math.atan2(dy, dx);
      const cx = x + dx * height * (start + (1 - start) / 2), cy = y + dy * height * (start + (1 - start) / 2);
      sctx.beginPath();
      sctx.ellipse(cx * TS, cy * TS, Math.max(width, L * (1 - start) * 0.5) * TS, width * TS, ang, 0, Math.PI * 2);
      sctx.fill();
    };
    const box = (ax: number, ay: number, bx: number, by: number, height: number) =>
      poly([[ax, ay], [bx, ay], [bx, by], [ax, by], [ax + dx * height, ay + dy * height], [bx + dx * height, ay + dy * height], [bx + dx * height, by + dy * height], [ax + dx * height, by + dy * height]]);
    // buildings: walls plus roof
    for (const b of w.buildings) {
      if (b.x > x1 + 4 || b.y > y1 + 4 || b.x + b.w < x0 - 6 || b.y + b.h < y0 - 6) continue;
      const rise = Math.min(46, Math.min(b.w, b.h) * 7 + 6);
      box(b.x, b.y, b.x + b.w, b.y + b.h, (WH + rise * 0.55) / 32);
      if (b.kind === 'kirche') box(b.x + b.w / 2 - 0.9, b.y + 0.6, b.x + b.w / 2 + 0.9, b.y + 2.4, (WH + rise + 90) / 32);
    }
    // trees, rocks, cars, crosses
    for (let y = Math.max(0, y0 - 4); y <= Math.min(w.H - 1, y1 + 2); y++)
      for (let x = Math.max(0, x0 - 4); x <= Math.min(w.W - 1, x1 + 2); x++) {
        const o = w.obj[w.idx(x, y)];
        if (o === O.NONE || w.bid[w.idx(x, y)] >= 0) continue;
        const cx = x + 0.5, cy = y + 0.5;
        switch (o) {
          case O.TREE: {
            const tall = 0.85 + hash2(x, y, w.seed + 5) * 0.35;
            const h = 2.6 * tall;
            // trunk line, then the crown
            sctx.beginPath();
            sctx.moveTo((cx - 0.06) * TS, (cy + 0.06) * TS);
            sctx.lineTo((cx + dx * h * 0.45 - 0.06) * TS, (cy + dy * h * 0.45 + 0.06) * TS);
            sctx.lineTo((cx + dx * h * 0.45 + 0.06) * TS, (cy + dy * h * 0.45 - 0.06) * TS);
            sctx.lineTo((cx + 0.06) * TS, (cy - 0.06) * TS);
            sctx.fill();
            blob(cx, cy, h, 0.62, 0.45);
            break;
          }
          case O.BUSH: blob(cx, cy, 0.7, 0.42, 0); break;
          case O.ROCK: blob(cx, cy, 0.7, 0.45, 0); break;
          case O.CAR: box(x + 0.1, y + 0.15, x + 0.9, y + 0.85, 1); break;
          case O.SLEIGH: box(x - 0.3, y + 0.1, x + 1.2, y + 0.9, 1.2); break;
          case O.CRATE: box(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 1); break;
          case O.PUMP: case O.TENT: case O.MILCRATE: case O.SANDBAG: case O.HOCHSITZ: box(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 1); break;
          case O.HELIWRECK: box(x - 1, y - 0.3, x + 2, y + 1.3, 1); break;
          case O.WELL: box(x + 0.15, y + 0.15, x + 0.85, y + 0.85, 1.5); break;
          case O.CROSS: blob(cx, cy, 1.7, 0.12, 0); break;
          case O.FLOWERS: if (w.biome[w.idx(x, y)] === B.STEPPE) blob(cx, cy, 1, 0.35, 0); break;
          case O.FENCE: blob(cx, cy, 0.6, 0.12, 0); break;
        }
      }
    // people
    const p = game.player;
    if (this.showPlayer) blob(p.x, p.y, 1.5, 0.2, 0);
    for (const zb of game.zombies) if (!zb.dead && this.visible.has(zb)) blob(zb.x, zb.y, 1.5, 0.2, 0);
    // put the whole shadow layer down at once, so overlaps do not get darker
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.3 * Math.min(1, sun.day * 2) * (1 - game.clouds * 0.75);
    ctx.drawImage(cv, 0, 0);
    ctx.restore();
  }

  /** little tufts of grass standing up and swaying */
  private drawGrass(x0: number, x1: number, y0: number, y1: number, onScreen: (x: number, y: number) => boolean) {
    const { ctx, game } = this;
    const w = game.world;
    const per = this.q.grass;
    const light = new Path2D(), dark = new Path2D(), dry = new Path2D();
    const t = this.windTime;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = w.idx(x, y);
        const tt = w.terrain[i];
        if ((tt !== T.GRASS && tt !== T.FOREST) || w.obj[i] !== O.NONE) continue;
        if (!onScreen(x + 0.5, y + 0.5)) continue;
        const bio = w.biome[i];
        for (let c = 0; c < per; c++) {
          const h = hash2(x * 3 + c, y * 7 - c, w.seed + 123);
          if (h > 0.6) continue;
          const gx = x + 0.15 + hash2(x, y + c, 41) * 0.7, gy = y + 0.15 + hash2(y, x - c, 43) * 0.7;
          const sx = isoX(gx, gy), sy = isoY(gx, gy);
          const sway = Math.sin(t * 1.8 + gx * 0.8 + gy * 0.5) * 2;
          const path = bio === B.STEPPE || bio === B.HEIDE ? dry : h < 0.3 ? light : dark;
          for (let k = -2; k <= 2; k++) {
            const hgt = 6 + hash2(x + k, y + c, 47) * 6;
            path.moveTo(sx + k * 1.6, sy);
            path.quadraticCurveTo(sx + k * 2.2 + sway * 0.5, sy - hgt * 0.6, sx + k * 3 + sway, sy - hgt);
          }
        }
      }
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(40,75,25,0.6)';
    ctx.stroke(dark);
    ctx.strokeStyle = 'rgba(135,180,80,0.6)';
    ctx.stroke(light);
    ctx.strokeStyle = 'rgba(185,165,90,0.65)';
    ctx.stroke(dry);
  }

  /** clouds, rain and fog */
  private drawWeather(x0: number, x1: number, y0: number, y1: number, ox: number, oy: number, z: number) {
    const { ctx, game } = this;
    const W = this.canvas.width, H = this.canvas.height;
    const t = this.time;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // grey, overcast light
    if (game.clouds > 0.01) {
      ctx.fillStyle = `rgba(40,50,60,${0.16 * game.clouds + 0.08 * game.rain})`;
      ctx.fillRect(0, 0, W, H);
    }
    // fog banks drifting through the world
    if (game.fog > 0.01) {
      ctx.setTransform(z, 0, 0, z, ox, oy);
      for (let k = 0; k < 7; k++) {
        const fx = x0 + ((k * 37 + t * 0.4) % (x1 - x0 + 12)) - 6, fy = y0 + ((k * 23 + t * 0.15) % (y1 - y0 + 12)) - 6;
        const sx = isoX(fx, fy), sy = isoY(fx, fy);
        const R = 260 + (k % 3) * 120;
        const g = ctx.createRadialGradient(sx, sy, R * 0.1, sx, sy, R);
        g.addColorStop(0, `rgba(215,222,228,${0.45 * game.fog})`);
        g.addColorStop(1, 'rgba(215,222,228,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(sx, sy, R, R * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(200,208,215,${0.28 * game.fog})`;
      ctx.fillRect(0, 0, W, H);
    }
    game.lightning = Math.max(0, game.lightning - 0.05);
    if (game.lightning > 0.01) { ctx.fillStyle = `rgba(220,230,255,${game.lightning * 0.5})`; ctx.fillRect(0, 0, W, H); }
    const pl = game.player;
    if (pl.infected && (game.time - pl.infectedAt) / 60 > 4) { ctx.fillStyle = `rgba(70,100,20,${0.12 + Math.sin(t * 1.5) * 0.05})`; ctx.fillRect(0, 0, W, H); }
    // the blood moon
    if (game.story.bloodMoon) {
      ctx.fillStyle = `rgba(120,10,10,${0.22 * game.darkness()})`;
      ctx.fillRect(0, 0, W, H);
    }
    // snow: a white veil over the ground and flakes drifting down
    if (game.snow > 0.01) {
      ctx.fillStyle = `rgba(230,236,245,${0.32 * game.snow})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(250,252,255,${0.85 * game.snow})`;
      for (let k = 0; k < 260; k++) {
        const fx = ((k * 7919 % 1000) / 1000 * W + Math.sin(t * 0.6 + k) * 30 + t * 12) % W;
        const fy = ((k * 104729 % 1000) / 1000 * H + t * (30 + (k % 5) * 10)) % H;
        ctx.fillRect(fx, fy, k % 6 === 0 ? 3 : 2, k % 6 === 0 ? 3 : 2);
      }
    }
    // rain: streaks falling at a slant, and little splashes on the ground
    const n = Math.round(this.q.rain * game.rain);
    if (n > 0) {
      const d = this.dpr;
      ctx.strokeStyle = 'rgba(190,210,230,0.45)';
      ctx.lineWidth = 1.1 * d;
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const h1 = hash2(k, 1, 7), h2 = hash2(k, 2, 7), h3 = hash2(k, 3, 7);
        const speed = (900 + h3 * 500) * d;
        const y = ((h2 * H + t * speed) % (H + 40 * d)) - 20 * d;
        const x = ((h1 * W * 1.3 + t * speed * 0.18) % (W * 1.3)) - W * 0.15;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 4 * d, y + 18 * d);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(210,225,240,0.5)';
      ctx.lineWidth = 1 * d;
      ctx.beginPath();
      const slot = Math.floor(t * 6);
      for (let k = 0; k < n / 3; k++) {
        const px = hash2(k, slot, 11) * W, py = hash2(slot, k, 13) * H;
        const r = (2 + hash2(k, slot, 17) * 4) * d;
        ctx.moveTo(px + r, py);
        ctx.ellipse(px, py, r, r * 0.45, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
    ctx.restore();
    void x1; void y1;
  }

  /** burning wrecks light up the night */
  private drawFireGlow(ox: number, oy: number, z: number, dark: number) {
    const { ctx } = this;
    ctx.save();
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.fires) {
      const flick = 0.85 + Math.sin(this.time * 13 + f.x) * 0.08 + Math.sin(this.time * 7.3 + f.y) * 0.07;
      const sx = isoX(f.x, f.y), sy = isoY(f.x, f.y) - 20;
      const R = 170 * flick;
      const g = ctx.createRadialGradient(sx, sy, 5, sx, sy, R);
      g.addColorStop(0, `rgba(255,150,50,${(0.18 + 0.35 * dark) * flick})`);
      g.addColorStop(0.5, `rgba(255,90,20,${0.1 + 0.18 * dark})`);
      g.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(sx, sy, R, R * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** vignette, colour mood and (on ultra) film grain */
  private drawPost(dark: number) {
    const { ctx } = this;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // colour mood: cooler shadows by day, deep blue at night
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = dark > 0.3 ? `rgba(20,40,90,${0.45 * dark})` : 'rgba(60,70,80,0.35)';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    if (!this.vignette || this.vignette.width !== W || this.vignette.height !== H) {
      const v = document.createElement('canvas');
      v.width = W; v.height = H;
      const g = v.getContext('2d')!;
      const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.5)');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      this.vignette = v;
    }
    ctx.drawImage(this.vignette, 0, 0);
    if (this.q.post >= 2) {
      if (!this.grain) {
        const c = document.createElement('canvas');
        c.width = 160; c.height = 160;
        const g = c.getContext('2d')!;
        const img = g.createImageData(160, 160);
        for (let i = 0; i < img.data.length; i += 4) {
          const v = Math.random() * 255;
          img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 40;
        }
        g.putImageData(img, 0, 0);
        this.grain = ctx.createPattern(c, 'repeat');
      }
      if (this.grain) {
        ctx.globalCompositeOperation = 'overlay';
        ctx.translate(Math.random() * 160, Math.random() * 160);
        ctx.fillStyle = this.grain;
        ctx.fillRect(-160, -160, W + 320, H + 320);
      }
    }
    ctx.restore();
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
        }
      for (let y = 0; y < CH; y++)
        for (let x = 0; x < CH; x++) {
          const wx = cx * CH + x, wy = cy * CH + y;
          if (!w.inside(wx, wy)) continue;
          g.setTransform((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k, (CH * TW) / 2 + (x - y) * (TW / 2), (x + y) * (TH / 2));
          this.blendGround(g, w, wx, wy);
          this.drawFlat(g, w, wx, wy);
        }
      if (this.q.textures) this.texture(g, c.width, c.height);
      // blood and shells that already lie here
      this.chunkDecalTransform(g, cx, cy);
      for (const d of this.game.decals)
        if (d.x > cx * CH - 2 && d.x < cx * CH + CH + 2 && d.y > cy * CH - 2 && d.y < cy * CH + CH + 2) this.drawDecal(g, d);
      ch = { c, used: this.frame };
      this.chunks.set(key, ch);
    }
    ch.used = this.frame;
    return ch.c;
  }

  private noiseTex: HTMLCanvasElement | null = null;
  /** fine light-and-dark speckle so surfaces do not look flat */
  private texture(g: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.noiseTex) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const nc = c.getContext('2d')!;
      const img = nc.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random();
        const lightPx = v > 0.5;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = lightPx ? 255 : 0;
        img.data[i + 3] = Math.abs(v - 0.5) * 70;
      }
      nc.putImageData(img, 0, 0);
      this.noiseTex = c;
    }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    const pat = g.createPattern(this.noiseTex, 'repeat');
    if (pat) { g.fillStyle = pat; g.fillRect(0, 0, w, h); }
    g.restore();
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
    // soft shadow where the floor meets a wall
    if (o !== O.WALL) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!this.wallLike(w, x + dx, y + dy)) continue;
        const x0 = dx === 1 ? TS : dx === -1 ? 0 : 0, y0 = dy === 1 ? TS : dy === -1 ? 0 : 0;
        const x1 = dx === 1 ? TS - 9 : dx === -1 ? 9 : 0, y1 = dy === 1 ? TS - 9 : dy === -1 ? 9 : 0;
        const grad = g.createLinearGradient(x0, y0, dx ? x1 : x0, dy ? y1 : y0);
        grad.addColorStop(0, 'rgba(0,0,0,0.32)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        if (dx) g.fillRect(Math.min(x0, x1), 0, 9, TS); else g.fillRect(0, Math.min(y0, y1), TS, 9);
      }
    }
    if (o === O.DOOR_OPEN && w.doorBroken(i)) {
      g.fillStyle = '#5a391d';
      g.fillRect(4, 6, 8, 3); g.fillRect(18, 22, 9, 3); g.fillRect(10, 16, 3, 7);
    }
    if (o === O.BED) {
      g.fillStyle = 'rgba(120,40,40,0.35)';
      g.fillRect(-2, -2, TS + 4, TS + 4);
    }
  }

  /** base colour of natural ground, or null for man-made floors that keep hard edges */
  private groundColor(w: World, x: number, y: number): string | null {
    return groundColor(w, this.depth, x, y);
  }

  /** layering order when two kinds of ground meet: the higher one spills over the lower */
  private groundRank(w: World, x: number, y: number) {
    const t = w.t(x, y);
    const r: Record<number, number> = { [T.DEEP]: 0, [T.SHALLOW]: 1, [T.SAND]: 2, [T.SWAMP]: 3, [T.ROCK]: 4, [T.FIELD]: 4, [T.DIRT]: 5, [T.GRASS]: 6, [T.FOREST]: 7 };
    return (r[t] ?? 9) * 16 + (w.inside(x, y) ? w.biome[w.idx(x, y)] : 0);
  }

  private drawGround(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const t = w.terrain[w.idx(x, y)];
    const bio = w.biome[w.idx(x, y)];
    const h = hash2(x, y, w.seed);
    const rnd = (k: number) => hash2(x * 7 + k, y * 13 - k, w.seed + 91);
    const base = this.groundColor(w, x, y);
    if (base) {
      g.fillStyle = shade(base, (h - 0.5) * 0.03);
      g.fillRect(-0.5, -0.5, TS + 1, TS + 1);
    }
    const dots = (n: number, color: string, size: number, seed = 0) => {
      g.fillStyle = color;
      for (let k = 0; k < n; k++) {
        g.beginPath();
        g.arc(rnd(k + seed) * TS, rnd(k + seed + 50) * TS, size * (0.6 + rnd(k + seed + 99) * 0.6), 0, Math.PI * 2);
        g.fill();
      }
    };
    const blades = (n: number, color: string, len: number) => {
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.lineCap = 'round';
      g.beginPath();
      for (let k = 0; k < n; k++) {
        const gx = rnd(k) * TS, gy = rnd(k + 30) * TS;
        g.moveTo(gx, gy);
        g.lineTo(gx + (rnd(k + 60) - 0.5) * 3, gy - len * (0.6 + rnd(k + 90) * 0.6));
      }
      g.stroke();
    };
    switch (t) {
      case T.DEEP:
        if (h < 0.2) { g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(6, 16); g.quadraticCurveTo(12, 12, 18, 16); g.stroke(); }
        break;
      case T.SHALLOW: {
        // sandy bottom shimmering through near the shore
        const shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => w.isLand(x + dx, y + dy)).length;
        if (shore) { g.fillStyle = `rgba(216,198,143,${0.12 * shore})`; g.fillRect(0, 0, TS, TS); }
        dots(3, 'rgba(255,255,255,0.06)', 3);
        break;
      }
      case T.SAND:
        g.strokeStyle = 'rgba(150,120,70,0.25)';
        g.lineWidth = 1;
        g.beginPath();
        for (let k = 0; k < 3; k++) { const yy = 6 + k * 10 + rnd(k) * 4; g.moveTo(2, yy); g.quadraticCurveTo(16, yy - 3, 30, yy); }
        g.stroke();
        dots(4, 'rgba(120,95,55,0.35)', 0.9);
        break;
      case T.GRASS:
        if (bio === B.STEPPE) { blades(9, 'rgba(190,170,90,0.6)', 6); blades(4, 'rgba(120,110,50,0.5)', 5); }
        else if (bio === B.HEIDE) { blades(6, 'rgba(110,130,70,0.5)', 4); dots(5, 'rgba(150,90,160,0.55)', 1.6); }
        else if (bio === B.TAIGA) { blades(5, 'rgba(120,150,110,0.4)', 4); dots(3, 'rgba(235,240,245,0.55)', 2.2, 7); }
        else if (bio === B.MOOR) { blades(6, 'rgba(90,110,60,0.5)', 5); dots(2, 'rgba(30,45,40,0.5)', 3); }
        else if (bio === B.FELSEN) { blades(5, 'rgba(140,160,110,0.4)', 4); dots(3, 'rgba(160,155,145,0.7)', 1.6); }
        else {
          blades(7, 'rgba(120,170,75,0.45)', 5);
          blades(4, 'rgba(50,90,30,0.35)', 4);
          if (h2(x, y, w) < 0.06) dots(4, h < 0.5 ? '#f2e36b' : '#e98bb3', 1.4, 3);
        }
        break;
      case T.FOREST:
        if (bio === B.TAIGA) { dots(8, 'rgba(90,70,45,0.45)', 1); dots(2, 'rgba(235,240,245,0.4)', 3, 5); }
        else if (bio === B.BIRKENWALD) { dots(6, 'rgba(200,190,80,0.45)', 1.4); blades(4, 'rgba(130,170,80,0.4)', 4); }
        else { dots(8, rnd(3) < 0.5 ? 'rgba(150,90,40,0.45)' : 'rgba(170,120,50,0.4)', 1.3); dots(3, 'rgba(30,50,20,0.35)', 3); }
        break;
      case T.SWAMP:
        dots(2, 'rgba(30,50,45,0.85)', 5);
        dots(2, 'rgba(120,150,140,0.25)', 2, 9);
        blades(5, 'rgba(100,120,60,0.6)', 6);
        break;
      case T.ROCK:
        dots(4, 'rgba(170,165,155,0.7)', 3.5);
        g.strokeStyle = 'rgba(60,55,50,0.45)';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(rnd(1) * TS, 0); g.lineTo(rnd(2) * TS, TS * 0.6); g.lineTo(rnd(3) * TS, TS); g.stroke();
        break;
      case T.DIRT:
        dots(6, 'rgba(60,40,20,0.35)', 1.2);
        dots(3, 'rgba(170,140,100,0.35)', 1.5, 5);
        break;
      case T.ROAD:
        g.fillStyle = shade('#4c4e53', (h - 0.5) * 0.04);
        g.fillRect(-0.5, -0.5, TS + 1, TS + 1);
        if (h < 0.15) {
          g.strokeStyle = 'rgba(20,20,20,0.5)';
          g.lineWidth = 1;
          g.beginPath(); g.moveTo(rnd(1) * 30, 4); g.lineTo(14, 18); g.lineTo(22, 30); g.stroke();
        }
        if (h > 0.9) { g.fillStyle = 'rgba(90,120,50,0.6)'; g.fillRect(rnd(4) * 26, rnd(5) * 26, 4, 3); }
        break;
      case T.COBBLE:
        g.fillStyle = '#7f776b';
        g.fillRect(-0.5, -0.5, TS + 1, TS + 1);
        for (let yy = 0; yy < 4; yy++)
          for (let xx = 0; xx < 4; xx++) {
            const off = yy % 2 ? 4 : 0;
            g.fillStyle = shade('#958c7e', (rnd(xx + yy * 4) - 0.5) * 0.1);
            g.beginPath();
            g.roundRect(xx * 8 + off + 0.7, yy * 8 + 0.7, 6.6, 6.6, 2);
            g.fill();
          }
        break;
      case T.WOOD: {
        g.fillStyle = shade('#8d6a45', (h - 0.5) * 0.04);
        g.fillRect(-0.5, -0.5, TS + 1, TS + 1);
        for (let k = 0; k < 4; k++) { g.fillStyle = shade('#8d6a45', (rnd(k) - 0.5) * 0.08); g.fillRect(0, k * 8 + 0.5, TS, 7.2); }
        g.strokeStyle = 'rgba(60,40,20,0.45)';
        g.lineWidth = 1;
        g.beginPath();
        for (let k = 0; k <= 4; k++) { g.moveTo(0, k * 8 + 0.5); g.lineTo(TS, k * 8 + 0.5); }
        const sx = Math.floor(h * 4) * 8;
        g.moveTo(sx + 0.5, 0); g.lineTo(sx + 0.5, 8); g.moveTo((sx + 16) % 32 + 0.5, 16); g.lineTo((sx + 16) % 32 + 0.5, 24);
        g.stroke();
        break;
      }
      case T.TILE:
        g.fillStyle = (x + y) % 2 ? '#c2bbad' : '#aaa395';
        g.fillRect(-0.5, -0.5, TS + 1, TS + 1);
        g.strokeStyle = 'rgba(255,255,255,0.15)';
        g.strokeRect(1, 1, TS - 2, TS - 2);
        break;
      case T.FIELD:
        g.strokeStyle = 'rgba(60,45,25,0.6)';
        g.lineWidth = 2;
        g.beginPath();
        for (let k = 0; k < 4; k++) { g.moveTo(0, k * 8 + 6); g.lineTo(TS, k * 8 + 6); }
        g.stroke();
        g.fillStyle = '#7f9a3a';
        for (let k = 0; k < 4; k++) for (let j = 0; j < 5; j++) {
          g.beginPath(); g.arc(j * 7 + 3 + (k % 2) * 3, k * 8 + 3, 1.8, 0, Math.PI * 2); g.fill();
        }
        break;
    }
  }

  /** soft, uneven edges where two kinds of ground meet */
  private blendGround(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const mine = this.groundColor(w, x, y);
    if (!mine) return;
    const myRank = this.groundRank(w, x, y);
    const rnd = (k: number) => hash2(x * 31 + k, y * 17 + k * 3, w.seed + 7);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const other = this.groundColor(w, x + dx, y + dy);
      if (!other || other === mine) continue;
      if (this.groundRank(w, x + dx, y + dy) <= myRank) continue;
      g.fillStyle = other;
      const n = 6;
      for (let k = 0; k < n; k++) {
        const along = ((k + rnd(k)) / n) * TS;
        const depth = rnd(k + 20) * 5;
        const r = 3 + rnd(k + 40) * 6;
        const px = dx === 1 ? TS - depth : dx === -1 ? depth : along;
        const py = dy === 1 ? TS - depth : dy === -1 ? depth : along;
        g.beginPath();
        g.arc(px, py, r, 0, Math.PI * 2);
        g.fill();
      }
      // white foam where water meets land
      const t = w.t(x, y);
      if ((t === T.SHALLOW) && w.isLand(x + dx, y + dy)) {
        g.strokeStyle = 'rgba(255,255,255,0.35)';
        g.lineWidth = 1.5;
        g.beginPath();
        for (let k = 0; k <= 4; k++) {
          const along = (k / 4) * TS, wob = 4 + Math.sin(k * 2 + x) * 2;
          const px = dx === 1 ? TS - wob - 3 : dx === -1 ? wob + 3 : along;
          const py = dy === 1 ? TS - wob - 3 : dy === -1 ? wob + 3 : along;
          if (k) g.lineTo(px, py); else g.moveTo(px, py);
        }
        g.stroke();
      }
    }
  }

  /** a blood splat, a drop or a shell, in flat ground coordinates */
  private drawDecal(g: CanvasRenderingContext2D, d: Decal) {
    const X = d.x * TS, Y = d.y * TS;
    if (d.kind === 'shell') {
      g.fillStyle = '#c9a227';
      g.fillRect(X - 2, Y - 1, 4, 2);
      return;
    }
    if (d.kind === 'scorch' || d.kind === 'fuel' || d.kind === 'acid') {
      g.fillStyle = d.kind === 'scorch' ? 'rgba(20,16,12,0.7)' : d.kind === 'acid' ? 'rgba(110,140,26,0.55)' : 'rgba(40,36,30,0.45)';
      g.beginPath(); g.ellipse(X, Y, d.r * TS, d.r * TS * 0.8, d.a, 0, Math.PI * 2); g.fill();
      return;
    }
    if (settings.gore === 'aus') return;
    let s = d.seed || 1;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const R = d.r * TS;
    if (d.kind === 'drip') {
      g.fillStyle = rnd() < 0.5 ? 'rgba(110,8,8,0.8)' : 'rgba(140,16,16,0.75)';
      g.beginPath(); g.ellipse(X, Y, R, R * 0.8, d.a, 0, Math.PI * 2); g.fill();
      return;
    }
    // main splat: dark rim, wetter centre, drops and streaks flung in the hit direction
    g.fillStyle = 'rgba(95,6,6,0.82)';
    g.beginPath();
    const n = 9;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = R * (0.7 + rnd() * 0.5);
      const px = X + Math.cos(a) * rr, py = Y + Math.sin(a) * rr;
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(150,18,18,0.55)';
    g.beginPath(); g.ellipse(X - R * 0.15, Y - R * 0.15, R * 0.55, R * 0.45, d.a, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(110,8,8,0.8)';
    const drops = 5 + Math.floor(rnd() * 6);
    for (let k = 0; k < drops; k++) {
      const a = d.a + (rnd() - 0.5) * 1.6, dist = R * (1.1 + rnd() * 1.8), r = R * (0.08 + rnd() * 0.18);
      g.beginPath(); g.ellipse(X + Math.cos(a) * dist, Y + Math.sin(a) * dist, r * 1.6, r, a, 0, Math.PI * 2); g.fill();
    }
  }

  /** paint a new decal straight into the cached ground chunks it touches */
  paintDecal(d: Decal) {
    const r = Math.max(1, d.r * 3);
    for (let cy = Math.floor((d.y - r) / CH); cy <= Math.floor((d.y + r) / CH); cy++)
      for (let cx = Math.floor((d.x - r) / CH); cx <= Math.floor((d.x + r) / CH); cx++) {
        const ch = this.chunks.get(cy * 1000 + cx);
        if (!ch) continue;
        const g = ch.c.getContext('2d')!;
        this.chunkDecalTransform(g, cx, cy);
        this.drawDecal(g, d);
      }
  }

  private chunkDecalTransform(g: CanvasRenderingContext2D, cx: number, cy: number) {
    const k = 1 / TS;
    g.setTransform((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k,
      (CH * TW) / 2 - (cx * CH - cy * CH) * (TW / 2), -(cx * CH + cy * CH) * (TH / 2));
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
      case O.ROCK: case O.REEDS: case O.FLOWERS: case O.LOG: this.drawPlant(w, x, y, o); break;
      case O.DEBRIS: {
        const h = hash2(x, y, 31);
        const c = ['#2a2a2a', '#a8865a', '#3a3a3a', '#d8d4c8', '#6a4a7a'][Math.floor(h * 5)];
        this.box(x + 0.3, y + 0.35, x + 0.7, y + 0.7, 0, 6 + h * 8, faces(c));
        break;
      }
      case O.BARREL:
        this.box(x + 0.25, y + 0.25, x + 0.75, y + 0.75, 0, 26, faces('#7a4a2a'));
        break;
      case O.BARRIER:
        this.box(x + 0.05, y + 0.3, x + 0.95, y + 0.7, 0, 14, faces('#b5a47a'));
        break;
      case O.CORPSE: {
        ctx.fillStyle = 'rgba(95,6,6,0.75)';
        ctx.beginPath(); ctx.ellipse(isoX(x + 0.5, y + 0.5), isoY(x + 0.5, y + 0.5), 22, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4a4a55';
        ctx.fillRect(isoX(x + 0.5, y + 0.5) - 14, isoY(x + 0.5, y + 0.5) - 5, 22, 8);
        ctx.fillStyle = '#d8b090';
        ctx.beginPath(); ctx.arc(isoX(x + 0.5, y + 0.5) + 11, isoY(x + 0.5, y + 0.5) - 2, 5, 0, Math.PI * 2); ctx.fill();
        break;
      }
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
      case O.PUMP: this.box(x + 0.25, y + 0.3, x + 0.75, y + 0.7, 0, 30, faces('#c0392b')); break;
      case O.TENT: this.box(x - 0.3, y + 0.05, x + 1.3, y + 0.95, 0, 22, faces('#5a6440')); break;
      case O.MILCRATE: this.box(x + 0.1, y + 0.2, x + 0.9, y + 0.8, 0, 11, faces('#4a5434')); break;
      case O.HELIWRECK: {
        this.box(x - 0.9, y + 0.1, x + 1.6, y + 0.9, 0, 26, faces('#4a5236'));
        this.box(x + 1.1, y + 0.2, x + 1.6, y + 0.8, 10, 24, faces('#2a3a4a'));
        this.box(x - 2.2, y + 0.4, x - 0.9, y + 0.6, 12, 18, faces('#454c32'));
        break;
      }
      case O.HOCHSITZ: {
        for (const [dx, dy] of [[0.1, 0.1], [0.8, 0.1], [0.1, 0.8], [0.8, 0.8]]) this.box(x + dx, y + dy, x + dx + 0.1, y + dy + 0.1, 0, 46, faces('#6a4a2a'));
        this.box(x + 0.05, y + 0.05, x + 0.95, y + 0.95, 46, 60, faces('#7a5a34'));
        this.box(x, y, x + 1, y + 1, 66, 69, faces('#4a3a2a'));
        break;
      }
      case O.SANDBAG: this.box(x + 0.05, y + 0.3, x + 0.95, y + 0.7, 0, 12, faces('#7a7450')); break;
      case O.CRATE: {
        this.box(x + 0.1, y + 0.1, x + 0.9, y + 0.9, 0, 14, faces('#5a6a3a'));
        this.box(x + 0.08, y + 0.08, x + 0.92, y + 0.92, 9, 11, faces('#2a2a2a'));
        break;
      }
      case O.SLEIGH: {
        if (!this.q.castShadows) this.shadowAt(x + 0.5, y + 0.5, 50, 24, 0.3);
        this.box(x - 0.3, y + 0.1, x + 1.2, y + 0.9, 0, 14, faces('#b01818'));
        this.box(x - 0.3, y + 0.1, x + 0.05, y + 0.9, 14, 26, faces('#9a1414'));
        this.box(x - 0.32, y + 0.08, x + 1.22, y + 0.92, 14, 16, faces('#d8b040'));
        this.box(x + 0.4, y + 0.3, x + 0.7, y + 0.6, 16, 24, faces('#2e8a3a'));
        this.box(x + 0.75, y + 0.35, x + 1.0, y + 0.65, 16, 22, faces('#2a5aa8'));
        break;
      }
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
        // window sill
        if (horiz) this.box(x + 0.04, y + t0 - 0.05, x + 0.96, y + t1 + 0.1, 20, 23, faces('#e8e2d4'));
        else this.box(x + t0 - 0.05, y + 0.04, x + t1 + 0.1, y + 0.96, 20, 23, faces('#e8e2d4'));
        if (o === O.WINDOW) {
          thin(0.08, 0.92, 23, 46, glass);
          const frame = faces('#f0ece2');
          thin(0.47, 0.53, 23, 46, frame, 0.43, 0.57);
          thin(0.08, 0.92, 33.5, 35.5, frame, 0.43, 0.57);
        }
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
    const i = w.idx(x, y);
    const bio = w.biome[i];
    const h = hash2(x, y, w.seed + 5);
    const h3 = hash2(x, y, w.seed + 11);
    const cx = isoX(x + 0.5, y + 0.5), cy = isoY(x + 0.5, y + 0.5);
    const tall = 0.85 + h * 0.35;
    const wind = Math.sin(this.windTime * 1.1 + x * 0.7 + y * 0.3) * 2.2 + Math.sin(this.windTime * 2.3 + h * 9) * 0.8;
    // which kind of tree grows here
    let kind: 'fichte' | 'kiefer' | 'eiche' | 'birke' | 'pappel' | 'tot';
    if (w.terrain[i] === T.SWAMP || (bio === B.MOOR && h3 < 0.6)) kind = 'tot';
    else if (bio === B.TAIGA) kind = h3 < 0.85 ? 'fichte' : 'birke';
    else if (bio === B.BIRKENWALD) kind = h3 < 0.75 ? 'birke' : 'eiche';
    else if (bio === B.FELSEN) kind = 'kiefer';
    else if (bio === B.STEPPE) kind = h3 < 0.5 ? 'pappel' : 'eiche';
    else if (bio === B.HEIDE) kind = h3 < 0.5 ? 'kiefer' : 'birke';
    else kind = h3 < 0.4 ? 'fichte' : 'eiche';
    // soft shadow
    if (!this.q.castShadows) {
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.beginPath(); ctx.ellipse(cx + 14, cy + 4, 34, 15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 10, cy + 3, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath(); ctx.ellipse(cx, cy, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
    }
    const trunk = (col: string, hgt: number, wdt = 5) => {
      ctx.fillStyle = shade(col, 0.04);
      ctx.beginPath();
      ctx.moveTo(cx - wdt, cy);
      ctx.lineTo(cx - wdt * 0.6 + wind * 0.3, cy - hgt);
      ctx.lineTo(cx + wind * 0.3, cy - hgt);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = shade(col, -0.16);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + wind * 0.3, cy - hgt);
      ctx.lineTo(cx + wdt * 0.6 + wind * 0.3, cy - hgt);
      ctx.lineTo(cx + wdt, cy);
      ctx.closePath();
      ctx.fill();
    };
    const blob = (dx: number, dy: number, r: number, c: string) => {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2); ctx.fill();
    };
    switch (kind) {
      case 'fichte':
      case 'kiefer': {
        const spruce = kind === 'fichte';
        trunk(spruce ? '#4a3420' : '#7a4a2a', 30 * tall, 4.5);
        const layers = spruce ? 5 : 3;
        const top = cy - (spruce ? 100 : 80) * tall;
        for (let k = 0; k < layers; k++) {
          const t0 = k / layers;
          const baseY = cy - 24 * tall - (layers - 1 - k) * (spruce ? 15 : 14) * tall;
          const half = (spruce ? 30 : 26) * tall * (0.45 + (k + 1) / layers * 0.55);
          const sw = wind * (1 - t0 * 0.6);
          const green = spruce ? '#2c5530' : '#3a6232';
          const peakY = Math.max(top, baseY - (spruce ? 32 : 26) * tall);
          // dark side, light side and a jagged lower edge
          ctx.fillStyle = shade(green, -0.05 + (h - 0.5) * 0.04);
          ctx.beginPath();
          ctx.moveTo(cx - half + sw, baseY);
          for (let j = 1; j < 6; j++) ctx.lineTo(cx - half + sw + (half * 2 * j) / 6, baseY + (j % 2 ? 5 : 0));
          ctx.lineTo(cx + half + sw, baseY);
          ctx.lineTo(cx + sw * 1.4, peakY);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = shade(green, 0.07);
          ctx.beginPath(); ctx.moveTo(cx - half + sw, baseY); ctx.lineTo(cx + sw * 1.4, peakY); ctx.lineTo(cx + sw * 0.7 - half * 0.1, baseY + 2); ctx.closePath(); ctx.fill();
          if (bio === B.TAIGA) {
            // a little snow on the branches up north
            ctx.fillStyle = 'rgba(240,245,250,0.85)';
            ctx.beginPath(); ctx.moveTo(cx - half * 0.5 + sw, baseY - 6); ctx.lineTo(cx + sw * 1.4, peakY); ctx.lineTo(cx + half * 0.35 + sw, baseY - 8); ctx.closePath(); ctx.fill();
          }
        }
        break;
      }
      case 'birke': {
        // white bark with black marks, light airy leaves
        const ht = 46 * tall;
        trunk('#e8e4da', ht, 3.5);
        ctx.fillStyle = '#2a2a2a';
        for (let k = 0; k < 5; k++) ctx.fillRect(cx - 3 + (k % 2) * 3 + wind * 0.3 * (k / 5), cy - 6 - k * 8, 3, 1.5);
        const top = -ht - 8;
        const g = shade('#7fae4a', (h - 0.5) * 0.08);
        blob(-12 + wind, top + 12, 13 * tall, shade(g, -0.12));
        blob(11 + wind, top + 10, 12 * tall, shade(g, -0.12));
        blob(wind * 1.2, top - 2, 16 * tall, g);
        blob(-6 + wind * 1.3, top - 12, 10 * tall, shade(g, 0.08));
        blob(7 + wind * 1.3, top - 6, 8 * tall, shade(g, 0.12));
        break;
      }
      case 'pappel': {
        trunk('#6a5038', 24 * tall, 4);
        const g = shade('#4f7a35', (h - 0.5) * 0.08);
        ctx.fillStyle = shade(g, -0.1);
        ctx.beginPath(); ctx.ellipse(cx + wind * 1.2, cy - 62 * tall, 13 * tall, 44 * tall, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = shade(g, 0.08);
        ctx.beginPath(); ctx.ellipse(cx - 4 + wind * 1.4, cy - 68 * tall, 7 * tall, 34 * tall, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'tot': {
        // a dead, grey tree in the bog
        trunk('#5a5248', 52 * tall, 4.5);
        ctx.strokeStyle = '#5a5248';
        ctx.lineCap = 'round';
        const br = (x0: number, y0: number, x1: number, y1: number, wdt: number) => { ctx.lineWidth = wdt; ctx.beginPath(); ctx.moveTo(cx + x0, cy + y0); ctx.lineTo(cx + x1 + wind * 0.5, cy + y1); ctx.stroke(); };
        br(0, -38 * tall, -18, -60 * tall, 3);
        br(0, -46 * tall, 16, -70 * tall, 2.5);
        br(-10, -50 * tall, -22, -54 * tall, 1.5);
        br(8, -58 * tall, 6, -78 * tall, 1.5);
        break;
      }
      default: {
        // round, full oak with light from the top left
        trunk('#5a3d22', 36 * tall, 5.5);
        const top = -64 * tall;
        const base = shade('#3f7a35', (h - 0.5) * 0.08);
        blob(-16 + wind * 0.8, top + 14, 19 * tall, shade(base, -0.14));
        blob(16 + wind * 0.8, top + 14, 18 * tall, shade(base, -0.16));
        blob(0 + wind, top + 4, 24 * tall, shade(base, -0.06));
        blob(-10 + wind * 1.1, top - 8, 16 * tall, base);
        blob(10 + wind * 1.1, top - 4, 14 * tall, shade(base, 0.02));
        blob(-7 + wind * 1.2, top - 14, 10 * tall, shade(base, 0.1));
        blob(4 + wind * 1.2, top - 16, 7 * tall, shade(base, 0.16));
        if (h < 0.2 && bio !== B.STEPPE) { ctx.fillStyle = '#c0353d'; for (let k = 0; k < 4; k++) ctx.fillRect(cx - 12 + k * 7 + wind, cy + top + (k % 2) * 8, 3, 3); }
      }
    }
  }

  private drawPlant(w: World, x: number, y: number, o: number) {
    const { ctx } = this;
    const i = w.idx(x, y);
    const bio = w.biome[i];
    const h = hash2(x, y, w.seed + 5);
    const cx = isoX(x + 0.5, y + 0.5), cy = isoY(x + 0.5, y + 0.5);
    const wind = (k: number) => Math.sin(this.windTime * 1.6 + x * 0.9 + y * 0.4 + k) * 1.8;
    const rnd = (k: number) => hash2(x * 5 + k, y * 3 - k, w.seed + 66);
    ctx.lineCap = 'round';
    if (o === O.REEDS) {
      for (let k = 0; k < 7; k++) {
        const px = cx + (rnd(k) - 0.5) * 26, py = cy + (rnd(k + 9) - 0.5) * 12, ht = 18 + rnd(k + 3) * 14;
        ctx.strokeStyle = k % 2 ? '#6a7a3a' : '#7f8f45';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + wind(k) * 0.5, py - ht / 2, px + wind(k), py - ht); ctx.stroke();
        if (k % 2 === 0) { ctx.fillStyle = '#5a3a22'; ctx.beginPath(); ctx.ellipse(px + wind(k), py - ht, 2, 4.5, 0, 0, Math.PI * 2); ctx.fill(); }
      }
      return;
    }
    if (o === O.FLOWERS) {
      if (bio === B.STEPPE) {
        // sunflowers turned towards the viewer
        for (let k = 0; k < 4; k++) {
          const px = cx + (rnd(k) - 0.5) * 30, py = cy + (rnd(k + 9) - 0.5) * 14, ht = 26 + rnd(k + 3) * 12;
          ctx.strokeStyle = '#4f7a2a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + wind(k), py - ht); ctx.stroke();
          ctx.fillStyle = '#5f8a32';
          ctx.beginPath(); ctx.ellipse(px - 4, py - ht * 0.45, 4, 2, -0.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#f2c230';
          for (let j = 0; j < 10; j++) { const a = (j / 10) * Math.PI * 2; ctx.beginPath(); ctx.ellipse(px + wind(k) + Math.cos(a) * 5, py - ht + Math.sin(a) * 5, 3, 1.6, a, 0, Math.PI * 2); ctx.fill(); }
          ctx.fillStyle = '#5a3a1a';
          ctx.beginPath(); ctx.arc(px + wind(k), py - ht, 3.5, 0, Math.PI * 2); ctx.fill();
        }
      } else if (bio === B.HEIDE) {
        // heather clumps
        for (let k = 0; k < 5; k++) {
          const px = cx + (rnd(k) - 0.5) * 30, py = cy + (rnd(k + 9) - 0.5) * 14;
          ctx.fillStyle = '#5a6a3a';
          ctx.beginPath(); ctx.ellipse(px, py - 3, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = k % 2 ? '#9a5aa8' : '#b67ac2';
          for (let j = 0; j < 6; j++) ctx.fillRect(px - 6 + rnd(j + k * 7) * 12 + wind(k) * 0.3, py - 9 + rnd(j + k * 3) * 6, 2.4, 2.4);
        }
      } else {
        // wild flowers
        const cols = ['#f2e36b', '#e98bb3', '#ffffff', '#8ab4f0', '#e05a4a'];
        for (let k = 0; k < 6; k++) {
          const px = cx + (rnd(k) - 0.5) * 30, py = cy + (rnd(k + 9) - 0.5) * 14, ht = 6 + rnd(k + 3) * 7;
          ctx.strokeStyle = '#5a8a35'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + wind(k) * 0.5, py - ht); ctx.stroke();
          ctx.fillStyle = cols[Math.floor(rnd(k + 20) * cols.length)];
          ctx.beginPath(); ctx.arc(px + wind(k) * 0.5, py - ht, 2.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      return;
    }
    if (o === O.ROCK) {
      // a boulder: lit top, darker sides
      const r = 16 + h * 10;
      const col = bio === B.TAIGA ? '#8a8a88' : '#8f8a80';
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(cx + 5, cy + 2, r * 1.1, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      const pts: number[][] = [];
      for (let k = 0; k < 8; k++) {
        const a = Math.PI + (k / 7) * Math.PI;
        const rr = r * (0.8 + rnd(k) * 0.35);
        pts.push([cx + Math.cos(a) * rr, cy - 4 + Math.sin(a) * rr * 0.9]);
      }
      ctx.fillStyle = shade(col, -0.12);
      ctx.beginPath(); ctx.moveTo(cx - r, cy); for (const [px, py] of pts) ctx.lineTo(px, py); ctx.lineTo(cx + r, cy); ctx.quadraticCurveTo(cx, cy + r * 0.35, cx - r, cy); ctx.fill();
      ctx.fillStyle = shade(col, 0.06);
      ctx.beginPath(); ctx.moveTo(pts[1][0], pts[1][1]); for (let k = 2; k < 6; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.lineTo(cx, cy - r * 0.2); ctx.closePath(); ctx.fill();
      if (bio === B.TAIGA) { ctx.fillStyle = 'rgba(240,245,250,0.9)'; ctx.beginPath(); ctx.ellipse(cx - 2, pts[4][1] + 3, r * 0.45, 4, 0, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillStyle = 'rgba(90,130,60,0.6)'; ctx.beginPath(); ctx.ellipse(cx - r * 0.3, pts[3][1] + 5, 5, 2.5, 0, 0, Math.PI * 2); ctx.fill(); }
      return;
    }
    if (o === O.LOG) {
      // a fallen trunk
      const along = h < 0.5;
      const bark = faces(w.terrain[i] === T.SAND ? '#a89a80' : '#6a4a2a');
      if (along) this.box(x + 0.05, y + 0.38, x + 0.95, y + 0.62, 0, 12, bark);
      else this.box(x + 0.38, y + 0.05, x + 0.62, y + 0.95, 0, 12, bark);
      const ex = along ? x + 0.95 : x + 0.5, ey = along ? y + 0.5 : y + 0.95;
      ctx.fillStyle = '#c9a070';
      ctx.beginPath(); ctx.ellipse(isoX(ex, ey), isoY(ex, ey) - 6, 5, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#8a6a40'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(isoX(ex, ey), isoY(ex, ey) - 6, 2.5, 3, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }

  private drawCar(w: World, x: number, y: number) {
    const h = hash2(x, y, w.seed + 5);
    const burning = hash2(x, y, w.seed + 99) < 0.22;
    const colors = ['#8a2d24', '#3d5a80', '#c9c1a8', '#4a6b3a', '#6b6b6b', '#d1a13a'];
    const c = burning ? '#3a3330' : colors[Math.floor(h * colors.length)];
    const along = w.t(x - 1, y) === w.t(x, y) && w.t(x + 1, y) === w.t(x, y);
    if (!this.q.castShadows) this.shadowAt(x + 0.55, y + 0.55, 40, 20, 0.3);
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
    if (burning) this.drawFire(x + 0.5, y + 0.5, 30);
  }

  /** flickering flames with a column of smoke */
  private drawFire(fx: number, fy: number, base: number) {
    const { ctx } = this;
    this.fires.push({ x: fx, y: fy });
    const sx = isoX(fx, fy), sy = isoY(fx, fy) - base;
    const t = this.time;
    // smoke rising and drifting
    for (let k = 0; k < 7; k++) {
      const ph = (t * 0.35 + k / 7) % 1;
      const r = 8 + ph * 26;
      ctx.fillStyle = `rgba(45,42,40,${0.45 * (1 - ph)})`;
      ctx.beginPath(); ctx.arc(sx + ph * 30 + Math.sin(t + k) * 4, sy - 20 - ph * 130, r, 0, Math.PI * 2); ctx.fill();
    }
    // flames
    for (let k = 0; k < 6; k++) {
      const fl = Math.sin(t * 11 + k * 1.7) * 0.5 + 0.5;
      const hgt = 18 + fl * 16 + (k % 3) * 5;
      const off = (k - 2.5) * 5;
      const g = ctx.createLinearGradient(sx, sy, sx, sy - hgt);
      g.addColorStop(0, 'rgba(255,220,120,0.95)');
      g.addColorStop(0.5, 'rgba(255,120,30,0.85)');
      g.addColorStop(1, 'rgba(200,40,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx + off - 6, sy);
      ctx.quadraticCurveTo(sx + off - 5, sy - hgt * 0.6, sx + off + Math.sin(t * 9 + k) * 3, sy - hgt);
      ctx.quadraticCurveTo(sx + off + 5, sy - hgt * 0.6, sx + off + 6, sy);
      ctx.closePath();
      ctx.fill();
    }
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
    const poly = (pts: number[][], fill: string | CanvasGradient, stroke?: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
    };
    const lines = (a: number[], bb: number[], c: number[], d: number[], n: number, col: string) => {
      // n rows of roof tiles parallel to a-b, between edge a-b and edge d-c, with staggered joints
      const rows = n * 2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const len = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
      const cols = Math.max(4, Math.round(len / 9));
      for (let k = 1; k <= rows; k++) {
        const t = k / rows, t0 = (k - 1) / rows;
        const p0 = [a[0] + (d[0] - a[0]) * t, a[1] + (d[1] - a[1]) * t], p1 = [bb[0] + (c[0] - bb[0]) * t, bb[1] + (c[1] - bb[1]) * t];
        if (k < rows) { ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); }
        if (b.style === 'holz') continue;
        const q0 = [a[0] + (d[0] - a[0]) * t0, a[1] + (d[1] - a[1]) * t0], q1 = [bb[0] + (c[0] - bb[0]) * t0, bb[1] + (c[1] - bb[1]) * t0];
        for (let j = 0; j < cols; j++) {
          const u = (j + (k % 2) * 0.5) / cols;
          if (u <= 0 || u >= 1) continue;
          ctx.moveTo(q0[0] + (q1[0] - q0[0]) * u, q0[1] + (q1[1] - q0[1]) * u);
          ctx.lineTo(p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u);
        }
      }
      ctx.stroke();
    };
    /** a roof slope lit more brightly near the ridge */
    const slope = (pts: number[][], ridgeA: number, ridgeB: number, eaveA: number, eaveB: number, light: number) => {
      const r = [(pts[ridgeA][0] + pts[ridgeB][0]) / 2, (pts[ridgeA][1] + pts[ridgeB][1]) / 2];
      const e2 = [(pts[eaveA][0] + pts[eaveB][0]) / 2, (pts[eaveA][1] + pts[eaveB][1]) / 2];
      const g = ctx.createLinearGradient(r[0], r[1], e2[0], e2[1]);
      g.addColorStop(0, shade(b.roof, light + 0.08));
      g.addColorStop(1, shade(b.roof, light - 0.08));
      return g;
    };
    const wall = WALL_STYLE[b.style];
    const dark = shade(b.roof, -0.22);
    if (b.w >= b.h) {
      // ridge runs along x
      const ym = (y0 + y1) / 2, zr = base + rise;
      const back = [P(x0, y0, base), P(x1, y0, base), P(x1, ym, zr), P(x0, ym, zr)];
      const front = [P(x0, ym, zr), P(x1, ym, zr), P(x1, y1, base), P(x0, y1, base)];
      const gable = [P(b.x + b.w, b.y, base), P(b.x + b.w, b.y + b.h, base), P(b.x + b.w, ym, zr - 3)];
      poly(back, slope(back, 2, 3, 0, 1, 0.1), dark);
      lines(back[0], back[1], back[2], back[3], Math.max(3, b.h), 'rgba(0,0,0,0.15)');
      poly(gable, shade(wall.fill, -0.12));
      poly(front, slope(front, 0, 1, 2, 3, -0.04), dark);
      lines(front[3], front[2], front[1], front[0], Math.max(3, b.h), 'rgba(0,0,0,0.18)');
      ctx.strokeStyle = shade(b.roof, -0.3); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(front[0][0], front[0][1]); ctx.lineTo(front[1][0], front[1][1]); ctx.stroke();
    } else {
      // ridge runs along y
      const xm = (x0 + x1) / 2, zr = base + rise;
      const back = [P(x0, y0, base), P(xm, y0, zr), P(xm, y1, zr), P(x0, y1, base)];
      const front = [P(xm, y0, zr), P(x1, y0, base), P(x1, y1, base), P(xm, y1, zr)];
      const gable = [P(b.x, b.y + b.h, base), P(b.x + b.w, b.y + b.h, base), P(xm, b.y + b.h, zr - 3)];
      poly(back, slope(back, 1, 2, 0, 3, 0.04), dark);
      lines(back[0], back[3], back[2], back[1], Math.max(3, b.w), 'rgba(0,0,0,0.15)');
      poly(gable, shade(wall.fill, -0.05));
      poly(front, slope(front, 0, 3, 1, 2, -0.12), dark);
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

  private drawPerson(cx: number, cy: number, angle: number, o: {
    body: string; pants: string; skin: string; hair: string; anim: number; moving: boolean; zombie: boolean;
    weapon?: string | null; swing?: number; muzzle?: boolean; hit?: number; lunge?: number; headless?: boolean; oneArm?: boolean; shadow?: boolean;
  }) {
    const { ctx } = this;
    // facing direction on screen
    const ca = Math.cos(angle), sa = Math.sin(angle);
    let fx = ca - sa, fy = (ca + sa) / 2;
    const fl = Math.hypot(fx, fy) || 1;
    fx /= fl; fy /= fl;
    const away = fy < -0.1; // back turned to the camera
    const flash = (c: string) => (o.hit && o.hit > 0 ? shade(c, 0.35) : c);
    const body = flash(o.body), pants = flash(o.pants), skin = flash(o.skin);
    if (o.shadow !== false) {
      const big = !this.q.castShadows;
      ctx.fillStyle = big ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(cx, cy, big ? 13 : 9, big ? 6.5 : 4, 0, 0, Math.PI * 2); ctx.fill();
    }
    const ph = o.anim * 5.5;
    const step = o.moving ? Math.sin(ph) : 0;
    const bob = o.moving ? Math.abs(Math.cos(ph)) * 1.6 : Math.sin(this.time * 2 + cx) * 0.5;
    const lunge = (o.lunge ?? 0) > 0 ? Math.sin(((o.lunge ?? 0) / 0.3) * Math.PI) * 6 : 0;
    const lean = (o.zombie ? 3 : 0) + lunge;
    const sway = o.zombie ? Math.sin(this.time * 1.7 + cx * 0.1) * 1.5 : 0;
    const hipY = cy - 17 + bob * 0.3, shY = cy - 34 + bob;
    const shX = cx + fx * lean * 0.6 + sway * 0.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // legs: feet swing along the facing direction
    const leg = (side: number, swing: number) => {
      const hx = cx + side * 3.5, fxp = hx + fx * swing * 5, fyp = cy - 1 + fy * swing * 2.5 - Math.max(0, swing) * 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(hx, hipY); ctx.lineTo(fxp, fyp); ctx.stroke();
      ctx.strokeStyle = pants;
      ctx.lineWidth = 5.2;
      ctx.beginPath(); ctx.moveTo(hx, hipY); ctx.lineTo(fxp, fyp); ctx.stroke();
      ctx.fillStyle = '#1d1d1d';
      ctx.beginPath(); ctx.ellipse(fxp + fx * 1.5, fyp + 0.5, 3.6, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    };
    leg(-1, o.zombie ? step * 0.7 : step);
    leg(1, o.zombie ? -step * 0.5 : -step);
    // arms
    const armW = 4.4;
    const handFront = { x: shX + fx * 13, y: shY + 9 + fy * 5 };
    const arm = (side: number) => {
      const sx = shX + side * 6.5, sy = shY + 2;
      let hx: number, hy: number;
      if (o.zombie) {
        const reach = 14 + Math.sin(o.anim * 3 + side) * 2 + lunge * 1.5;
        hx = sx + fx * reach; hy = sy + 2 + fy * reach * 0.5 + side * 1.5;
      } else if (o.weapon) {
        hx = handFront.x + side * 2; hy = handFront.y;
      } else {
        const sw = -step * side;
        hx = sx + fx * sw * 5 + side * 1.5; hy = sy + 13 + fy * sw * 2;
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = armW + 1.6;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.strokeStyle = o.zombie ? skin : body;
      ctx.lineWidth = armW;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(hx, hy, 2.5, 0, Math.PI * 2); ctx.fill();
    };
    const arms = () => {
      if (o.weapon && !o.zombie) this.drawWeapon(o.weapon, handFront.x, handFront.y, fx, fy, o.swing ?? 0, !!o.muzzle);
      arm(-1);
      if (o.oneArm) {
        // torn-off arm: a bloody stump
        ctx.fillStyle = settings.gore === 'aus' ? body : '#7a0b0b';
        ctx.beginPath(); ctx.arc(shX + 7, shY + 3, 3, 0, Math.PI * 2); ctx.fill();
      } else arm(1);
    };
    if (away) arms();
    // torso, wider at the shoulders, with light from the left
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(shX - 8, shY);
    ctx.quadraticCurveTo(shX, shY - 3, shX + 8, shY);
    ctx.lineTo(cx + 6.5, hipY);
    ctx.quadraticCurveTo(cx, hipY + 2, cx - 6.5, hipY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.moveTo(shX - 7, shY + 1); ctx.lineTo(shX - 2, shY); ctx.lineTo(cx - 2, hipY - 1); ctx.lineTo(cx - 5.5, hipY - 1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.moveTo(shX + 7, shY + 1); ctx.lineTo(shX + 3, shY); ctx.lineTo(cx + 2, hipY - 1); ctx.lineTo(cx + 5.5, hipY - 1); ctx.closePath(); ctx.fill();
    if (o.zombie && settings.gore !== 'aus') {
      // torn, bloody clothes
      ctx.fillStyle = 'rgba(120,10,10,0.7)';
      ctx.beginPath(); ctx.ellipse(shX + 2, shY + 7, 3, 4, 0.3, 0, Math.PI * 2); ctx.fill();
    }
    // head
    const hx = shX + fx * 1.5 + (o.zombie ? Math.sin(this.time * 1.3 + cx) * 1.2 : 0);
    const hy = shY - 7 + (o.zombie ? 1.5 : 0);
    if (o.headless) {
      ctx.fillStyle = settings.gore === 'aus' ? skin : '#7a0b0b';
      ctx.beginPath(); ctx.ellipse(shX, shY - 1, 4.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(hx, hy, 6.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = o.hair;
      ctx.beginPath();
      if (away) ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      else ctx.arc(hx - fx * 1.5, hy - 1, 7, Math.PI * 1.02, Math.PI * 1.98);
      ctx.fill();
      if (!away) {
        const ex = hx + fx * 3, ey = hy + 0.5;
        ctx.fillStyle = o.zombie ? '#f0e8a0' : '#222';
        ctx.fillRect(ex - 3, ey, 2, 2);
        ctx.fillRect(ex + 1.5, ey, 2, 2);
        if (o.zombie) {
          // open mouth
          ctx.fillStyle = '#3a0a0a';
          ctx.fillRect(ex - 1.5, ey + 3, 3.5, lunge > 1 ? 3 : 1.5);
        }
      }
    }
    if (!away) arms();
  }

  private drawWeapon(id: string, hx: number, hy: number, fx: number, fy: number, swing: number, muzzle: boolean) {
    const { ctx } = this;
    const w = ITEMS[id];
    let a = Math.atan2(fy, fx);
    if (swing > 0 && w.kind !== 'gun') a += (swing / 0.25 - 0.5) * 2.2;
    const recoil = w.kind === 'gun' && muzzle ? -3 : 0;
    const dx = Math.cos(a), dy = Math.sin(a) * 0.7;
    const len = w.kind === 'gun' ? (id === 'flinte' ? 22 : 11) : Math.min(30, (w.reach ?? 1) * 20);
    const lift = w.kind === 'gun' ? 0 : -10;
    const bx = hx + dx * recoil, by = hy + dy * recoil;
    ctx.lineCap = 'round';
    const tx = bx + dx * len, ty = by + dy * len + lift;
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = w.kind === 'gun' ? 6 : 5;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = w.kind === 'gun' ? '#2a2a2a' : ['axt', 'schaufel', 'schlaeger', 'hammer'].includes(id) ? '#8a6038' : '#a8aeb4';
    ctx.lineWidth = w.kind === 'gun' ? 4 : 3;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    if (id === 'axt') { ctx.fillStyle = '#c0c6cb'; ctx.beginPath(); ctx.moveTo(tx, ty - 5); ctx.lineTo(tx + 7 * Math.sign(dx || 1), ty - 2); ctx.lineTo(tx + 6 * Math.sign(dx || 1), ty + 5); ctx.lineTo(tx, ty + 3); ctx.closePath(); ctx.fill(); }
    if (id === 'schaufel') { ctx.fillStyle = '#8a9096'; ctx.beginPath(); ctx.ellipse(tx, ty, 4, 6, a, 0, Math.PI * 2); ctx.fill(); }
    if (id === 'hammer') { ctx.fillStyle = '#555'; ctx.fillRect(tx - 4, ty - 2, 8, 4); }
    if (muzzle) {
      const g = ctx.createRadialGradient(tx + dx * 5, ty + dy * 5, 1, tx + dx * 5, ty + dy * 5, 11);
      g.addColorStop(0, 'rgba(255,255,220,1)');
      g.addColorStop(0.4, 'rgba(255,200,80,0.9)');
      g.addColorStop(1, 'rgba(255,120,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(tx + dx * 5, ty + dy * 5, 11, 0, Math.PI * 2); ctx.fill();
    }
  }

  private zombieLook(look: number) {
    const shirts = ['#5a6b7a', '#7a5a4a', '#4a5a3a', '#6b4a5a', '#8a8a7a', '#3a4a6a', '#7a6a3a', '#5a3a3a', '#8a4a3a', '#3a5a5a'];
    const pants = ['#2f3640', '#3d3326', '#2b3a2b', '#45403a', '#3a2f45'];
    const skins = ['#c4bca8', '#b2b6ac', '#bcb0a0', '#a8aeac', '#c0b494'];
    const hairs = ['#2a2018', '#4a3a28', '#777', '#1a1a1a', '#6b4a2a'];
    const o = {
      body: shirts[look % shirts.length], pants: pants[(look >> 2) % pants.length],
      skin: skins[(look >> 3) % skins.length], hair: hairs[(look >> 5) % hairs.length],
      oneArm: (look >> 11) % 7 === 0,
    };
    const kind = zombieKind(look);
    if (kind === 'schreier') { o.body = '#d8d2c4'; o.pants = '#cfc8b8'; o.hair = '#b8b4ac'; }
    else if (kind === 'sprinter') { o.body = ['#2a6ab0', '#c03030', '#e0e0e0'][look % 3]; }
    else if (kind === 'spucker') { o.skin = '#a8b072'; o.body = '#6a6a5a'; }
    else if (kind === 'aufgedunsen') { o.skin = '#9e92a0'; o.body = '#bcb4a0'; }
    else if (kind === 'brennend') { o.skin = '#3a2a20'; o.body = '#1c1612'; o.pants = '#1c1612'; o.hair = '#1a1a1a'; }
    else if (kind === 'feuerwehr') { o.body = '#b89a4a'; o.pants = '#a88a40'; o.hair = '#c02020'; }
    else if (kind === 'sturm') { o.body = '#1a1c20'; o.pants = '#22252a'; o.hair = '#0e1012'; }
    else if (kind === 'braut') { o.body = '#ece6da'; o.pants = '#e4ddd0'; o.hair = '#4a3020'; }
    else if (kind === 'priester') { o.body = '#151515'; o.pants = '#151515'; o.hair = '#8a8a8a'; }
    else if (kind === 'polizist') { o.body = '#2c3c5c'; o.pants = '#1e2430'; o.hair = '#1a2236'; }
    else if (kind === 'arbeiter') { o.body = '#e0761a'; o.pants = '#3a3e44'; }
    else if (kind === 'arzt') { o.body = '#e6e6e0'; o.pants = '#8aa6ae'; }
    else if (kind === 'soldat') { o.body = '#5a6040'; o.pants = '#4a5038'; o.hair = '#4a5034'; }
    return o;
  }

  private drawZombie(zb: Zombie) {
    const lk = this.zombieLook(zb.look);
    if (zb.armOff) lk.oneArm = true;
    const cx = isoX(zb.x, zb.y), cy = isoY(zb.x, zb.y);
    this.drawPerson(cx, cy, zb.angle, {
      ...lk, anim: zb.anim * 0.55, moving: zb.state !== 'idle', zombie: true, hit: zb.hitT, lunge: zb.lunge, headless: zb.headless,
    });
    const { ctx } = this;
    if (zb.hp < zb.maxHp) {
      const f = Math.max(0, zb.hp / zb.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx - 11, cy - 60, 22, 4);
      ctx.fillStyle = f > 0.5 ? '#c9b03a' : '#c9452f';
      ctx.fillRect(cx - 11, cy - 60, 22 * f, 4);
    }
  }

  private drawCorpse(zb: Zombie) {
    const { ctx } = this;
    const lk = this.zombieLook(zb.look);
    const cx = isoX(zb.x, zb.y), cy = isoY(zb.x, zb.y);
    const fall = Math.min(1, zb.deadT / 0.45);
    if (fall < 1) {
      // still falling over
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(zb.fallDir * fall * fall * 1.45);
      this.drawPerson(0, 0, zb.angle, { ...lk, anim: 0, moving: false, zombie: true, headless: zb.headless, shadow: false });
      ctx.restore();
      return;
    }
    // lying flat, in a pool of blood that slowly spreads
    const ang = zb.fallDir > 0 ? 0.35 : Math.PI - 0.35;
    const alpha = Math.max(0.4, 1 - zb.deadT / 900);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (settings.gore !== 'aus') {
      const pool = Math.min(1, 0.3 + zb.deadT * 0.18) * (settings.gore === 'extrem' ? 1.35 : 1);
      ctx.fillStyle = 'rgba(95,6,6,0.75)';
      ctx.beginPath(); ctx.ellipse(cx + Math.cos(ang) * 6, cy + 1, 24 * pool, 11 * pool, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(140,16,16,0.5)';
      ctx.beginPath(); ctx.ellipse(cx + Math.cos(ang) * 4, cy, 14 * pool, 6 * pool, 0, 0, Math.PI * 2); ctx.fill();
    }
    const dx = Math.cos(ang), dy = Math.sin(ang) * 0.5;
    ctx.lineCap = 'round';
    // legs
    ctx.strokeStyle = lk.pants;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - dx * 4, cy - dy * 4 - 3); ctx.lineTo(cx - dx * 18 - 3, cy - dy * 18 - 4);
    ctx.moveTo(cx - dx * 4, cy - dy * 4 - 1); ctx.lineTo(cx - dx * 17 + 2, cy - dy * 17 + 2);
    ctx.stroke();
    // torso
    ctx.strokeStyle = lk.body;
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(cx - dx * 4, cy - dy * 4 - 3); ctx.lineTo(cx + dx * 9, cy + dy * 9 - 4); ctx.stroke();
    // arms flung out
    ctx.strokeStyle = lk.skin;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + dx * 7, cy + dy * 7 - 8); ctx.lineTo(cx + dx * 12 - 4, cy + dy * 12 - 15);
    if (!lk.oneArm) { ctx.moveTo(cx + dx * 7, cy + dy * 7); ctx.lineTo(cx + dx * 15, cy + dy * 15 + 5); }
    ctx.stroke();
    // head, or what is left of the neck
    const hx = cx + dx * 16, hy = cy + dy * 16 - 4;
    if (zb.headless) {
      ctx.fillStyle = settings.gore === 'aus' ? lk.skin : '#7a0b0b';
      ctx.beginPath(); ctx.ellipse(hx - dx * 2, hy, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = lk.skin;
      ctx.beginPath(); ctx.arc(hx, hy, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = lk.hair;
      ctx.beginPath(); ctx.arc(hx + dx * 1.5, hy - 1, 6.2, Math.PI * 1.1, Math.PI * 1.9); ctx.fill();
    }
    ctx.restore();
  }

  /** a drivable car, turned any way */
  private drawVehicle(v: { x: number; y: number; a: number; color: string }) {
    const { ctx } = this;
    const ca = Math.cos(v.a), sa = Math.sin(v.a);
    const pt = (lx: number, ly: number, h: number): [number, number] => {
      const wx = v.x + lx * ca - ly * sa, wy = v.y + lx * sa + ly * ca;
      return [isoX(wx, wy), isoY(wx, wy) - h];
    };
    const quad = (pts: [number, number][], c: string) => { ctx.fillStyle = c; ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(isoX(v.x, v.y), isoY(v.x, v.y), 26, 13, 0, 0, Math.PI * 2); ctx.fill();
    const L = 0.85, W = 0.41;
    quad([pt(-L, -W, 4), pt(L, -W, 4), pt(L, W, 4), pt(-L, W, 4)], '#1a1a1a');
    quad([pt(-L, -W, 18), pt(L, -W, 18), pt(L, W, 18), pt(-L, W, 18)], shade(v.color, 0.1));
    quad([pt(-L, W, 4), pt(L, W, 4), pt(L, W, 18), pt(-L, W, 18)], shade(v.color, -0.25));
    quad([pt(-0.5, -0.36, 30), pt(0.4, -0.36, 30), pt(0.4, 0.36, 30), pt(-0.5, 0.36, 30)], '#2a3a44');
    quad([pt(0.84, -0.3, 12), pt(0.86, -0.3, 16), pt(0.86, -0.18, 16), pt(0.84, -0.18, 12)], '#fff2b0');
  }

  private drawPlayer() {
    const { ctx, game } = this;
    const p = game.player;
    this.drawPerson(isoX(p.x, p.y), isoY(p.x, p.y), p.angle, {
      body: character.shirt, pants: character.pants, skin: character.skin, hair: character.hair === 'glatze' ? character.skin : character.hairColor, anim: p.anim * 0.4, moving: p.moving, zombie: false,
      weapon: p.weapon ? p.weapon.id : null, swing: p.swing, muzzle: p.muzzle > 0, hit: p.hurtT > 0.2 ? 0.1 : 0,
    });
    const cx = isoX(p.x, p.y), cy = isoY(p.x, p.y);
    // wounds show on the body: blood patches, and white bandages once treated
    const spots: [number, number][] = [[0, -26], [-8, -24], [8, -24], [-3, -8], [3, -8], [0, -38]];
    let n = 0;
    for (const w of p.wounds ?? []) {
      const [ox, oy] = spots[w.part];
      const k = n++;
      ctx.fillStyle = w.bandaged ? '#e8e4d8' : '#8a0c0c';
      ctx.beginPath(); ctx.ellipse(cx + ox + ((k * 3) % 5) - 2, cy + oy + (k % 3) * 2, w.bandaged ? 3.5 : 2.6, w.bandaged ? 1.6 : 2.2, 0, 0, Math.PI * 2); ctx.fill();
      if (w.bandaged) { ctx.fillStyle = '#a01818'; ctx.fillRect(cx + ox + ((k * 3) % 5) - 3, cy + oy + (k % 3) * 2, 1.5, 1.5); }
    }
    if (p.hp < 60) {
      ctx.fillStyle = `rgba(110, 6, 6, ${(60 - p.hp) / 100})`;
      ctx.beginPath(); ctx.ellipse(cx, cy - 22, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
    }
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
    return buildMinimap(this.game.world, this.depth);
  }
}
