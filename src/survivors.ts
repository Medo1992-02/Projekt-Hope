// Other people still alive on the island: wanderers who help and trade a little,
// and looters who shoot on sight. Both can die – and get up again.

import type { Game } from './game';
import { makeItem, addItem, ITEMS, Item } from './items';
import type { Offer } from './trader';

export type SurvivorKind = 'freund' | 'pluenderer';

export interface Survivor {
  id: number;
  kind: SurvivorKind;
  name: string;
  x: number; y: number; a: number;
  tx: number; ty: number;
  hp: number;
  gun: boolean;
  shootT: number;
  anim: number;
  moving: boolean;
  dead: boolean;
  deadT: number;
  /** bitten: will turn when dead */
  turns: boolean;
  hitT: number;
  swing: number;
  look: { shirt: string; pants: string; skin: string; hair: string; hairStyle: string; beard?: string; vest?: string };
  offer: Offer | null;
  talked: boolean;
  hostile: boolean;
}

const FIRST = ['Jan', 'Milan', 'Ewa', 'Bogdan', 'Katrin', 'Pawel', 'Lena', 'Tomasz', 'Greta', 'Wojtek', 'Anja', 'Dragan', 'Marta', 'Karel', 'Zofia', 'Uwe'];
const LINES = [
  'Bleib in Bewegung. Wer stehen bleibt, wird gefressen.',
  'Die Brennenden … geh ihnen nicht nach, wenn du Benzin dabei hast.',
  'In der Nacht sind sie schneller. Ich schwör’s dir.',
  'Ich hab gehört, die Fähre kommt noch. Glaubst du das?',
  'Die Plünderer tragen Westen. Ziel auf die Beine.',
  'Die Aufgedunsenen – nicht mit der Axt! Die platzen.',
  'Meine Frau … ich musste es tun. Frag nicht.',
  'Wenn du die Sturmpolizisten siehst: nur schießen, Schlagen bringt nichts.',
];
const OFFERS: Offer[] = [
  { give: [['konserve', 1]], get: [['verband', 2]], left: 1 },
  { give: [['wasser', 1]], get: [['mun9', 6]], left: 1 },
  { give: [['wodka', 1]], get: [['feuerzeug', 1], ['stoff', 2]], left: 1 },
  { give: [['verband', 2]], get: [['benzin', 1]], left: 1 },
  { give: [['schokolade', 1]], get: [['schrot', 4]], left: 1 },
  { give: [['mun9', 10]], get: [['panzerplatte', 1]], left: 1 },
  { give: [['fleisch', 1]], get: [['antibiotika', 1]], left: 1 },
  { give: [['bretter', 2]], get: [['naegel', 10], ['hammer', 1]], left: 1 },
];

export class Survivors {
  list: Survivor[] = [];
  private nextId = 1;
  private spawnT = 40;

  constructor(private g: Game) {}

  /** people come and go: keep a few on the island, away from you */
  private spawn() {
    const g = this.g, w = g.world, p = g.player, r = g.rng;
    const alive = this.list.filter((s) => !s.dead).length;
    if (alive >= 4) return;
    for (let k = 0; k < 60; k++) {
      const a = r.range(0, Math.PI * 2), d = r.range(24, 40);
      const x = Math.floor(p.x + Math.cos(a) * d), y = Math.floor(p.y + Math.sin(a) * d);
      if (!w.inside(x, y) || w.solid(x, y) || !w.isLand(x, y)) continue;
      const looters = g.opts.difficulty === 'leicht' ? 0.25 : g.dayEvent === 'pluenderer' ? 0.85 : 0.45;
      const kind: SurvivorKind = r.chance(looters) ? 'pluenderer' : 'freund';
      const pl = kind === 'pluenderer';
      const s: Survivor = {
        id: this.nextId++, kind, name: r.pick(FIRST), x: x + 0.5, y: y + 0.5, a: 0, tx: x + 0.5, ty: y + 0.5,
        hp: pl ? 90 : 70, gun: pl ? r.chance(0.8) : r.chance(0.4), shootT: 1, anim: 0, moving: false,
        dead: false, deadT: 0, turns: false, hitT: 0, swing: 0,
        look: pl
          ? { shirt: r.pick(['#1a1a1a', '#3a2a2a', '#2a2e36']), pants: '#1e1e22', skin: r.pick(['#c8a080', '#e0b898', '#a87858']), hair: r.pick(['#141414', '#2a2a2a']), hairStyle: 'muetze', vest: r.chance(0.6) ? '#2a2c26' : undefined }
          : { shirt: r.pick(['#7a5a3a', '#3a6a8a', '#8a7a4a', '#5a7a4a', '#9a4a3a']), pants: r.pick(['#3e4a5e', '#5a5040', '#2a2c30']), skin: r.pick(['#c8a080', '#e0b898', '#a87858', '#f0c8a8']), hair: r.pick(['#2a2018', '#6b4a2a', '#9a8a6a', '#1e1a16']), hairStyle: r.pick(['kurz', 'lang', 'kurz', 'muetze']), beard: r.chance(0.3) ? '#3a2a1a' : undefined },
        offer: pl ? null : { ...r.pick(OFFERS), left: 1 },
        talked: false, hostile: pl,
      };
      this.list.push(s);
      return;
    }
  }

  /** the next people show up soon */
  hurry() { this.spawnT = 5; }

  near(r = 1.8) {
    const p = this.g.player;
    return this.list.find((s) => !s.dead && !s.hostile && Math.hypot(s.x - p.x, s.y - p.y) < r) ?? null;
  }

  line(s: Survivor) { return LINES[(s.id * 7 + Math.floor(this.g.time / 120)) % LINES.length]; }

  canTrade(o: Offer) { return o.left > 0 && o.give.every(([id, n]) => this.g.hasItem(id, n)); }

  trade(s: Survivor) {
    const g = this.g, o = s.offer;
    if (!o || !this.canTrade(o)) return false;
    for (const [id, n] of o.give) g.consume(id, n);
    for (const [id, n] of o.get) addItem(g.player.inv, makeItem(id, n));
    o.left--;
    g.autoWear();
    g.onSound('pickup', s.x, s.y);
    g.msg(`${s.name}: „Danke. Pass auf dich auf.“`, 'good');
    g.onInvChange();
    return true;
  }

  /** a friendly one tells you about a place you have not found yet */
  rumor(s: Survivor) {
    const g = this.g;
    const k = g.world.pois.findIndex((_, i) => !g.knownPois.has(i));
    if (k < 0) return `${s.name}: „Du kennst die Insel besser als ich.“`;
    g.knownPois.add(k);
    const poi = g.world.pois[k];
    return `${s.name}: „Kennst du schon das ${poi.name}? Ich hab’s dir auf der Karte gezeigt.“`;
  }

  /** a bullet or blade from you. Returns true when someone was hit. */
  hitRay(x: number, y: number, a: number, range: number, dmg: number, width: number) {
    const g = this.g;
    const dx = Math.cos(a), dy = Math.sin(a);
    let best: Survivor | null = null, bt = range;
    for (const s of this.list) {
      if (s.dead) continue;
      const rx = s.x - x, ry = s.y - y;
      const t = rx * dx + ry * dy;
      if (t < 0 || t > bt) continue;
      const perp = width > 0.5 ? Math.abs(Math.atan2(ry, rx) - a) : Math.abs(rx * dy - ry * dx);
      if (perp < (width > 0.5 ? width : 0.38) && g.los(x, y, s.x, s.y)) { best = s; bt = t; }
    }
    if (!best) return false;
    this.hurt(best, dmg, a);
    return true;
  }

  private hurt(s: Survivor, dmg: number, a: number) {
    const g = this.g;
    s.hp -= dmg;
    s.hitT = 0.15;
    g.bloodSpray(s.x, s.y, 30, a, 10, 1);
    g.onSound('hurt', s.x, s.y);
    if (!s.hostile) { s.hostile = true; g.msg(`${s.name}: „Bist du wahnsinnig?!“`, 'bad'); }
    if (s.hp <= 0) this.kill(s, true);
  }

  private kill(s: Survivor, byPlayer: boolean) {
    const g = this.g;
    s.dead = true; s.deadT = 0;
    g.onSound('gore', s.x, s.y);
    g.addDecal({ x: s.x, y: s.y, r: 0.6, a: 0, kind: 'pool', seed: s.id });
    // what they carried
    const bag: Item[] = [];
    if (s.gun) { const it = makeItem('pistole'); it.loaded = g.rng.int(0, 6); bag.push(it, makeItem('mun9', g.rng.int(3, 12))); }
    else bag.push(makeItem(g.rng.pick(['axt', 'machete', 'schlaeger', 'messer'])));
    if (s.look.vest) bag.push(makeItem('schutzweste'));
    for (const id of g.rng.pick([['verband', 'wasser'], ['konserve'], ['energieriegel', 'stoff'], ['antibiotika'], ['feuerzeug', 'wodka']])) bag.push(makeItem(id));
    for (const it of bag) g.dropAt(Math.floor(s.x), Math.floor(s.y), it);
    if (byPlayer) {
      g.stats.people = (g.stats.people ?? 0) + 1;
      g.msg(s.kind === 'pluenderer' ? `Plünderer ${s.name} ist tot.` : `Du hast ${s.name} getötet …`, s.kind === 'pluenderer' ? 'good' : 'bad');
    } else g.msg(`${s.name} wurde von den Toten erwischt!`, 'bad');
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = g.rng.range(50, 110); this.spawn(); }
    for (let k = this.list.length - 1; k >= 0; k--) {
      const s = this.list[k];
      s.hitT = Math.max(0, s.hitT - dt);
      s.swing = Math.max(0, s.swing - dt);
      const dist = Math.hypot(s.x - p.x, s.y - p.y);
      if (s.dead) {
        s.deadT += dt;
        // the bitten get up again
        if (s.turns && s.deadT > 9) {
          g.spawnZombieAt(s.x, s.y);
          g.msg(`${s.name} steht wieder auf …`, 'bad');
          this.list.splice(k, 1);
        } else if (s.deadT > 240 || dist > 70) this.list.splice(k, 1);
        continue;
      }
      if (dist > 75) { this.list.splice(k, 1); continue; }
      // the dead around them
      let zt = null as null | { x: number; y: number; d: number; z: (typeof g.zombies)[number] };
      for (const z of g.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - s.x, z.y - s.y);
        if (d < 8 && (!zt || d < zt.d)) zt = { x: z.x, y: z.y, d, z };
        // a zombie on them bites
        if (d < 0.9 && g.rng.chance(dt * 0.9)) {
          s.hp -= g.rng.range(8, 16);
          s.hitT = 0.2;
          g.bloodSpray(s.x, s.y, 30, Math.atan2(s.y - z.y, s.x - z.x), 6, 0.8);
          if (g.rng.chance(0.4)) s.turns = true;
          if (s.hp <= 0) { s.turns = true; this.kill(s, false); break; }
        }
        // zombies go for them too
        if (d < 7 && z.state !== 'chase' && g.rng.chance(dt * 0.3)) { z.state = 'investigate'; z.tx = s.x; z.ty = s.y; }
      }
      if (s.dead) continue;
      s.shootT -= dt;
      let mx = 0, my = 0;
      const looterSees = s.hostile && dist < 11 && !g.mods.invisible && !g.over && g.los(s.x, s.y, p.x, p.y);
      if (looterSees && (!zt || zt.d > 2.5)) {
        // looters: keep at range and fire
        s.a = Math.atan2(p.y - s.y, p.x - s.x);
        if (s.gun) {
          if (dist < 4.5) { mx = -Math.cos(s.a); my = -Math.sin(s.a); }
          else if (dist > 8) { mx = Math.cos(s.a); my = Math.sin(s.a); }
          if (s.shootT <= 0) {
            s.shootT = g.rng.range(1.4, 2.2);
            g.onSound('shot', s.x, s.y);
            g.noise(s.x, s.y, 18);
            const hit = g.rng.chance(Math.max(0.15, 0.55 - dist * 0.03) * (p.moving ? 0.7 : 1));
            const ex = p.x + (hit ? 0 : g.rng.range(-1.2, 1.2)), ey = p.y + (hit ? 0 : g.rng.range(-1.2, 1.2));
            g.tracers.push({ x0: s.x, y0: s.y, x1: ex, y1: ey, t: 0.06 });
            if (hit) g.shotByLooter(s.name);
          }
        } else {
          mx = Math.cos(s.a); my = Math.sin(s.a);
          if (dist < 1.1 && s.shootT <= 0) { s.shootT = 1.1; s.swing = 0.4; g.onSound('swing', s.x, s.y); g.shotByLooter(s.name, true); }
        }
      } else if (zt) {
        // fight the dead
        s.a = Math.atan2(zt.y - s.y, zt.x - s.x);
        if (s.gun && zt.d > 1.2 && s.shootT <= 0 && g.los(s.x, s.y, zt.x, zt.y)) {
          s.shootT = 1.5;
          g.onSound('shot', s.x, s.y);
          g.noise(s.x, s.y, 16);
          g.tracers.push({ x0: s.x, y0: s.y, x1: zt.x, y1: zt.y, t: 0.06 });
          g.npcHitZombie(zt.z, 40, s.a);
        } else if (zt.d < 1.1 && s.shootT <= 0) {
          s.shootT = 0.9; s.swing = 0.4;
          g.onSound('swing', s.x, s.y);
          g.npcHitZombie(zt.z, 30, s.a);
        } else if (zt.d > 1) { mx = Math.cos(s.a) * 0.6; my = Math.sin(s.a) * 0.6; }
      } else {
        // wander towards somewhere, greet you when close
        if (!s.hostile && dist < 4) s.a = Math.atan2(p.y - s.y, p.x - s.x);
        else {
          if (Math.hypot(s.tx - s.x, s.ty - s.y) < 0.5 || g.rng.chance(dt * 0.05)) {
            const set = g.rng.pick(g.world.settlements);
            s.tx = set.x + g.rng.range(-6, 6); s.ty = set.y + g.rng.range(-6, 6);
          }
          s.a = Math.atan2(s.ty - s.y, s.tx - s.x);
          mx = Math.cos(s.a) * 0.55; my = Math.sin(s.a) * 0.55;
        }
        if (!s.hostile && !s.talked && dist < 6 && g.los(s.x, s.y, p.x, p.y)) {
          s.talked = true;
          g.msg(`${s.name} (Überlebende${s.name.endsWith('a') || ['Ewa', 'Katrin', 'Lena', 'Greta', 'Anja', 'Zofia'].includes(s.name) ? '' : 'r'}): „Nicht schießen! Ich bin noch lebendig.“`, 'info');
        }
      }
      const sp = 2.2 * dt;
      s.moving = !!(mx || my);
      if (s.moving) {
        s.anim += dt * 7;
        const nx = s.x + mx * sp, ny = s.y + my * sp;
        if (!g.world.solid(Math.floor(nx), Math.floor(s.y))) s.x = nx;
        if (!g.world.solid(Math.floor(s.x), Math.floor(ny))) s.y = ny;
      }
    }
  }

  save() {
    return this.list.filter((s) => !s.dead).map((s) => ({ ...s }));
  }
  load(d: Survivor[]) {
    this.list = (d ?? []).map((s) => ({ ...s }));
    this.nextId = this.list.reduce((m, s) => Math.max(m, s.id + 1), 1);
  }
}

export const SURVIVOR_ITEM_NAME = (id: string) => ITEMS[id]?.name ?? id;
