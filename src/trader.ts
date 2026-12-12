// Mirek, a survivor who barricaded himself in a village house and trades with you.

import type { Game } from './game';
import { O, T } from './world';
import { makeItem, addItem, ITEMS } from './items';

export interface Offer { give: [string, number][]; get: [string, number][]; left: number }

export class Trader {
  x = 0; y = 0; a = 0; place = '';
  shootT = 0;
  questDone = false;
  offers: Offer[] = [
    { give: [['fleisch_roh', 2]], get: [['verband', 2], ['wasser', 1]], left: 4 },
    { give: [['wodka', 1]], get: [['mun9', 8]], left: 4 },
    { give: [['kartoffel', 4]], get: [['konserve', 1], ['schokolade', 1]], left: 5 },
    { give: [['naegel', 10]], get: [['benzin', 1]], left: 3 },
    { give: [['stoff', 3], ['wodka', 1]], get: [['molotow', 2]], left: 3 },
    { give: [['bretter', 3]], get: [['saatgut', 3]], left: 3 },
    { give: [['schmerzmittel', 2]], get: [['schrot', 6]], left: 3 },
    { give: [['pistole', 1]], get: [['erstehilfe', 1], ['antibiotika', 1]], left: 1 },
  ];

  constructor(private g: Game) {
    this.pickHome();
  }

  /** a village away from where you start, next to a house */
  private pickHome() {
    const w = this.g.world;
    const villages = w.settlements.filter((s) => s.kind === 'dorf').sort((a, b) => Math.abs(Math.hypot(a.x - w.start.x, a.y - w.start.y) - 55) - Math.abs(Math.hypot(b.x - w.start.x, b.y - w.start.y) - 55));
    const home = villages[0] ?? w.settlements[0];
    this.place = home.name;
    let best = Infinity;
    for (let y = home.y - 10; y <= home.y + 10; y++)
      for (let x = home.x - 10; x <= home.x + 10; x++) {
        if (!w.inside(x, y) || w.solid(x, y) || w.bid[w.idx(x, y)] >= 0 || !w.isLand(x, y) || w.o(x, y) !== O.NONE) continue;
        const t = w.t(x, y);
        if (t === T.SHALLOW) continue;
        const d = Math.hypot(x - home.x, y - home.y);
        if (d < best) { best = d; this.x = x + 0.5; this.y = y + 0.5; }
      }
  }

  near(r = 1.8) { return Math.hypot(this.g.player.x - this.x, this.g.player.y - this.y) < r; }

  canTrade(o: Offer) {
    return o.left > 0 && o.give.every(([id, n]) => this.g.hasItem(id, n));
  }

  trade(o: Offer) {
    const g = this.g;
    if (!this.canTrade(o)) return false;
    for (const [id, n] of o.give) g.consume(id, n);
    for (const [id, n] of o.get) {
      const it = makeItem(id, n);
      if (it.loaded !== undefined) it.loaded = ITEMS[id].magazine;
      addItem(g.player.inv, it);
    }
    o.left--;
    g.autoWear();
    g.onSound('pickup', this.x, this.y);
    g.msg('Mirek: „Gutes Geschäft.“', 'good');
    g.onInvChange();
    return true;
  }

  /** his granddaughter has a fever */
  giveMedicine() {
    const g = this.g;
    if (this.questDone || !g.hasItem('antibiotika')) return false;
    g.consume('antibiotika', 1);
    this.questDone = true;
    const gun = makeItem('flinte', 1);
    gun.loaded = 2;
    addItem(g.player.inv, gun);
    addItem(g.player.inv, makeItem('schrot', 10));
    g.stats.quest = 1;
    g.onSound('achieve', this.x, this.y);
    g.msg('Mirek: „Danke … Gott segne dich. Nimm meine Flinte – du brauchst sie mehr als ich.“', 'good');
    g.onInvChange();
    return true;
  }

  update(dt: number) {
    const g = this.g;
    const p = g.player;
    // he watches you, and shoots the dead that come too close
    this.a = Math.atan2(p.y - this.y, p.x - this.x);
    this.shootT -= dt;
    if (this.shootT > 0) return;
    for (const z of g.zombies) {
      if (z.dead || Math.hypot(z.x - this.x, z.y - this.y) > 7 || !g.los(this.x, this.y, z.x, z.y)) continue;
      this.shootT = 1.6;
      this.a = Math.atan2(z.y - this.y, z.x - this.x);
      g.onSound('shot', this.x, this.y);
      g.tracers.push({ x0: this.x, y0: this.y, x1: z.x, y1: z.y, t: 0.06 });
      z.hp -= 45;
      if (z.hp <= 0) { z.dead = true; z.deadT = 0; z.fallDir = 1; }
      else { z.stagger = 0.4; z.hitT = 0.15; }
      g.noise(this.x, this.y, 14);
      return;
    }
    this.shootT = 0.5;
  }

  save() { return { questDone: this.questDone, left: this.offers.map((o) => o.left) }; }
  load(d: { questDone: boolean; left: number[] }) {
    this.questDone = !!d.questDone;
    (d.left ?? []).forEach((n, k) => { if (this.offers[k]) this.offers[k].left = n; });
  }
}
