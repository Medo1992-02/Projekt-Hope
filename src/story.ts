// The emergency radio, the rescue you can reach, supply drops, a helicopter and the hordes at night.

import type { Game } from './game';
import { O, T } from './world';
import { rollLoot } from './items';

export interface Broadcast { day: number; hour: number; title: string; text: string; tag?: string }
export interface Marker { x: number; y: number; label: string; color: string }

/** the day of the boat, by difficulty */
const RESCUE_DAY = { leicht: 3, normal: 4, schwer: 5, albtraum: 6 };

export class Story {
  rescue = { x: 0, y: 0, sea: { x: 0, y: 0 }, town: '' };
  heli = { x: 0, y: 0, place: '' };
  rescueDay: number;
  /** how many broadcasts have arrived, how many you have read */
  heard = 0;
  read = 0;
  drops: { x: number; y: number }[] = [];
  /** the helicopter flying over: position and when it started */
  flyover: { x0: number; y0: number; x1: number; y1: number; t: number; dur: number } | null = null;
  private done = new Set<string>();
  broadcasts: Broadcast[] = [];

  constructor(private g: Game) {
    this.rescueDay = RESCUE_DAY[g.opts.difficulty];
    this.pickPlaces();
    this.write();
  }

  /** a beach near the biggest town for the boat, a field elsewhere for the helicopter */
  private pickPlaces() {
    const w = this.g.world;
    const towns = w.settlements.filter((s) => s.kind === 'stadt');
    const all = towns.length ? towns : w.settlements;
    let best = Infinity;
    for (const t of all) {
      for (let y = Math.max(2, t.y - 45); y < Math.min(w.H - 2, t.y + 45); y++)
        for (let x = Math.max(2, t.x - 45); x < Math.min(w.W - 2, t.x + 45); x++) {
          if (w.t(x, y) !== T.SAND || w.solid(x, y)) continue;
          // open water on one side, within a few steps
          let sea: { x: number; y: number } | null = null;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            let k = 1;
            while (k < 6 && w.isLand(x + dx * k, y + dy * k)) k++;
            if (k < 6 && w.t(x + dx * (k + 4), y + dy * (k + 4)) === T.DEEP) { sea = { x: dx, y: dy }; break; }
          }
          if (!sea) continue;
          const d = Math.hypot(x - t.x, y - t.y) + Math.abs(Math.hypot(x - w.start.x, y - w.start.y) - 70) * 0.3;
          if (d < best) { best = d; this.rescue = { x: x + 0.5, y: y + 0.5, sea, town: t.name }; }
        }
    }
    // no beach near a town: the nearest stretch of sand by the sea anywhere
    if (!this.rescue.town) {
      const t0 = all[0];
      let bd0 = Infinity;
      for (let y = 2; y < w.H - 2; y++)
        for (let x = 2; x < w.W - 2; x++) {
          if (w.solid(x, y) || !w.isLand(x, y)) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (w.isLand(x + dx, y + dy)) continue;
            const d = Math.hypot(x - t0.x, y - t0.y);
            if (d < bd0) { bd0 = d; this.rescue = { x: x + 0.5, y: y + 0.5, sea: { x: dx, y: dy }, town: t0.name }; }
          }
        }
    }
    // the helicopter lands on open ground in another settlement
    const other = w.settlements.filter((s) => s.name !== this.rescue.town).sort((a, b) => Math.hypot(b.x - this.rescue.x, b.y - this.rescue.y) - Math.hypot(a.x - this.rescue.x, a.y - this.rescue.y))[0] ?? w.settlements[0];
    let bd = Infinity;
    for (let y = Math.max(3, other.y - 30); y < Math.min(w.H - 3, other.y + 30); y++)
      for (let x = Math.max(3, other.x - 30); x < Math.min(w.W - 3, other.x + 30); x++) {
        let free = true;
        for (let dy = -2; dy <= 2 && free; dy++) for (let dx = -2; dx <= 2 && free; dx++) if (w.solid(x + dx, y + dy) || w.o(x + dx, y + dy) !== O.NONE || !w.isLand(x + dx, y + dy) || w.bid[w.idx(x + dx, y + dy)] >= 0) free = false;
        if (!free) continue;
        const d = Math.abs(Math.hypot(x - other.x, y - other.y) - 12);
        if (d < bd) { bd = d; this.heli = { x: x + 0.5, y: y + 0.5, place: other.name }; }
      }
    if (!this.heli.place) this.heli = { x: other.x + 0.5, y: other.y + 0.5, place: other.name };
  }

  private write() {
    const D = this.rescueDay, town = this.rescue.town, place = this.heli.place;
    this.broadcasts = [
      { day: 1, hour: 8.6, title: 'Notfunk Nadeschda', text: 'Hier spricht der Katastrophenschutz. Bleiben Sie in Ihren Häusern. Verriegeln Sie Türen und Fenster. Erkrankte sind nicht mehr ansprechbar – nähern Sie sich ihnen auf keinen Fall.' },
      { day: 1, hour: 14, title: 'Eine fremde Stimme', tag: 'trader', text: `…hört mich jemand? Hier ist Mirek aus ${this.g.trader.place}. Ich habe mich verschanzt und habe Vorräte zum Tauschen. Kommt tagsüber vorbei, ich stehe vor meinem Haus am Dorfplatz. Und bitte … meine Enkelin hat Fieber. Wer Antibiotika hat, wird belohnt.` },
      { day: 1, hour: 19, title: 'Lage auf der Insel', text: 'Die Fähre nach Kaltenmost verkehrt nicht mehr. Die Brücke zum Festland ist gesperrt. Militärische Hilfe ist angefordert. Hören Sie weiter auf dieser Frequenz.' },
      { day: 2, hour: 9, title: 'EVAKUIERUNG', tag: 'rescue', text: `Ein Schiff der Marine kommt am Tag ${D} zwischen 6 und 10 Uhr morgens zum Strand bei ${town}. Ein Schlauchboot holt Überlebende ab. Der Treffpunkt ist auf Ihrer Karte markiert.` },
      { day: 2, hour: 15, title: 'Militärposten', tag: 'outpost', text: `Achtung: Der Militärposten bei ${this.g.world.outpost?.near ?? 'der Insel'} wurde überrannt. Die Soldaten sind … nicht mehr sie selbst. Dort lagern Waffen und Munition. Wer hingeht, tut es auf eigene Gefahr.` },
      { day: 2, hour: 21, title: 'Hinweis', text: 'Die Toten reagieren auf Lärm. Schüsse, zerbrechendes Glas und Hämmern locken sie an. Im Dunkeln sehen sie schlecht – aber sie hören Sie.' },
      { day: 3, hour: 10, title: 'Versorgungsflug', tag: 'drop', text: 'Ein Flugzeug wirft heute Mittag Versorgungskisten über der Insel ab. Achten Sie auf roten Rauch.' },
      { day: 3, hour: 18, title: 'Warnung', text: 'Große Gruppen der Toten ziehen nachts umher. Sichern Sie Ihr Versteck vor Einbruch der Dunkelheit.' },
      { day: Math.max(2, D - 1), hour: 18.5, title: 'Erinnerung', text: `Morgen früh, zwischen 6 und 10 Uhr: Strand bei ${town}. Das Schiff wartet nicht. Viel Glück.` },
      { day: D, hour: 5.5, title: 'Das Schiff ist da', tag: 'ship', text: `Das Schiff liegt vor dem Strand bei ${town}. Das Schlauchboot wartet bis 10 Uhr. Das Schiffshorn wird die Toten anlocken – beeilen Sie sich.` },
      { day: D, hour: 10.1, title: 'Abgefahren', tag: 'heli', text: `Das Schiff musste ablegen. Letzte Chance: Ein Hubschrauber landet am Tag ${D + 3} zwischen 12 und 15 Uhr bei ${place}. Der Landeplatz ist markiert.` },
      { day: D + 3, hour: 11.5, title: 'Hubschrauber im Anflug', text: `Der Hubschrauber landet gleich bei ${place}. Er wartet bis 15 Uhr.` },
      { day: D + 3, hour: 15.1, title: 'Funkstille', tag: 'last', text: 'Der Hubschrauber ist ohne Sie zurückgeflogen. Wir verlieren den Kontakt zur Insel. Halten Sie durch, so lange Sie können.' },
    ].filter((b) => b.tag !== 'outpost' || this.g.world.outpost).sort((a, b) => a.day - b.day || a.hour - b.hour);
  }

  /** time as days since the start, so broadcasts can be compared */
  private now() { return this.g.day + this.g.hour / 24; }
  private at(b: { day: number; hour: number }) { return b.day + b.hour / 24; }

  /** every third night the moon turns red and a horde roams */
  get bloodMoon() {
    const g = this.g;
    return (g.day % 3 === 0 && g.hour >= 21.5) || (g.day > 1 && (g.day - 1) % 3 === 0 && g.hour < 5);
  }

  get shipActive() { const g = this.g; return !g.rescued && g.day === this.rescueDay && g.hour >= 5.5 && g.hour < 10; }
  get heliActive() { const g = this.g; return !g.rescued && g.day === this.rescueDay + 3 && g.hour >= 11.5 && g.hour < 15; }

  /** what to do next, shown on the screen */
  objective(): { text: string; x: number; y: number } | null {
    const g = this.g;
    if (g.rescued) return null;
    const known = (tag: string) => this.broadcasts.slice(0, this.heard).some((b) => b.tag === tag);
    if (known('last')) return null;
    if (known('heli')) return { text: this.heliActive ? `Zum Hubschrauber bei ${this.heli.place} – bis 15 Uhr!` : `Hubschrauber: Tag ${this.rescueDay + 3}, 12–15 Uhr, ${this.heli.place}`, x: this.heli.x, y: this.heli.y };
    if (known('rescue')) return { text: this.shipActive ? `Zum Schlauchboot am Strand bei ${this.rescue.town} – bis 10 Uhr!` : `Rettung: Tag ${this.rescueDay}, 6–10 Uhr, Strand bei ${this.rescue.town}`, x: this.rescue.x, y: this.rescue.y };
    return { text: this.g.hasItem('funkgeraet') ? 'Überlebe und hör den Notfunk' : 'Überlebe – finde ein Radio', x: NaN, y: NaN };
  }

  markers(): Marker[] {
    const out: Marker[] = [];
    const known = (tag: string) => this.broadcasts.slice(0, this.heard).some((b) => b.tag === tag);
    if (known('rescue') && !known('heli')) out.push({ x: this.rescue.x, y: this.rescue.y, label: 'Rettung', color: '#3a9aff' });
    if (known('heli') && !known('last')) out.push({ x: this.heli.x, y: this.heli.y, label: 'Hubschrauber', color: '#3a9aff' });
    for (const d of this.drops) out.push({ x: d.x, y: d.y, label: 'Abwurf', color: '#ff5a3a' });
    if (this.g.boat.seen) out.push({ x: this.g.boat.x, y: this.g.boat.y, label: 'Fischerboot', color: '#5aa0e0' });
    if (this.g.home) out.push({ x: this.g.home.x, y: this.g.home.y, label: 'Zuhause', color: '#e0a43a' });
    const op = this.g.world.outpost;
    if (op && known('outpost')) out.push({ x: op.x, y: op.y, label: 'Militärposten', color: '#c8a040' });
    if (known('trader')) out.push({ x: this.g.trader.x, y: this.g.trader.y, label: 'Mirek (Händler)', color: '#4ad07a' });
    return out;
  }

  update(dt: number) {
    const g = this.g;
    const t = this.now();
    // new broadcasts reach you only with a radio
    while (this.heard < this.broadcasts.length && this.at(this.broadcasts[this.heard]) <= t) {
      const b = this.broadcasts[this.heard];
      if (!g.hasItem('funkgeraet')) {
        // missed it, but the important ones are repeated until you hear them
        if (!b.tag) { this.heard++; if (this.read === this.heard - 1) this.read = this.heard; continue; }
        break;
      }
      this.heard++;
      g.onSound('radio', g.player.x, g.player.y);
      g.msg(`Funkmeldung: ${b.title} – Radio öffnen`, 'warn');
      g.onBroadcast();
    }
    // events tied to the clock
    this.once('drop', g.day >= 3 && (g.day > 3 || g.hour >= 12), () => this.supplyDrop());
    this.once('heli1', g.day === 2 && g.hour >= 15, () => this.startFlyover());
    this.once('heli2', g.day === 5 && g.hour >= 9.5, () => this.startFlyover());
    for (let d = 3; d <= 30; d += 3) {
      this.once(`moon${d}`, g.day === d && g.hour >= 21.5, () => g.msg('Der Mond färbt sich blutrot … heute Nacht kommt eine Horde.', 'bad'));
      this.once(`horde${d}`, g.day === d && g.hour >= 23, () => this.horde(d));
    }
    this.once('horn', this.shipActive && g.hour >= 6, () => {
      g.onSound('horn', g.player.x, g.player.y);
      g.noise(this.rescue.x, this.rescue.y, 45);
      g.msg('Ein Schiffshorn dröhnt über die Insel …', 'warn');
    });
    this.once('rotor', this.heliActive && g.hour >= 12, () => { g.onSound('heli', g.player.x, g.player.y); g.noise(this.heli.x, this.heli.y, 40); });
    // reaching the rescue
    const p = g.player;
    const boat = { x: this.rescue.x, y: this.rescue.y };
    if (this.shipActive && g.hour >= 6 && Math.hypot(p.x - boat.x, p.y - boat.y) < 2.6) g.win('Du bist ins Schlauchboot gesprungen und wurdest vom Schiff gerettet.');
    if (this.heliActive && g.hour >= 12 && Math.hypot(p.x - this.heli.x, p.y - this.heli.y) < 3.2) g.win('Der Hubschrauber hat dich aufgenommen und von der Insel geflogen.');
    // the helicopter flying over makes noise along its way
    if (this.flyover) {
      const f = this.flyover;
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) this.flyover = null;
      else if (Math.floor(f.t) !== Math.floor(f.t - dt)) g.noise(f.x0 + (f.x1 - f.x0) * k, f.y0 + (f.y1 - f.y0) * k, 22);
    }
  }

  /** run an event once; if it returns false it is tried again later */
  private once(key: string, when: boolean, fn: () => void | boolean) {
    if (!when || this.done.has(key)) return;
    if (fn() === false) return;
    this.done.add(key);
  }

  private supplyDrop() {
    const g = this.g, w = g.world, p = g.player;
    for (let k = 0; k < 600; k++) {
      const a = g.rng.range(0, Math.PI * 2), d = g.rng.range(18, 40);
      const x = Math.floor(p.x + Math.cos(a) * d), y = Math.floor(p.y + Math.sin(a) * d);
      if (!w.inside(x, y) || w.solid(x, y) || w.o(x, y) !== O.NONE || w.bid[w.idx(x, y)] >= 0 || !w.isLand(x, y)) continue;
      const i = w.idx(x, y);
      w.containers.set(i, { type: 'abwurf', items: rollLoot('abwurf', () => g.rng.next(), 0) });
      w.set(i, O.CRATE);
      this.drops.push({ x: x + 0.5, y: y + 0.5 });
      g.onSound('plane', p.x, p.y);
      g.noise(x + 0.5, y + 0.5, 15);
      g.msg('Ein Flugzeug hat eine Versorgungskiste abgeworfen – sie ist auf der Karte markiert.', 'good');
      return true;
    }
    return false;
  }

  private startFlyover() {
    const g = this.g, p = g.player;
    const a = g.rng.range(0, Math.PI * 2);
    this.flyover = { x0: p.x - Math.cos(a) * 60, y0: p.y - Math.sin(a) * 60, x1: p.x + Math.cos(a) * 60, y1: p.y + Math.sin(a) * 60, t: 0, dur: 14 };
    g.onSound('heli', p.x, p.y);
    g.msg('Ein Hubschrauber donnert über dich hinweg … und lockt die Toten an!', 'warn');
  }

  private horde(day: number) {
    const g = this.g;
    g.spawnHordeAround(10 + day * 2, 24, 34);
    g.msg('Eine Horde ist im Anmarsch. Versteck dich!', 'bad');
  }

  save() {
    // progress is kept as a point in time, so new broadcasts in an update do not shift it
    const upTo = (n: number) => (n > 0 ? this.at(this.broadcasts[n - 1]) : 0);
    return { heard: this.heard, read: this.read, heardUpTo: upTo(this.heard), readUpTo: upTo(this.read), done: [...this.done], drops: this.drops };
  }
  load(d: { heard: number; read: number; heardUpTo?: number; readUpTo?: number; done: string[]; drops?: { x: number; y: number }[] }) {
    const count = (t: number) => this.broadcasts.filter((b) => this.at(b) <= t + 1e-6).length;
    this.heard = d.heardUpTo !== undefined ? count(d.heardUpTo) : d.heard ?? 0;
    this.read = d.readUpTo !== undefined ? count(d.readUpTo) : d.read ?? 0;
    this.done = new Set(d.done ?? []);
    this.drops = d.drops ?? [];
  }
}
