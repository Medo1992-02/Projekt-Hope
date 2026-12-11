// Canvas renderer. The world is drawn into cached chunks; roofs, people and light every frame.

import { Game, Zombie } from './game';
import { World, T, O, Building } from './world';
import { hash2 } from './rng';
import { ITEMS } from './items';
import type { Input } from './input';

export const TS = 32; // world pixels per tile
const CH = 12; // tiles per chunk
const MAX_CHUNKS = 48;

const WALL_STYLE: Record<string, { fill: string; line: string }> = {
  fachwerk: { fill: '#efe6d2', line: '#4a3222' },
  holz: { fill: '#7b5533', line: '#4e341d' },
  putz: { fill: '#d7d0c4', line: '#8f877b' },
  ziegel: { fill: '#a4503a', line: '#6e2f22' },
};

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + amt * 255)));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  dpr = 1;
  scale = 40; // CSS px per tile
  camX = 0;
  camY = 0;
  minimap: HTMLCanvasElement;
  showPlayer = true;
  private chunks = new Map<number, { c: HTMLCanvasElement; used: number }>();
  private frame = 0;
  private light: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private visible = new Set<Zombie>();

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
  }

  /** size of the canvas on screen in CSS px */
  cssW = 0;
  cssH = 0;
  private ro: ResizeObserver | null = null;

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    // the canvas fills the screen through CSS; measure what the browser really gives it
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
    // about 13 tiles across the short side
    this.scale = Math.max(22, Math.min(58, Math.min(w, h) / (Math.min(w, h) < 430 ? 10 : 13)));
  }

  /** follow every size change (rotation, address bar, iframe resize) */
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
    return {
      x: (this.game.player.x - this.camX) * this.scale + this.cssW / 2,
      y: (this.game.player.y - this.camY) * this.scale + this.cssH / 2,
    };
  }

  invalidate(i: number) {
    const w = this.game.world;
    const x = i % w.W, y = Math.floor(i / w.W);
    // neighbours too, because walls connect across tiles
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = Math.floor((x + dx) / CH), cy = Math.floor((y + dy) / CH);
      this.chunks.delete(cy * 1000 + cx);
    }
  }

  // ------------------------------------------------------------------ frame

  draw(input: Input, dt: number) {
    const { ctx, game } = this;
    const p = game.player;
    this.frame++;
    // camera
    const k = 1 - Math.pow(0.0005, dt);
    this.camX += (p.x - this.camX) * k;
    this.camY += (p.y - this.camY) * k;
    const sh = game.shake * 0.15;
    const camX = this.camX + (Math.random() - 0.5) * sh;
    const camY = this.camY + (Math.random() - 0.5) * sh;

    const W = this.canvas.width, H = this.canvas.height;
    const z = (this.scale * this.dpr) / TS;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b4a66';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(z, 0, 0, z, W / 2 - camX * TS * z, H / 2 - camY * TS * z);
    ctx.imageSmoothingEnabled = true;

    const halfW = W / 2 / z / TS, halfH = H / 2 / z / TS;
    const x0 = Math.floor(camX - halfW) - 1, x1 = Math.ceil(camX + halfW) + 1;
    const y0 = Math.floor(camY - halfH) - 1, y1 = Math.ceil(camY + halfH) + 1;

    // ground chunks
    for (let cy = Math.floor(y0 / CH); cy <= Math.floor(y1 / CH); cy++)
      for (let cx = Math.floor(x0 / CH); cx <= Math.floor(x1 / CH); cx++) {
        const c = this.chunk(cx, cy);
        if (c) ctx.drawImage(c, cx * CH * TS, cy * CH * TS, CH * TS + 0.7, CH * TS + 0.7);
      }
    this.evictChunks();

    // decals
    for (const d of game.decals) {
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
    // piles on the ground
    for (const i of game.piles) {
      const x = i % game.world.W, y = Math.floor(i / game.world.W);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      this.drawPile(x, y);
    }

    // who can the player see?
    const dark = game.darkness();
    const lightR = game.hasLight() ? 9 : 4.5;
    const viewR = dark > 0.6 ? lightR + 1.5 : 30;
    this.visible.clear();
    for (const zb of game.zombies) {
      if (zb.x < x0 || zb.x > x1 || zb.y < y0 || zb.y > y1) continue;
      const d = Math.hypot(zb.x - p.x, zb.y - p.y);
      if (d > viewR) continue;
      if (d < 1.2 || game.los(p.x, p.y, zb.x, zb.y)) this.visible.add(zb);
    }
    for (const zb of game.zombies) if (zb.dead && this.visible.has(zb)) this.drawCorpse(zb);
    for (const zb of game.zombies) if (!zb.dead && this.visible.has(zb)) this.drawZombie(zb);
    if (this.showPlayer) this.drawPlayer();

    // shots
    ctx.lineCap = 'round';
    for (const t of game.tracers) {
      ctx.strokeStyle = `rgba(255,230,150,${Math.min(1, t.t * 14)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(t.x0 * TS, t.y0 * TS);
      ctx.lineTo(t.x1 * TS, t.y1 * TS);
      ctx.stroke();
      t.t -= dt;
    }
    game.tracers = game.tracers.filter((t) => t.t > 0);

    // roofs
    const inside = game.playerBuilding();
    for (const b of game.world.buildings) {
      if (b.x > x1 || b.y > y1 || b.x + b.w < x0 || b.y + b.h < y0) continue;
      if (b.id === inside) continue;
      this.drawRoof(b);
    }
    // interaction highlight
    const t = game.over || !this.showPlayer ? null : game.findTarget();
    if (t) {
      ctx.strokeStyle = 'rgba(255,240,170,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(t.x * TS + 2, t.y * TS + 2, TS - 4, TS - 4);
      ctx.setLineDash([]);
    }

    // night
    if (dark > 0.02) this.drawLight(dark, lightR, z, camX, camY);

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

  private drawLight(dark: number, lightR: number, z: number, camX: number, camY: number) {
    const { lctx, light, game } = this;
    const p = game.player;
    const s = 0.5; // light map is half resolution
    const lw = light.width, lh = light.height;
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lw, lh);
    lctx.fillStyle = `rgba(4,6,18,${0.9 * dark})`;
    lctx.fillRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'destination-out';
    const px = ((p.x - camX) * this.scale + this.cssW / 2) * s;
    const py = ((p.y - camY) * this.scale + this.cssH / 2) * s;
    const tile = this.scale * s;
    const r = 4.5 * tile;
    let g = lctx.createRadialGradient(px, py, r * 0.2, px, py, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g;
    lctx.beginPath();
    lctx.arc(px, py, r, 0, Math.PI * 2);
    lctx.fill();
    if (lightR > 5) {
      // flashlight cone
      const R = lightR * tile;
      g = lctx.createRadialGradient(px, py, 0, px, py, R);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.moveTo(px, py);
      lctx.arc(px, py, R, p.angle - 0.45, p.angle + 0.45);
      lctx.closePath();
      lctx.fill();
    }
    void z;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(light, 0, 0, this.canvas.width, this.canvas.height);
  }

  // ------------------------------------------------------------------ chunks

  private chunk(cx: number, cy: number): HTMLCanvasElement | null {
    const w = this.game.world;
    if (cx < 0 || cy < 0 || cx * CH >= w.W || cy * CH >= w.H) return null;
    const key = cy * 1000 + cx;
    let ch = this.chunks.get(key);
    if (!ch) {
      const c = document.createElement('canvas');
      c.width = CH * TS;
      c.height = CH * TS;
      const g = c.getContext('2d')!;
      for (let y = 0; y < CH; y++)
        for (let x = 0; x < CH; x++) {
          const wx = cx * CH + x, wy = cy * CH + y;
          if (!w.inside(wx, wy)) continue;
          g.save();
          g.translate(x * TS, y * TS);
          this.drawGround(g, w, wx, wy);
          g.restore();
        }
      for (let y = 0; y < CH; y++)
        for (let x = 0; x < CH; x++) {
          const wx = cx * CH + x, wy = cy * CH + y;
          if (!w.inside(wx, wy)) continue;
          g.save();
          g.translate(x * TS, y * TS);
          this.drawObject(g, w, wx, wy);
          g.restore();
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

  private wallLike(w: World, x: number, y: number) {
    const o = w.o(x, y);
    return o === O.WALL || o === O.WINDOW || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN || o === O.DOOR || o === O.DOOR_OPEN && w.bid[w.idx(x, y)] >= 0 && this.isWallLine(w, x, y);
  }
  private isWallLine(w: World, x: number, y: number) {
    // an open door is part of a wall line if it sits on a building edge or inner wall
    const b = w.buildings[w.bid[w.idx(x, y)]];
    if (!b) return false;
    if (x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1) return true;
    const ow = (xx: number, yy: number) => w.o(xx, yy) === O.WALL;
    return (ow(x - 1, y) && ow(x + 1, y)) || (ow(x, y - 1) && ow(x, y + 1));
  }

  private drawObject(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const i = w.idx(x, y);
    const o = w.obj[i];
    if (o === O.NONE) return;
    const h = hash2(x, y, w.seed + 5);
    const b = w.bid[i] >= 0 ? w.buildings[w.bid[i]] : null;
    const style = WALL_STYLE[b?.style ?? 'putz'];
    const horiz = this.wallLike(w, x - 1, y) || this.wallLike(w, x + 1, y);
    const half = TS / 2, th = 10; // wall half thickness
    const wallArms = (fill: string, line: string) => {
      g.fillStyle = fill;
      g.strokeStyle = line;
      g.lineWidth = 2;
      const L = this.wallLike(w, x - 1, y), R = this.wallLike(w, x + 1, y), U = this.wallLike(w, x, y - 1), D = this.wallLike(w, x, y + 1);
      g.fillRect(half - th, half - th, th * 2, th * 2);
      if (L) g.fillRect(0, half - th, half, th * 2);
      if (R) g.fillRect(half, half - th, half, th * 2);
      if (U) g.fillRect(half - th, 0, th * 2, half);
      if (D) g.fillRect(half - th, half, th * 2, half);
      // outlines
      g.beginPath();
      if (L || R) {
        const xa = L ? 0 : half - th, xb = R ? TS : half + th;
        g.moveTo(xa, half - th); g.lineTo(xb, half - th);
        g.moveTo(xa, half + th); g.lineTo(xb, half + th);
      }
      if (U || D) {
        const ya = U ? 0 : half - th, yb = D ? TS : half + th;
        g.moveTo(half - th, ya); g.lineTo(half - th, yb);
        g.moveTo(half + th, ya); g.lineTo(half + th, yb);
      }
      if (!L && !R && !U && !D) g.rect(half - th, half - th, th * 2, th * 2);
      g.stroke();
      return { L, R, U, D };
    };
    switch (o) {
      case O.WALL: {
        const arms = wallArms(style.fill, style.line);
        const st = b?.style;
        g.strokeStyle = style.line;
        g.lineWidth = 1.5;
        if (st === 'fachwerk') {
          // timber framing: crosses
          g.lineWidth = 2.5;
          g.beginPath();
          if (arms.L || arms.R) { g.moveTo(4, half - th); g.lineTo(TS - 4, half + th); g.moveTo(half, half - th); g.lineTo(half, half + th); }
          else { g.moveTo(half - th, 4); g.lineTo(half + th, TS - 4); g.moveTo(half - th, half); g.lineTo(half + th, half); }
          g.stroke();
        } else if (st === 'holz') {
          g.beginPath();
          if (arms.L || arms.R) for (let k = -1; k <= 1; k++) { g.moveTo(0, half + k * 6); g.lineTo(TS, half + k * 6); }
          else for (let k = -1; k <= 1; k++) { g.moveTo(half + k * 6, 0); g.lineTo(half + k * 6, TS); }
          g.stroke();
        } else if (st === 'ziegel') {
          g.strokeStyle = 'rgba(220,200,180,0.5)';
          g.lineWidth = 1;
          g.beginPath();
          for (let k = -1; k <= 1; k++) {
            if (arms.L || arms.R) { g.moveTo(0, half + k * 6); g.lineTo(TS, half + k * 6); }
            else { g.moveTo(half + k * 6, 0); g.lineTo(half + k * 6, TS); }
          }
          g.stroke();
        }
        break;
      }
      case O.WINDOW_OPEN:
        wallArms(style.fill, style.line);
        g.fillStyle = shade(style.fill, -0.25);
        if (horiz) g.fillRect(3, half - th + 2, TS - 6, th * 2 - 4); else g.fillRect(half - th + 2, 3, th * 2 - 4, TS - 6);
        g.fillStyle = '#a9d3e6';
        if (horiz) g.fillRect(3, half - th + 2, 10, 3); else g.fillRect(half - th + 2, 3, 3, 10);
        break;
      case O.WINDOW:
      case O.WINDOW_BROKEN: {
        wallArms(style.fill, style.line);
        g.fillStyle = o === O.WINDOW ? '#a9d3e6' : '#2b2b2b';
        if (horiz) g.fillRect(3, half - 4, TS - 6, 8);
        else g.fillRect(half - 4, 3, 8, TS - 6);
        if (o === O.WINDOW_BROKEN) {
          g.fillStyle = '#cfe8f2';
          for (let k = 0; k < 4; k++) {
            const a = hash2(x, y, k + 40) * TS, bb = half + (hash2(y, x, k) - 0.5) * 10;
            if (horiz) g.fillRect(a, bb, 3, 2); else g.fillRect(bb, a, 2, 3);
          }
        } else {
          g.strokeStyle = 'rgba(255,255,255,0.8)';
          g.lineWidth = 1;
          g.beginPath();
          if (horiz) { g.moveTo(6, half - 1); g.lineTo(12, half - 1); } else { g.moveTo(half - 1, 6); g.lineTo(half - 1, 12); }
          g.stroke();
        }
        break;
      }
      case O.DOOR:
      case O.DOOR_OPEN: {
        const broken = w.doorBroken(i);
        g.fillStyle = style.line;
        // door frame posts
        if (horiz) { g.fillRect(0, half - th, 3, th * 2); g.fillRect(TS - 3, half - th, 3, th * 2); }
        else { g.fillRect(half - th, 0, th * 2, 3); g.fillRect(half - th, TS - 3, th * 2, 3); }
        g.fillStyle = '#6b4423';
        if (o === O.DOOR) {
          if (horiz) g.fillRect(2, half - 5, TS - 4, 10); else g.fillRect(half - 5, 2, 10, TS - 4);
          g.fillStyle = '#d8b35a';
          if (horiz) g.fillRect(TS - 9, half - 1, 3, 3); else g.fillRect(half - 1, TS - 9, 3, 3);
        } else if (broken) {
          g.fillStyle = '#5a391d';
          g.fillRect(4, 6, 8, 3); g.fillRect(18, 22, 9, 3); g.fillRect(10, 16, 3, 7);
        } else {
          // open door leaf swung to the side
          if (horiz) g.fillRect(2, half - th + 1, 4, TS - 4); else g.fillRect(2, half - th + 1, TS - 4, 4);
        }
        break;
      }
      case O.TREE: {
        const pine = hash2(x, y, w.seed + 11) < 0.45;
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.beginPath(); g.ellipse(half + 4, half + 5, 14, 11, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#5a3d22';
        g.fillRect(half - 3, half - 3, 6, 6);
        if (pine) {
          for (let k = 0; k < 3; k++) {
            g.fillStyle = shade('#2f5a32', k * 0.05 - 0.02 + (h - 0.5) * 0.05);
            g.beginPath();
            const r = 15 - k * 4;
            for (let a = 0; a < 8; a++) {
              const ang = (a / 8) * Math.PI * 2 + k * 0.3;
              const rr = a % 2 ? r * 0.65 : r;
              g.lineTo(half + Math.cos(ang) * rr, half + Math.sin(ang) * rr);
            }
            g.closePath();
            g.fill();
          }
        } else {
          g.fillStyle = shade('#3f7a35', (h - 0.5) * 0.08);
          g.beginPath(); g.arc(half, half, 14, 0, Math.PI * 2); g.fill();
          g.fillStyle = shade('#4f8d40', (h - 0.5) * 0.08);
          g.beginPath(); g.arc(half - 4, half - 4, 8, 0, Math.PI * 2); g.arc(half + 5, half - 1, 6, 0, Math.PI * 2); g.fill();
        }
        break;
      }
      case O.BUSH:
        g.fillStyle = shade('#3e7032', (h - 0.5) * 0.1);
        g.beginPath(); g.arc(half - 4, half + 2, 7, 0, Math.PI * 2); g.arc(half + 4, half, 8, 0, Math.PI * 2); g.fill();
        if (h < 0.3) { g.fillStyle = '#b8323a'; g.fillRect(half, half - 3, 3, 3); g.fillRect(half - 6, half + 3, 3, 3); }
        break;
      case O.FENCE: {
        g.strokeStyle = '#8a6a43';
        g.lineWidth = 3;
        const f = (xx: number, yy: number) => w.o(xx, yy) === O.FENCE;
        g.beginPath();
        if (f(x - 1, y)) { g.moveTo(0, half); g.lineTo(half, half); }
        if (f(x + 1, y)) { g.moveTo(half, half); g.lineTo(TS, half); }
        if (f(x, y - 1)) { g.moveTo(half, 0); g.lineTo(half, half); }
        if (f(x, y + 1)) { g.moveTo(half, half); g.lineTo(half, TS); }
        g.stroke();
        g.fillStyle = '#5e4527';
        g.fillRect(half - 3, half - 3, 6, 6);
        break;
      }
      case O.CAR: {
        const colors = ['#8a2d24', '#3d5a80', '#c9c1a8', '#4a6b3a', '#6b6b6b', '#d1a13a'];
        const c = colors[Math.floor(h * colors.length)];
        const vertical = w.t(x, y - 1) === w.t(x, y) && w.t(x, y + 1) === w.t(x, y) && !(w.t(x - 1, y) === w.t(x, y) && w.t(x + 1, y) === w.t(x, y));
        g.save();
        g.translate(half, half);
        if (vertical) g.rotate(Math.PI / 2);
        g.rotate((h - 0.5) * 0.4);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(-21, -10, 44, 22);
        g.fillStyle = shade(c, -0.12);
        g.fillRect(-22, -12, 44, 22);
        g.fillStyle = c;
        g.fillRect(-20, -11, 40, 20);
        g.fillStyle = '#25323a';
        g.fillRect(-9, -9, 6, 16);
        g.fillRect(8, -9, 5, 16);
        g.fillStyle = 'rgba(80,40,20,0.5)';
        g.fillRect(-18 + h * 20, -8, 6, 5);
        g.restore();
        break;
      }
      case O.WELL:
        g.fillStyle = '#8c857a';
        g.beginPath(); g.arc(half, half, 13, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1e4a63';
        g.beginPath(); g.arc(half, half, 8, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#5e4527';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(2, half); g.lineTo(TS - 2, half); g.stroke();
        break;
      case O.CROSS:
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(half - 2, half - 10, 7, 26);
        g.fillStyle = '#5e4527';
        g.fillRect(half - 3, half - 13, 6, 26);
        g.fillRect(half - 10, half - 6, 20, 5);
        g.fillStyle = '#e04a4a';
        g.fillRect(half - 2, half + 9, 4, 4);
        break;
      case O.BED: {
        const blankets = ['#7a2f3a', '#2f4f7a', '#3f6b3a', '#8a6a2f'];
        g.fillStyle = '#5a3c22';
        g.fillRect(3, 3, TS - 6, TS - 6);
        g.fillStyle = blankets[Math.floor(h * 4)];
        g.fillRect(5, 11, TS - 10, TS - 15);
        g.fillStyle = '#eee';
        g.fillRect(6, 5, TS - 12, 6);
        break;
      }
      case O.TABLE:
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.fillRect(6, 7, TS - 9, TS - 10);
        g.fillStyle = '#7a5532';
        g.fillRect(4, 5, TS - 8, TS - 10);
        g.strokeStyle = '#5a3c22';
        g.lineWidth = 1;
        g.strokeRect(4.5, 5.5, TS - 9, TS - 11);
        break;
      case O.CONTAINER:
        this.drawContainer(g, w, x, y);
        break;
    }
    // barricade planks on top
    const planks = w.planks.get(i) ?? 0;
    for (let k = 0; k < planks; k++) {
      g.save();
      g.translate(half, half);
      g.rotate((k % 2 ? 0.5 : -0.5) + (horiz ? 0 : Math.PI / 2));
      g.fillStyle = k % 2 ? '#a57d4d' : '#b88c58';
      g.fillRect(-18, -3 + (k - 1.5) * 4, 36, 5);
      g.fillStyle = '#444';
      g.fillRect(-15, -1 + (k - 1.5) * 4, 2, 2);
      g.fillRect(13, -1 + (k - 1.5) * 4, 2, 2);
      g.restore();
    }
  }

  private drawContainer(g: CanvasRenderingContext2D, w: World, x: number, y: number) {
    const c = w.containers.get(w.idx(x, y));
    if (!c) return;
    const half = TS / 2;
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(5, 6, TS - 8, TS - 8);
    switch (c.type) {
      case 'kuehlschrank':
        g.fillStyle = '#e8ecef'; g.fillRect(4, 4, TS - 8, TS - 8);
        g.fillStyle = '#b8c0c6'; g.fillRect(4, half, TS - 8, 2); g.fillRect(TS - 9, 8, 2, 6);
        break;
      case 'schrank':
      case 'kommode':
        g.fillStyle = c.type === 'schrank' ? '#8a5f37' : '#6e4a2c'; g.fillRect(4, 4, TS - 8, TS - 8);
        g.strokeStyle = '#4e331c'; g.lineWidth = 1; g.strokeRect(6.5, 6.5, TS - 13, TS - 13);
        g.fillStyle = '#d8b35a'; g.fillRect(half - 1, half - 1, 3, 3);
        break;
      case 'regal_essen':
      case 'regal_medizin': {
        g.fillStyle = '#9a9a9a'; g.fillRect(3, 6, TS - 6, TS - 12);
        const goods = c.type === 'regal_essen' ? ['#d94c3a', '#e8c547', '#4a8f3a', '#3a6fd9', '#e88a3a'] : ['#ffffff', '#3ac0d9', '#d94c3a'];
        const filled = c.items === null || c.items.length > 0;
        if (filled) for (let k = 0; k < 6; k++) { g.fillStyle = goods[(x + y + k) % goods.length]; g.fillRect(5 + k * 4, 8 + (k % 2) * 8, 3, 6); }
        break;
      }
      case 'waffenschrank':
        g.fillStyle = '#3d4246'; g.fillRect(4, 4, TS - 8, TS - 8);
        g.fillStyle = '#6a7177'; g.fillRect(7, 7, TS - 14, 3); g.fillRect(7, TS - 10, TS - 14, 3);
        break;
      case 'werkbank':
        g.fillStyle = '#8c6a42'; g.fillRect(2, 6, TS - 4, TS - 12);
        g.fillStyle = '#555'; g.fillRect(6, 10, 10, 3); g.fillStyle = '#a33'; g.fillRect(18, 14, 8, 4);
        break;
      case 'kiste':
        g.fillStyle = '#a57d4d'; g.fillRect(5, 5, TS - 10, TS - 10);
        g.strokeStyle = '#6e4f2c'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(5, 5); g.lineTo(TS - 5, TS - 5); g.moveTo(TS - 5, 5); g.lineTo(5, TS - 5); g.stroke();
        g.strokeRect(5, 5, TS - 10, TS - 10);
        break;
      case 'theke':
        g.fillStyle = '#6e4a2c'; g.fillRect(2, 8, TS - 4, TS - 14);
        g.fillStyle = '#8a8f94'; g.fillRect(8, 10, 8, 6);
        break;
      case 'altar':
        g.fillStyle = '#e8e0cc'; g.fillRect(4, 6, TS - 8, TS - 12);
        g.fillStyle = '#c9a227'; g.fillRect(half - 2, 8, 4, 14); g.fillRect(half - 6, 12, 12, 3);
        break;
      default:
        g.fillStyle = '#888'; g.fillRect(6, 6, TS - 12, TS - 12);
    }
  }

  private drawPile(x: number, y: number) {
    const { ctx } = this;
    const cx = x * TS + TS / 2, cy = y * TS + TS / 2 + 4;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(cx + 1, cy + 4, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c9b48a';
    ctx.beginPath(); ctx.ellipse(cx, cy, 8, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a7650';
    ctx.fillRect(cx - 3, cy - 9, 6, 4);
    const pulse = 0.5 + Math.sin(this.frame * 0.08) * 0.5;
    ctx.strokeStyle = `rgba(255,240,170,${0.3 + pulse * 0.4})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy - 2, 12, 0, Math.PI * 2); ctx.stroke();
  }

  // ------------------------------------------------------------------ roofs

  private drawRoof(b: Building) {
    const { ctx } = this;
    const e = 5; // eaves
    const x = b.x * TS - e, y = b.y * TS - e, w = b.w * TS + e * 2, h = b.h * TS + e * 2;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x + 7, y + 9, w, h);
    const ridgeH = b.w >= b.h; // ridge runs left-right
    const light = shade(b.roof, 0.07), dark = shade(b.roof, -0.08);
    if (ridgeH) {
      ctx.fillStyle = light; ctx.fillRect(x, y, w, h / 2);
      ctx.fillStyle = dark; ctx.fillRect(x, y + h / 2, w, h / 2);
    } else {
      ctx.fillStyle = light; ctx.fillRect(x, y, w / 2, h);
      ctx.fillStyle = dark; ctx.fillRect(x + w / 2, y, w / 2, h);
    }
    // pattern
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (b.style === 'holz') {
      // board roof: lines running down the slope
      if (ridgeH) for (let k = x; k < x + w; k += 7) { ctx.moveTo(k, y); ctx.lineTo(k, y + h); }
      else for (let k = y; k < y + h; k += 7) { ctx.moveTo(x, k); ctx.lineTo(x + w, k); }
    } else {
      // tile rows parallel to the ridge
      if (ridgeH) for (let k = y + 6; k < y + h; k += 7) { ctx.moveTo(x, k); ctx.lineTo(x + w, k); }
      else for (let k = x + 6; k < x + w; k += 7) { ctx.moveTo(k, y); ctx.lineTo(k, y + h); }
    }
    ctx.stroke();
    ctx.restore();
    // ridge
    ctx.strokeStyle = shade(b.roof, -0.2);
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (ridgeH) { ctx.moveTo(x + 4, y + h / 2); ctx.lineTo(x + w - 4, y + h / 2); }
    else { ctx.moveTo(x + w / 2, y + 4); ctx.lineTo(x + w / 2, y + h - 4); }
    ctx.stroke();
    ctx.strokeStyle = shade(b.roof, -0.25);
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

    // chimney
    if (b.kind === 'haus' || b.kind === 'gasthaus') {
      const cx = x + w * (0.25 + hash2(b.x, b.y, 3) * 0.5), cy = y + h * (ridgeH ? 0.3 : 0.5);
      ctx.fillStyle = '#7a3a2c';
      ctx.fillRect(cx - 5, cy - 5, 10, 10);
      ctx.fillStyle = '#2a2a2a';
      ctx.fillRect(cx - 3, cy - 3, 6, 6);
    }
    if (b.kind === 'kirche') this.drawSteeple(b, x, y, w, h);
    if (b.label) this.drawSign(b.label, x + w / 2, y + h / 2 + (b.kind === 'kirche' ? h * 0.3 : 0));
  }

  private drawSteeple(b: Building, x: number, y: number, w: number, h: number) {
    const { ctx } = this;
    const cx = x + w / 2, cy = y + h * 0.3;
    if (b.dome === 'zwiebel') {
      // onion dome, seen from above
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.arc(cx + 6, cy + 8, 22, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, 22);
      g.addColorStop(0, '#fff3b0');
      g.addColorStop(0.4, '#d9a925');
      g.addColorStop(1, '#8a6410');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,10,0.6)';
      ctx.lineWidth = 1;
      for (let a = 0; a < 8; a++) {
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos((a * Math.PI) / 4) * 20, cy + Math.sin((a * Math.PI) / 4) * 20); ctx.stroke();
      }
      // Orthodox cross
      ctx.strokeStyle = '#f5e6a0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy + 12);
      ctx.moveTo(cx - 7, cy - 4); ctx.lineTo(cx + 7, cy - 4);
      ctx.moveTo(cx - 5, cy + 5); ctx.lineTo(cx + 5, cy + 2);
      ctx.stroke();
    } else {
      // pointed tower
      const s = 22;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(cx - s + 8, cy - s + 10, s * 2, s * 2);
      const faces: [string, number[]][] = [
        [shade('#556070', 0.1), [cx - s, cy - s, cx + s, cy - s]],
        [shade('#556070', -0.05), [cx + s, cy - s, cx + s, cy + s]],
        [shade('#556070', -0.15), [cx + s, cy + s, cx - s, cy + s]],
        [shade('#556070', 0), [cx - s, cy + s, cx - s, cy - s]],
      ];
      for (const [col, [ax, ay, bx, by]] of faces) {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#d9a925';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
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

  private drawHuman(x: number, y: number, angle: number, o: {
    body: string; skin: string; hair: string; anim: number; zombie: boolean; moving: boolean;
  }) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x * TS, y * TS);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(3, 4, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(angle);
    const step = o.moving ? Math.sin(o.anim * 5) * 4 : 0;
    // feet
    ctx.fillStyle = '#2a2a2a';
    ctx.beginPath(); ctx.ellipse(step, -5, 4, 3, 0, 0, Math.PI * 2); ctx.ellipse(-step, 5, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    // arms
    ctx.fillStyle = o.zombie ? o.skin : o.body;
    if (o.zombie) {
      const reach = 11 + Math.sin(o.anim * 3) * 1.5;
      ctx.fillRect(0, -10, reach, 4);
      ctx.fillRect(0, 6, reach - 2, 4);
    }
    // torso (shoulders)
    ctx.fillStyle = o.body;
    ctx.beginPath(); ctx.ellipse(0, 0, 6.5, 10.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // head
    ctx.fillStyle = o.skin;
    ctx.beginPath(); ctx.arc(1, 0, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = o.hair;
    ctx.beginPath(); ctx.arc(-0.5, 0, 5.2, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
    ctx.restore();
  }

  private drawZombie(zb: Zombie) {
    const look = zb.look;
    const shirts = ['#5a6b7a', '#7a5a4a', '#4a5a3a', '#6b4a5a', '#8a8a7a', '#3a4a6a', '#7a6a3a', '#5a3a3a'];
    const skins = ['#8fa07f', '#9aa58c', '#7d8f6e', '#a3a88f'];
    const hairs = ['#2a2018', '#4a3a28', '#777', '#1a1a1a', '#6b4a2a'];
    this.drawHuman(zb.x, zb.y, zb.angle, {
      body: shirts[look % shirts.length],
      skin: skins[(look >> 3) % skins.length],
      hair: hairs[(look >> 5) % hairs.length],
      anim: zb.anim * 0.6,
      zombie: true,
      moving: zb.state !== 'idle',
    });
    // blood on the shirt
    const { ctx } = this;
    ctx.fillStyle = 'rgba(120,10,10,0.7)';
    ctx.beginPath(); ctx.arc(zb.x * TS + ((look >> 7) % 5) - 2, zb.y * TS + ((look >> 9) % 5) - 2, 2.5, 0, Math.PI * 2); ctx.fill();
    if (zb.hp < zb.maxHp) {
      const f = Math.max(0, zb.hp / zb.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(zb.x * TS - 10, zb.y * TS - 19, 20, 3);
      ctx.fillStyle = f > 0.5 ? '#c9b03a' : '#c9452f';
      ctx.fillRect(zb.x * TS - 10, zb.y * TS - 19, 20 * f, 3);
    }
  }

  private drawCorpse(zb: Zombie) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(zb.x * TS, zb.y * TS);
    ctx.rotate(zb.angle + 1.2);
    ctx.globalAlpha = Math.max(0.35, 1 - zb.deadT / 600);
    ctx.fillStyle = 'rgba(100,10,10,0.6)';
    ctx.beginPath(); ctx.ellipse(2, 0, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ['#5a6b7a', '#7a5a4a', '#4a5a3a', '#6b4a5a'][zb.look % 4];
    ctx.fillRect(-10, -6, 18, 12);
    ctx.fillStyle = '#8fa07f';
    ctx.beginPath(); ctx.arc(11, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawPlayer() {
    const { ctx, game } = this;
    const p = game.player;
    const w = p.weapon ? ITEMS[p.weapon.id] : null;
    // weapon under the arms
    ctx.save();
    ctx.translate(p.x * TS, p.y * TS);
    let a = p.angle;
    if (p.swing > 0 && w?.kind !== 'gun') a += (p.swing / 0.25 - 0.5) * 1.8;
    ctx.rotate(a);
    if (w) {
      const len = w.kind === 'gun' ? (w.id === 'flinte' ? 20 : 12) : Math.min(26, (w.reach ?? 1) * 18);
      ctx.fillStyle = w.kind === 'gun' ? '#222' : w.id === 'axt' || w.id === 'schaufel' || w.id === 'schlaeger' ? '#7a5532' : '#9aa0a6';
      ctx.fillRect(6, 3, len, w.kind === 'gun' ? 4 : 3);
      if (w.id === 'axt') { ctx.fillStyle = '#b0b6bb'; ctx.fillRect(6 + len - 6, -2, 6, 9); }
      if (w.id === 'schaufel') { ctx.fillStyle = '#8a9096'; ctx.fillRect(6 + len - 3, 0, 7, 9); }
      if (p.muzzle > 0) {
        ctx.fillStyle = '#ffe07a';
        ctx.beginPath(); ctx.arc(8 + len, 5, 6, 0, Math.PI * 2); ctx.fill();
      }
    }
    // arms
    ctx.fillStyle = '#2f5d8a';
    ctx.fillRect(0, -9, 9, 4);
    ctx.fillRect(0, 4, 10, 4);
    ctx.fillStyle = '#e0b090';
    ctx.beginPath(); ctx.arc(10, -7, 2.5, 0, Math.PI * 2); ctx.arc(10, 6, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    this.drawHuman(p.x, p.y, p.angle, { body: '#2f5d8a', skin: '#e0b090', hair: '#5a3a1e', anim: p.anim * 0.4, zombie: false, moving: p.moving });
    // swing arc
    if (p.swing > 0 && w?.kind !== 'gun') {
      ctx.strokeStyle = `rgba(255,255,255,${p.swing * 2})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x * TS, p.y * TS, ((w?.reach ?? 0.8) + 0.2) * TS, p.angle - 0.9, p.angle + 0.9);
      ctx.stroke();
    }
    // busy progress
    if (game.busy) {
      const f = game.busy.t / game.busy.total;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(p.x * TS - 16, p.y * TS - 24, 32, 5);
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(p.x * TS - 16, p.y * TS - 24, 32 * f, 5);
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
