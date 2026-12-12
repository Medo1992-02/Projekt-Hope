// Island generator: terrain, roads, villages (Dorf) and towns (Stadt) with a German–Slavic mix.

import { Rng, fbm, hash2 } from './rng';
import { ContainerType, Item } from './items';

export const T = {
  DEEP: 0, SHALLOW: 1, SAND: 2, GRASS: 3, FOREST: 4, DIRT: 5, ROAD: 6, COBBLE: 7,
  WOOD: 8, TILE: 9, FIELD: 10, SWAMP: 11, ROCK: 12,
} as const;

/** natural regions of the island */
export const B = {
  WIESE: 0, MISCHWALD: 1, BIRKENWALD: 2, TAIGA: 3, MOOR: 4, HEIDE: 5, STEPPE: 6, FELSEN: 7, STRAND: 8,
} as const;

export const BIOME_NAMES = [
  'Wiesen', 'Mischwald', 'Birkenhain', 'Nordwald (Taiga)', 'Schwarzes Moor', 'Heide', 'Sonnenblumensteppe', 'Felsklippen', 'Strand',
];

export const O = {
  NONE: 0, WALL: 1, DOOR: 2, DOOR_OPEN: 3, WINDOW: 4, WINDOW_BROKEN: 5, TREE: 6, CONTAINER: 7,
  BED: 8, BUSH: 9, FENCE: 10, CAR: 11, TABLE: 12, WELL: 13, CROSS: 14, WINDOW_OPEN: 15, ROCK: 16, REEDS: 17, FLOWERS: 18, LOG: 19,
  DEBRIS: 20, BARREL: 21, BARRIER: 22, CORPSE: 23, SLEIGH: 24, CRATE: 25, PUMP: 26, TENT: 27, MILCRATE: 28, SANDBAG: 29, HELIWRECK: 30, HOCHSITZ: 31,
} as const;

export type Style = 'fachwerk' | 'holz' | 'putz' | 'ziegel';
export type BuildingKind = 'haus' | 'laden' | 'apotheke' | 'polizei' | 'werkstatt' | 'kirche' | 'gasthaus' | 'scheune';

export interface Building {
  id: number;
  x: number; y: number; w: number; h: number;
  kind: BuildingKind;
  style: Style;
  roof: string;
  label?: string;
  dome?: 'zwiebel' | 'spitz';
  /** burnt out: black walls, half the roof gone */
  ruined?: boolean;
  /** words sprayed on an outside wall */
  graffiti?: string;
}

export interface Settlement {
  name: string;
  kind: 'stadt' | 'dorf';
  x: number; y: number;
}

export interface Container {
  type: ContainerType;
  items: Item[] | null; // null until first opened
  seen?: boolean;
}

export const DOOR_HP = 140;
export const WINDOW_HP = 12;
export const PLANK_HP = 70;
export const MAX_PLANKS = 4;

const ROOFS: Record<Style, string[]> = {
  fachwerk: ['#9b3b2a', '#84321f', '#a8492f'],
  holz: ['#4f6b3a', '#4c5d6e', '#5b4636', '#3f5f5a'],
  putz: ['#6a6a6a', '#7a4a32', '#56606b'],
  ziegel: ['#7d2f24', '#6b2a22', '#8c3a2b'],
};

const GRAFFITI = [
  'HILFE', 'SIE SIND DRIN', 'EVAKUIERUNG → FÄHRE', 'NICHT ÖFFNEN', 'KEINE HOFFNUNG', 'POMOCY', 'TOT', 'WIR LEBEN NOCH',
  'NADESCHDA?', 'KOPF ZIELEN', 'BEISS NICHT', 'GOTT HILF UNS', 'GEHT NACH NORDEN', '3 DRIN – 1 GEBISSEN',
];

const TOWN_NAMES = ['Weißgrad', 'Kaltenmost'];
const VILLAGE_NAMES = ['Lipowitz', 'Dobrau', 'Birkenow', 'Zelenbach', 'Sosnitz', 'Hollerbrod', 'Wendisch-Rade'];

const LABELS: Partial<Record<BuildingKind, string[]>> = {
  laden: ['Lebensmittel · Sklep', 'Konsum · Potraviny', 'Dorfladen · Sklepik'],
  apotheke: ['Apotheke · Apteka'],
  polizei: ['Polizei · Milicja'],
  werkstatt: ['Werkstatt · Dílna'],
  gasthaus: ['Gasthaus · Krčma', 'Zum Bären · Gospoda'],
  kirche: ['Kirche · Cerkiew'],
};

export class World {
  readonly W: number;
  readonly H: number;
  readonly seed: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  obj: Uint8Array;
  bid: Int16Array;
  hp = new Map<number, number>(); // door / window health
  planks = new Map<number, number>(); // barricade planks per tile
  containers = new Map<number, Container>();
  buildings: Building[] = [];
  settlements: Settlement[] = [];
  zombieSpawns: { x: number; y: number }[] = [];
  /** blood that was already there when you arrived */
  startBlood: { x: number; y: number; r: number }[] = [];
  start = { x: 0, y: 0 };
  /** where Santa's sleigh came down */
  sleigh: { x: number; y: number } | null = null;
  /** an overrun army post: where it is and where its dead soldiers stand */
  outpost: { x: number; y: number; near: string } | null = null;
  outpostSpawns: { x: number; y: number }[] = [];
  /** places worth the walk, shown on the map once found or heard of */
  pois: { x: number; y: number; kind: 'lazarett' | 'heli' | 'jagd'; name: string }[] = [];
  /** the dead who were doctors, around the field hospital */
  poiSpawns: { x: number; y: number; look: number }[] = [];
  /** tiles changed since generation (for saving) */
  modified = new Set<number>();
  /** locked doors that were opened from inside or levered open */
  unlocked = new Set<number>();
  onChange: (i: number) => void = () => {};

  private rng: Rng;

  constructor(seed: number, size = 256) {
    this.seed = seed;
    this.W = size;
    this.H = size;
    this.terrain = new Uint8Array(size * size);
    this.biome = new Uint8Array(size * size);
    this.obj = new Uint8Array(size * size);
    this.bid = new Int16Array(size * size).fill(-1);
    this.rng = new Rng(seed);
    this.generate();
  }

  idx(x: number, y: number) {
    return y * this.W + x;
  }
  inside(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.W && y < this.H;
  }
  t(x: number, y: number) {
    return this.inside(x, y) ? this.terrain[this.idx(x, y)] : T.DEEP;
  }
  o(x: number, y: number) {
    return this.inside(x, y) ? this.obj[this.idx(x, y)] : O.NONE;
  }
  isLand(x: number, y: number) {
    const t = this.t(x, y);
    return t !== T.DEEP && t !== T.SHALLOW;
  }

  /** Blocks movement. */
  solid(x: number, y: number): boolean {
    if (!this.inside(x, y)) return true;
    const i = this.idx(x, y);
    if (this.terrain[i] === T.DEEP) return true;
    if (this.planks.get(i)) return true;
    const o = this.obj[i];
    return !(o === O.NONE || o === O.DOOR_OPEN || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN || o === O.BUSH || o === O.REEDS || o === O.FLOWERS || o === O.DEBRIS || o === O.CORPSE);
  }

  /** An open or smashed window: you have to climb through it. */
  climbable(x: number, y: number) {
    if (!this.inside(x, y)) return false;
    const o = this.obj[this.idx(x, y)];
    return o === O.WINDOW_OPEN || o === O.WINDOW_BROKEN;
  }

  /** Some front doors are locked: break them open or unlock them from inside. */
  locked(i: number) {
    return this.obj[i] === O.DOOR && !this.unlocked.has(i) && !this.planks.get(i) && hash2(i % this.W, Math.floor(i / this.W), this.seed + 313) < 0.4;
  }

  /** Furniture right behind a door or window: a crowd of zombies can shove it away. */
  blocksEntry(i: number) {
    const o = this.obj[i];
    if (o !== O.CONTAINER && o !== O.BED && o !== O.TABLE) return false;
    for (const d of [1, -1, this.W, -this.W]) {
      const n = this.obj[i + d];
      if (n === O.DOOR || n === O.DOOR_OPEN || n === O.WINDOW || n === O.WINDOW_OPEN || n === O.WINDOW_BROKEN) return true;
    }
    return false;
  }

  /** Blocks sight. */
  opaque(x: number, y: number): boolean {
    if (!this.inside(x, y)) return true;
    const i = this.idx(x, y);
    const o = this.obj[i];
    if (this.planks.get(i)) return true;
    return o === O.WALL || o === O.DOOR || o === O.TREE;
  }

  /** Zombies can break this to get through. */
  breakable(i: number): boolean {
    const o = this.obj[i];
    return o === O.DOOR || o === O.WINDOW || (this.planks.get(i) ?? 0) > 0 || this.blocksEntry(i);
  }

  set(i: number, o: number) {
    this.obj[i] = o;
    this.modified.add(i);
    this.onChange(i);
  }

  /** Damage a door/window/barricade. Returns true if it gave way. */
  damage(i: number, dmg: number): boolean {
    const p = this.planks.get(i) ?? 0;
    if (p > 0) {
      const key = -1 - i; // plank health stored under negative key
      const h = (this.hp.get(key) ?? PLANK_HP) - dmg;
      if (h <= 0) {
        this.planks.set(i, p - 1);
        this.hp.delete(key);
        this.modified.add(i);
        this.onChange(i);
        return p - 1 === 0 && !this.solid(i % this.W, Math.floor(i / this.W));
      }
      this.hp.set(key, h);
      return false;
    }
    const o = this.obj[i];
    if (o !== O.DOOR && o !== O.WINDOW) return true;
    const h = (this.hp.get(i) ?? (o === O.DOOR ? DOOR_HP : WINDOW_HP)) - dmg;
    if (h <= 0) {
      this.hp.set(i, 0);
      this.set(i, o === O.DOOR ? O.DOOR_OPEN : O.WINDOW_BROKEN);
      return true;
    }
    this.hp.set(i, h);
    return false;
  }

  doorBroken(i: number) {
    return this.hp.get(i) === 0;
  }

  // ---------------------------------------------------------------- generation

  private generate() {
    this.genTerrain();
    this.placeSettlements();
    this.genRoads();
    for (const s of this.settlements) {
      if (s.kind === 'stadt') this.buildTown(s);
      else this.buildVillage(s);
    }
    this.scatterNature();
    this.scatterCars();
    this.scatterApocalypse();
    this.placeZombies();
    this.placeSleigh();
    this.placePumps();
    this.placeOutpost();
    this.placePois();
  }

  /** fuel pumps at the roadside in the towns */
  private placePumps() {
    const r = new Rng(this.seed + 818);
    for (const s of this.settlements.filter((q) => q.kind === 'stadt')) {
      let n = 0;
      for (let k = 0; k < 3000 && n < 2; k++) {
        const x = s.x + r.int(-22, 22), y = s.y + r.int(-22, 22);
        if (!this.inside(x, y) || this.t(x, y) !== T.ROAD || this.o(x, y) !== O.NONE || this.nearDoor(x, y, 2)) continue;
        const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => this.t(x + dx, y + dy) === T.ROAD && this.o(x + dx, y + dy) === O.NONE).length;
        if (free < 3) continue;
        this.obj[this.idx(x, y)] = O.PUMP;
        n++;
      }
    }
  }

  /** an army post on open ground, overrun: tents, sandbags, crates of weapons */
  private placeOutpost() {
    const r = new Rng(this.seed + 4711);
    const plants: number[] = [O.NONE, O.TREE, O.BUSH, O.FLOWERS, O.ROCK, O.REEDS, O.LOG, O.DEBRIS];
    const ok = (cx: number, cy: number, far: number) => {
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          if (!this.inside(cx + dx, cy + dy)) return false;
          const i = this.idx(cx + dx, cy + dy), t = this.terrain[i];
          if ((t !== T.GRASS && t !== T.FIELD && t !== T.DIRT && t !== T.FOREST) || !plants.includes(this.obj[i]) || this.bid[i] >= 0 || this.containers.has(i)) return false;
        }
      if (Math.hypot(cx - this.start.x, cy - this.start.y) < far) return false;
      return !this.settlements.some((s) => Math.hypot(s.x - cx, s.y - cy) < far * 0.4);
    };
    for (let k = 0; k < 40000; k++) {
      const cx = r.int(8, this.W - 9), cy = r.int(8, this.H - 9);
      if (!ok(cx, cy, k < 20000 ? 45 : 25)) continue;
      // clear the ground
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const i = this.idx(cx + dx, cy + dy); this.obj[i] = O.NONE; if (this.terrain[i] === T.FOREST) this.terrain[i] = T.DIRT; }
      const set = (x: number, y: number, o: number) => { this.obj[this.idx(x, y)] = o; };
      // a ring of sandbags with a gap on two sides
      for (let d = -4; d <= 4; d++) {
        if (Math.abs(d) > 1) { set(cx + d, cy - 4, O.SANDBAG); set(cx + d, cy + 4, O.SANDBAG); }
        if (Math.abs(d) < 4) { set(cx - 4, cy + d, O.SANDBAG); set(cx + 4, cy + d, O.SANDBAG); }
      }
      set(cx - 2, cy - 1, O.TENT); set(cx + 2, cy - 1, O.TENT);
      for (const [x, y] of [[cx - 1, cy + 2], [cx + 1, cy + 2], [cx + 2, cy + 2]]) {
        set(x, y, O.MILCRATE);
        this.containers.set(this.idx(x, y), { type: 'militaer', items: null });
      }
      const near = this.settlements.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
      this.outpost = { x: cx + 0.5, y: cy + 0.5, near: near?.name ?? '' };
      for (let n = 0; n < 9; n++) {
        const x = cx + r.int(-6, 6), y = cy + r.int(-6, 6);
        if (!this.solid(x, y) && this.isLand(x, y)) this.outpostSpawns.push({ x: x + 0.5, y: y + 0.5 });
      }
      this.zombieSpawns = this.zombieSpawns.filter((z) => Math.hypot(z.x - cx, z.y - cy) > 6);
      return;
    }
  }

  /** a field hospital, a crashed army helicopter and hunting stands in the woods */
  private placePois() {
    const r = new Rng(this.seed + 6060);
    const plants: number[] = [O.NONE, O.TREE, O.BUSH, O.FLOWERS, O.ROCK, O.REEDS, O.LOG, O.DEBRIS];
    const free = (cx: number, cy: number, rad: number, forest = false) => {
      for (let dy = -rad; dy <= rad; dy++)
        for (let dx = -rad; dx <= rad; dx++) {
          if (!this.inside(cx + dx, cy + dy)) return false;
          const i = this.idx(cx + dx, cy + dy), t = this.terrain[i];
          if ((t !== T.GRASS && t !== T.FIELD && t !== T.DIRT && t !== T.FOREST) || !plants.includes(this.obj[i]) || this.bid[i] >= 0 || this.containers.has(i)) return false;
        }
      if (forest && this.terrain[this.idx(cx, cy)] !== T.FOREST) return false;
      if (Math.hypot(cx - this.start.x, cy - this.start.y) < 30) return false;
      if (this.outpost && Math.hypot(cx - this.outpost.x, cy - this.outpost.y) < 20) return false;
      if (this.pois.some((p) => Math.hypot(p.x - cx, p.y - cy) < 25)) return false;
      return !this.settlements.some((s) => Math.hypot(s.x - cx, s.y - cy) < 14);
    };
    const clear = (cx: number, cy: number, rad: number) => {
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { const i = this.idx(cx + dx, cy + dy); this.obj[i] = O.NONE; if (this.terrain[i] === T.FOREST) this.terrain[i] = T.DIRT; }
    };
    const near = (cx: number, cy: number) => this.settlements.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]?.name ?? '';
    const set = (x: number, y: number, o: number, c?: ContainerType) => { const i = this.idx(x, y); this.obj[i] = o; if (c) this.containers.set(i, { type: c, items: null }); };
    // field hospital: white tents, stretchers with the dead, medicine crates
    for (let k = 0; k < 30000; k++) {
      const cx = r.int(8, this.W - 9), cy = r.int(8, this.H - 9);
      if (!free(cx, cy, 4)) continue;
      clear(cx, cy, 4);
      set(cx - 2, cy - 2, O.TENT); set(cx + 2, cy - 2, O.TENT); set(cx, cy + 2, O.TENT);
      set(cx - 1, cy, O.MILCRATE, 'lazarett'); set(cx + 1, cy, O.MILCRATE, 'lazarett'); set(cx + 3, cy + 1, O.MILCRATE, 'lazarett');
      for (const [x, y] of [[cx - 3, cy + 1], [cx - 2, cy + 3], [cx + 2, cy + 3], [cx + 3, cy - 0]]) set(x, y, O.CORPSE, 'leiche');
      for (const [x, y] of [[cx - 4, cy - 4], [cx + 4, cy - 4], [cx - 4, cy + 4], [cx + 4, cy + 4]]) set(x, y, O.BARRIER);
      this.pois.push({ x: cx + 0.5, y: cy + 0.5, kind: 'lazarett', name: `Feldlazarett bei ${near(cx, cy)}` });
      for (let n = 0; n < 6; n++) this.poiSpawns.push({ x: cx + r.int(-5, 5) + 0.5, y: cy + r.int(-5, 5) + 0.5, look: r.int(0, 9999) * 100 + 92 });
      break;
    }
    // an army helicopter that came down in a field
    for (let k = 0; k < 30000; k++) {
      const cx = r.int(8, this.W - 9), cy = r.int(8, this.H - 9);
      if (!free(cx, cy, 3)) continue;
      clear(cx, cy, 3);
      set(cx, cy, O.HELIWRECK, 'heli');
      for (const [x, y] of [[cx + 2, cy + 2], [cx - 2, cy + 2]]) set(x, y, O.CORPSE, 'leiche');
      set(cx - 2, cy - 2, O.MILCRATE, 'militaer');
      this.pois.push({ x: cx + 0.5, y: cy + 0.5, kind: 'heli', name: 'Hubschrauberwrack' });
      for (let n = 0; n < 4; n++) this.poiSpawns.push({ x: cx + r.int(-5, 5) + 0.5, y: cy + r.int(-5, 5) + 0.5, look: r.int(0, 9999) * 100 + 97 });
      break;
    }
    // hunting stands deep in the woods
    let stands = 0;
    for (let k = 0; k < 40000 && stands < 3; k++) {
      const cx = r.int(8, this.W - 9), cy = r.int(8, this.H - 9);
      if (!free(cx, cy, 1, true)) continue;
      clear(cx, cy, 1);
      set(cx, cy, O.HOCHSITZ, 'jagd');
      this.pois.push({ x: cx + 0.5, y: cy + 0.5, kind: 'jagd', name: 'Hochsitz' });
      stands++;
    }
    const ps = this.pois;
    this.zombieSpawns = this.zombieSpawns.filter((z) => !ps.some((p) => Math.hypot(z.x - p.x, z.y - p.y) < 4));
  }

  /** a crashed sleigh full of presents, somewhere out on a meadow */
  private placeSleigh() {
    const r = new Rng(this.seed + 2412);
    const ok = (x: number, y: number) => {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          if (!this.inside(x + dx, y + dy)) return false;
          const i = this.idx(x + dx, y + dy);
          if (this.obj[i] !== O.NONE || this.bid[i] >= 0 || this.terrain[i] !== T.GRASS) return false;
        }
      const d = Math.hypot(x - this.start.x, y - this.start.y);
      return d > 28 && d < 95;
    };
    for (let k = 0; k < 20000; k++) {
      const x = r.int(8, this.W - 9), y = r.int(8, this.H - 9);
      if (!ok(x, y)) continue;
      const i = this.idx(x, y);
      this.obj[i] = O.SLEIGH;
      this.containers.set(i, { type: 'schlitten', items: null });
      this.sleigh = { x: x + 0.5, y: y + 0.5 };
      this.zombieSpawns = this.zombieSpawns.filter((z) => Math.hypot(z.x - x, z.y - y) > 2);
      return;
    }
  }

  private genTerrain() {
    const { W, H, seed } = this;
    const cx = W / 2, cy = H / 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = (x - cx) / (W * 0.46), dy = (y - cy) / (H * 0.42);
        const d = Math.sqrt(dx * dx + dy * dy);
        const e = 1 - d * 1.05 + (fbm(x / 30, y / 30, seed) - 0.5) * 0.9;
        const i = this.idx(x, y);
        // cold north, warm south; moisture from its own noise
        const temp = y / H + (fbm(x / 45, y / 45, seed + 200) - 0.5) * 0.5;
        const wet = fbm(x / 38, y / 38, seed + 300);
        const rocky = fbm(x / 20, y / 20, seed + 400);
        const lake = fbm(x / 18, y / 18, seed + 500);
        let biome: number;
        if (e < 0.18) biome = B.STRAND;
        else if (e > 0.62 && rocky > 0.6) biome = B.FELSEN;
        else if (temp < 0.34) biome = wet > 0.56 ? B.MOOR : B.TAIGA;
        else if (temp > 0.7) biome = wet < 0.52 ? B.STEPPE : B.MISCHWALD;
        else if (wet > 0.6) biome = B.BIRKENWALD;
        else if (wet > 0.5) biome = B.MISCHWALD;
        else if (wet < 0.36) biome = B.HEIDE;
        else biome = B.WIESE;
        this.biome[i] = biome;
        let t: number;
        if (e < 0.06) t = T.DEEP;
        else if (e < 0.13) t = T.SHALLOW;
        else if (e < 0.18) t = T.SAND;
        else if (e > 0.3 && lake > 0.74) t = lake > 0.79 ? T.DEEP : T.SHALLOW; // inland lakes
        else {
          const woods = fbm(x / 16 + 50, y / 16, seed + 7);
          switch (biome) {
            case B.TAIGA: t = woods > 0.4 ? T.FOREST : T.GRASS; break;
            case B.MISCHWALD: t = woods > 0.45 ? T.FOREST : T.GRASS; break;
            case B.BIRKENWALD: t = woods > 0.47 ? T.FOREST : T.GRASS; break;
            case B.MOOR: t = woods > 0.62 ? T.SHALLOW : woods > 0.42 ? T.SWAMP : T.GRASS; break;
            case B.FELSEN: t = rocky > 0.66 ? T.ROCK : T.GRASS; break;
            case B.STEPPE: t = woods > 0.7 ? T.FOREST : T.GRASS; break;
            case B.HEIDE: t = woods > 0.66 ? T.FOREST : T.GRASS; break;
            default: t = woods > 0.58 ? T.FOREST : T.GRASS;
          }
        }
        this.terrain[i] = t;
      }
    }
  }

  /** inland score: share of land tiles in a square */
  private landShare(cx: number, cy: number, r: number) {
    let land = 0, n = 0;
    for (let y = cy - r; y <= cy + r; y += 2)
      for (let x = cx - r; x <= cx + r; x += 2) {
        n++;
        if (this.isLand(x, y) && this.t(x, y) !== T.SAND) land++;
      }
    return land / n;
  }

  private placeSettlements() {
    const r = this.rng;
    const want: ('stadt' | 'dorf')[] = ['stadt', 'stadt', 'dorf', 'dorf', 'dorf', 'dorf', 'dorf'];
    const villageNames = r.shuffle([...VILLAGE_NAMES]);
    let ti = 0, vi = 0;
    for (const kind of want) {
      const rad = kind === 'stadt' ? 31 : 15;
      let best: { x: number; y: number; s: number } | null = null;
      for (let tries = 0; tries < 400; tries++) {
        const x = r.int(rad + 4, this.W - rad - 5);
        const y = r.int(rad + 4, this.H - rad - 5);
        let ok = true;
        for (const s of this.settlements) {
          const need = (s.kind === 'stadt' ? 31 : 15) + rad + 8;
          if (Math.hypot(s.x - x, s.y - y) < need) { ok = false; break; }
        }
        if (!ok) continue;
        const share = this.landShare(x, y, rad);
        if (share > 0.97) { best = { x, y, s: share }; break; }
        if (!best || share > best.s) best = { x, y, s: share };
      }
      if (!best || best.s < 0.8) continue;
      const name = kind === 'stadt' ? TOWN_NAMES[ti++] : villageNames[vi++];
      this.settlements.push({ name, kind, x: best.x, y: best.y });
      // clear the forest, make sure it is land
      for (let y = best.y - rad; y <= best.y + rad; y++)
        for (let x = best.x - rad; x <= best.x + rad; x++) {
          if (!this.inside(x, y)) continue;
          const i = this.idx(x, y);
          const t = this.terrain[i];
          if (t === T.FOREST || t === T.SAND || t === T.SHALLOW || t === T.DEEP || t === T.SWAMP || t === T.ROCK) this.terrain[i] = T.GRASS;
        }
    }
  }

  private genRoads() {
    const s = this.settlements;
    if (s.length < 2) return;
    // minimum spanning tree (Prim) + one extra link for a loop
    const inTree = [0];
    const edges: [number, number][] = [];
    while (inTree.length < s.length) {
      let best: [number, number] | null = null, bd = Infinity;
      for (const a of inTree)
        for (let b = 0; b < s.length; b++) {
          if (inTree.includes(b)) continue;
          const d = Math.hypot(s[a].x - s[b].x, s[a].y - s[b].y);
          if (d < bd) { bd = d; best = [a, b]; }
        }
      edges.push(best!);
      inTree.push(best![1]);
    }
    const towns = s.map((v, i) => (v.kind === 'stadt' ? i : -1)).filter((i) => i >= 0);
    if (towns.length === 2 && !edges.some((e) => towns.includes(e[0]) && towns.includes(e[1])))
      edges.push([towns[0], towns[1]]);
    for (const [a, b] of edges) {
      const paved = s[a].kind === 'stadt' && s[b].kind === 'stadt';
      const path = this.findPath(s[a].x, s[a].y, s[b].x, s[b].y);
      if (path) this.paintRoad(path, paved ? T.ROAD : T.DIRT);
    }
  }

  private findPath(sx: number, sy: number, tx: number, ty: number): number[] | null {
    const { W, H } = this;
    const N = W * H;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap: [number, number][] = [];
    const push = (f: number, i: number) => {
      heap.push([f, i]);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = c * 2 + 1, r = l + 1;
          let m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]];
          c = m;
        }
      }
      return top;
    };
    const s = this.idx(sx, sy), t = this.idx(tx, ty);
    g[s] = 0;
    push(0, s);
    while (heap.length) {
      const [, i] = pop();
      if (i === t) break;
      if (closed[i]) continue;
      closed[i] = 1;
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
        const ni = this.idx(nx, ny);
        const tt = this.terrain[ni];
        let cost = 1;
        if (tt === T.DEEP) cost = 60;
        else if (tt === T.SHALLOW) cost = 25;
        else if (tt === T.FOREST) cost = 2.2;
        else if (tt === T.SWAMP) cost = 3;
        else if (tt === T.ROCK) cost = 1.8;
        else if (tt === T.SAND) cost = 1.6;
        else if (tt === T.ROAD || tt === T.DIRT) cost = 0.5;
        const ng = g[i] + cost;
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = i;
          push(ng + Math.abs(nx - tx) + Math.abs(ny - ty), ni);
        }
      }
    }
    if (came[t] < 0) return null;
    const path: number[] = [];
    for (let c = t; c !== -1; c = came[c]) path.push(c);
    return path.reverse();
  }

  private paintRoad(path: number[], type: number) {
    for (const i of path) {
      const x = i % this.W, y = (i / this.W) | 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        if (!this.inside(x + dx, y + dy)) continue;
        const j = this.idx(x + dx, y + dy);
        const cur = this.terrain[j];
        if (cur === T.ROAD || cur === T.COBBLE) continue;
        // a bridge over water
        this.terrain[j] = type;
      }
    }
  }

  private fillTerrain(x0: number, y0: number, w: number, h: number, t: number, overRoad = true) {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        if (!this.inside(x, y)) continue;
        const i = this.idx(x, y);
        if (!overRoad && (this.terrain[i] === T.ROAD || this.terrain[i] === T.DIRT || this.terrain[i] === T.COBBLE)) continue;
        if (this.bid[i] >= 0) continue;
        this.terrain[i] = t;
        if (this.obj[i] === O.TREE || this.obj[i] === O.BUSH) this.obj[i] = O.NONE;
      }
  }

  private buildTown(s: Settlement) {
    const r = this.rng;
    // 4x4 blocks of 11x11 between 2-wide streets
    const lines = [-26, -13, 0, 13, 26];
    const xs = lines.map((o) => s.x + o), ys = lines.map((o) => s.y + o);
    const ext0 = -29, ext1 = 30;
    for (const lx of xs) this.fillTerrain(lx, s.y + ext0, 2, ext1 - ext0, T.ROAD);
    for (const ly of ys) this.fillTerrain(s.x + ext0, ly, ext1 - ext0, 2, T.ROAD);
    const all: BuildingKind[] = ['apotheke', 'polizei', 'werkstatt', 'kirche', 'gasthaus', 'werkstatt'];
    const specials: BuildingKind[] = ['laden', 'laden', ...r.shuffle(all).slice(0, 4)];
    const blocks: [number, number][] = [];
    for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) blocks.push([bx, by]);
    r.shuffle(blocks);
    const market = [r.int(1, 2), r.int(1, 2)];
    const style = (): Style => r.pick(['fachwerk', 'fachwerk', 'putz', 'ziegel', 'ziegel', 'holz'] as Style[]);
    const size = 11;
    for (const [bx, by] of blocks) {
      const x0 = xs[bx] + 2, y0 = ys[by] + 2;
      if (bx === market[0] && by === market[1]) {
        // Marktplatz with a well and four lime trees
        this.fillTerrain(x0, y0, size, size, T.COBBLE);
        this.obj[this.idx(x0 + 5, y0 + 5)] = O.WELL;
        for (const [dx, dy] of [[1, 1], [9, 1], [1, 9], [9, 9]]) this.obj[this.idx(x0 + dx, y0 + dy)] = O.TREE;
        continue;
      }
      const kind = specials.pop();
      if (kind) {
        const w = kind === 'kirche' ? 9 : r.int(9, 11), h = kind === 'kirche' ? 11 : r.int(8, 11);
        const st: Style = kind === 'kirche' || kind === 'polizei' ? 'putz' : style();
        this.placeBuilding(x0 + r.int(0, size - w), y0 + r.int(0, size - h), w, h, kind, st, r.pick(['n', 's', 'e', 'w']));
      } else if (r.chance(0.55)) {
        // four small houses, doors to the outside streets
        this.placeBuilding(x0, y0, 5, 5, 'haus', style(), r.pick(['n', 'w']));
        this.placeBuilding(x0 + 6, y0, 5, 5, 'haus', style(), r.pick(['n', 'e']));
        this.placeBuilding(x0, y0 + 6, 5, 5, 'haus', style(), r.pick(['s', 'w']));
        this.placeBuilding(x0 + 6, y0 + 6, 5, 5, 'haus', style(), r.pick(['s', 'e']));
      } else if (r.chance(0.5)) {
        // two long houses
        this.placeBuilding(x0, y0, 11, 5, 'haus', style(), 'n');
        this.placeBuilding(x0, y0 + 6, 11, 5, 'haus', style(), 's');
      } else {
        // a big house with a garden
        const w = r.int(8, 10), h = r.int(7, 8);
        this.placeBuilding(x0, y0, w, h, 'haus', style(), r.pick(['n', 'w']));
      }
      this.decorateYard(x0, y0, size, size);
    }
  }

  private buildVillage(s: Settlement) {
    const r = this.rng;
    const horizontal = r.chance(0.5);
    const len = 15;
    // main street (dirt)
    if (horizontal) this.fillTerrain(s.x - len, s.y, len * 2, 2, T.DIRT);
    else this.fillTerrain(s.x, s.y - len, 2, len * 2, T.DIRT);
    const kinds: BuildingKind[] = r.shuffle(['kirche', 'laden', 'scheune', 'haus', 'haus', 'haus', 'haus', 'haus', 'haus', 'haus']);
    if (r.chance(0.4)) kinds.push('gasthaus');
    let k = 0;
    for (let off = -len + 1; off < len - 4; off += 8) {
      for (const side of [-1, 1]) {
        const kind = kinds[k++ % kinds.length];
        const w = kind === 'kirche' ? 7 : kind === 'scheune' ? 8 : r.int(5, 7);
        const h = kind === 'kirche' ? 9 : kind === 'scheune' ? 6 : r.int(5, 6);
        const style: Style = kind === 'kirche' ? 'holz' : r.pick(['holz', 'holz', 'fachwerk', 'putz'] as Style[]);
        let bx: number, by: number, door: 'n' | 's' | 'e' | 'w';
        if (horizontal) {
          bx = s.x + off + r.int(0, 1);
          by = side < 0 ? s.y - 2 - h : s.y + 4;
          door = side < 0 ? 's' : 'n';
        } else {
          by = s.y + off + r.int(0, 1);
          bx = side < 0 ? s.x - 2 - w : s.x + 4;
          door = side < 0 ? 'e' : 'w';
        }
        const ok = this.placeBuilding(bx, by, w, h, kind, style, door);
        // a field or garden behind the house
        if (ok && (kind === 'haus' || kind === 'scheune') && r.chance(0.6)) {
          const fw = w, fh = r.int(3, 5);
          if (horizontal) this.makeField(bx, side < 0 ? by - fh - 1 : by + h + 1, fw, fh);
          else this.makeField(side < 0 ? bx - fh - 1 : bx + w + 1, by, fh, h);
        }
      }
    }
    this.placeWell(s.x, s.y);
  }

  /** a village well near the centre, on free grass next to the street */
  private placeWell(cx: number, cy: number) {
    for (let rad = 2; rad < 12; rad++)
      for (let dy = -rad; dy <= rad; dy++)
        for (let dx = -rad; dx <= rad; dx++) {
          const x = cx + dx, y = cy + dy;
          const i = this.idx(x, y);
          if (this.terrain[i] !== T.GRASS || this.obj[i] !== O.NONE || this.bid[i] >= 0) continue;
          if (this.nearDoor(x, y, 2)) continue;
          let clear = true;
          for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.bid[this.idx(x + ax, y + ay)] >= 0 || this.o(x + ax, y + ay) !== O.NONE) clear = false;
          if (!clear) continue;
          this.obj[i] = O.WELL;
          return;
        }
  }

  private makeField(x0: number, y0: number, w: number, h: number) {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        if (!this.inside(x, y)) continue;
        const i = this.idx(x, y);
        if (this.bid[i] >= 0 || this.obj[i] !== O.NONE || !this.isLand(x, y)) continue;
        if (this.terrain[i] === T.DIRT || this.terrain[i] === T.ROAD) continue;
        this.terrain[i] = T.FIELD;
      }
    // fence around
    for (let x = x0 - 1; x <= x0 + w; x++)
      for (const y of [y0 - 1, y0 + h]) this.tryFence(x, y);
    for (let y = y0; y < y0 + h; y++)
      for (const x of [x0 - 1, x0 + w]) if (y !== y0 + (h >> 1)) this.tryFence(x, y);
  }

  private tryFence(x: number, y: number) {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    const t = this.terrain[i];
    if (this.bid[i] >= 0 || this.obj[i] !== O.NONE) return;
    if (t !== T.GRASS && t !== T.FOREST) return;
    // never block a door
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = this.o(x + dx, y + dy);
      if (o === O.DOOR || o === O.DOOR_OPEN || o === O.WELL) return;
    }
    if (this.rng.chance(0.85)) this.obj[i] = O.FENCE;
  }

  private decorateYard(x0: number, y0: number, w: number, h: number) {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const i = this.idx(x, y);
        if (this.bid[i] >= 0 || this.obj[i] !== O.NONE) continue;
        if (this.terrain[i] !== T.GRASS) continue;
        if (this.nearDoor(x, y, 2)) continue;
        const rr = this.rng.next();
        if (rr < 0.04) this.obj[i] = O.TREE;
        else if (rr < 0.1) this.obj[i] = O.BUSH;
      }
  }

  private nearDoor(x: number, y: number, r: number) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const o = this.o(x + dx, y + dy);
        if (o === O.DOOR || o === O.DOOR_OPEN) return true;
      }
    return false;
  }

  placeBuilding(x: number, y: number, w: number, h: number, kind: BuildingKind, style: Style, door: 'n' | 's' | 'e' | 'w'): boolean {
    const r = this.rng;
    // footprint check (+1 margin must not be another building)
    for (let yy = y - 1; yy <= y + h; yy++)
      for (let xx = x - 1; xx <= x + w; xx++) {
        if (!this.inside(xx, yy)) return false;
        const i = this.idx(xx, yy);
        if (this.bid[i] >= 0) return false;
        const inFoot = xx >= x && yy >= y && xx < x + w && yy < y + h;
        if (inFoot) {
          const t = this.terrain[i];
          if (t === T.DEEP || t === T.SHALLOW || t === T.ROAD || t === T.DIRT || t === T.COBBLE) return false;
          if (this.obj[i] === O.WELL) return false;
        }
      }
    const id = this.buildings.length;
    const b: Building = { id, x, y, w, h, kind, style, roof: r.pick(ROOFS[style]) };
    if (kind === 'haus' && r.chance(0.14)) b.ruined = true;
    if (r.chance(0.3)) b.graffiti = r.pick(GRAFFITI);
    if (kind === 'kirche') {
      b.dome = style === 'holz' || r.chance(0.5) ? 'zwiebel' : 'spitz';
      b.roof = b.dome === 'zwiebel' ? r.pick(['#3f6b55', '#4c5d6e']) : '#7d2f24';
    }
    const labels = LABELS[kind];
    if (labels) b.label = r.pick(labels);
    this.buildings.push(b);
    const floor = kind === 'laden' || kind === 'apotheke' || kind === 'polizei' ? T.TILE : T.WOOD;
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        const i = this.idx(xx, yy);
        this.bid[i] = id;
        this.terrain[i] = floor;
        const edge = xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1;
        this.obj[i] = edge ? O.WALL : O.NONE;
      }
    // door
    const doorPos = (side: 'n' | 's' | 'e' | 'w') => {
      if (side === 'n' || side === 's') {
        const dx = x + Math.max(1, Math.min(w - 2, Math.floor(w / 2) + r.int(-1, 1)));
        return [dx, side === 'n' ? y : y + h - 1];
      }
      const dy = y + Math.max(1, Math.min(h - 2, Math.floor(h / 2) + r.int(-1, 1)));
      return [side === 'w' ? x : x + w - 1, dy];
    };
    const reserved = new Set<number>();
    const reserveAround = (cx: number, cy: number) => {
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) reserved.add(this.idx(cx + dx, cy + dy));
    };
    const [ddx, ddy] = doorPos(door);
    this.obj[this.idx(ddx, ddy)] = O.DOOR;
    reserveAround(ddx, ddy);
    if (w * h >= 70 || kind === 'scheune') {
      const opposite = { n: 's', s: 'n', e: 'w', w: 'e' } as const;
      const [bx2, by2] = doorPos(opposite[door]);
      this.obj[this.idx(bx2, by2)] = O.DOOR;
      reserveAround(bx2, by2);
    }
    // windows
    if (kind !== 'scheune') {
      for (let xx = x + 1; xx < x + w - 1; xx++)
        for (const yy of [y, y + h - 1]) this.maybeWindow(xx, yy);
      for (let yy = y + 1; yy < y + h - 1; yy++)
        for (const xx of [x, x + w - 1]) this.maybeWindow(xx, yy);
    }
    // inner wall for bigger houses
    if ((kind === 'haus' || kind === 'gasthaus') && w >= 8 && h >= 5) {
      const wx = x + Math.floor(w / 2);
      const gap = y + r.int(1, h - 2);
      for (let yy = y + 1; yy < y + h - 1; yy++) {
        const i = this.idx(wx, yy);
        if (yy === gap) { this.obj[i] = O.DOOR_OPEN; reserveAround(wx, yy); }
        else this.obj[i] = O.WALL;
      }
      // never put the inner wall in front of a door
      for (const yy of [y, y + h - 1]) {
        const o = this.obj[this.idx(wx, yy)];
        if (o === O.DOOR || o === O.WINDOW) {
          this.obj[this.idx(wx, yy)] = O.WALL;
          if (o === O.DOOR) this.obj[this.idx(wx - 1, yy)] = O.DOOR;
        }
      }
    } else if (kind === 'haus' && h >= 8 && w >= 5) {
      const wy = y + Math.floor(h / 2);
      const gap = x + r.int(1, w - 2);
      for (let xx = x + 1; xx < x + w - 1; xx++) {
        const i = this.idx(xx, wy);
        if (xx === gap) { this.obj[i] = O.DOOR_OPEN; reserveAround(xx, wy); }
        else this.obj[i] = O.WALL;
      }
      for (const xx of [x, x + w - 1]) {
        const o = this.obj[this.idx(xx, wy)];
        if (o === O.DOOR || o === O.WINDOW) {
          this.obj[this.idx(xx, wy)] = O.WALL;
          if (o === O.DOOR) this.obj[this.idx(xx, wy - 1)] = O.DOOR;
        }
      }
    }
    // keep the tile in front of every door free inside and outside
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        const o = this.obj[this.idx(xx, yy)];
        if (o === O.DOOR || o === O.DOOR_OPEN) reserveAround(xx, yy);
      }
    this.furnish(b, reserved);
    return true;
  }

  private maybeWindow(x: number, y: number) {
    const i = this.idx(x, y);
    if (this.obj[i] !== O.WALL) return;
    // not next to a door
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.o(x + dx, y + dy) === O.DOOR) return;
    if ((x + y) % 3 === 0 && this.rng.chance(0.75)) this.obj[i] = O.WINDOW;
  }

  private furnish(b: Building, reserved: Set<number>) {
    const r = this.rng;
    const inner = (x: number, y: number) => x > b.x && y > b.y && x < b.x + b.w - 1 && y < b.y + b.h - 1;
    const wallNext = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const o = this.o(x + dx, y + dy);
      return o === O.WALL || o === O.WINDOW;
    });
    const windowNext = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.o(x + dx, y + dy) === O.WINDOW);
    const free: [number, number][] = [];
    for (let y = b.y + 1; y < b.y + b.h - 1; y++)
      for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
        const i = this.idx(x, y);
        if (this.obj[i] === O.NONE && !reserved.has(i)) free.push([x, y]);
      }
    // where you come in: free tiles inside, right next to an outer door
    const entrances: number[] = [];
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        if (inner(x, y) || this.o(x, y) !== O.DOOR) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inner(x + dx, y + dy)) entrances.push(this.idx(x + dx, y + dy));
      }
    const furniture: number[] = [];

    /** every free tile reachable from a door, every piece usable from a free tile */
    const allReachable = () => {
      const seen = new Set<number>();
      const q = entrances.filter((i) => !this.solid(i % this.W, Math.floor(i / this.W)));
      for (const i of q) seen.add(i);
      while (q.length) {
        const i = q.pop()!;
        const x = i % this.W, y = Math.floor(i / this.W);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!inner(nx, ny)) continue;
          const ni = this.idx(nx, ny);
          if (seen.has(ni) || this.solid(nx, ny)) continue;
          seen.add(ni);
          q.push(ni);
        }
      }
      for (let y = b.y + 1; y < b.y + b.h - 1; y++)
        for (let x = b.x + 1; x < b.x + b.w - 1; x++)
          if (!this.solid(x, y) && !seen.has(this.idx(x, y))) return false;
      for (const i of furniture) {
        const x = i % this.W, y = Math.floor(i / this.W);
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen.has(this.idx(x + dx, y + dy)))) return false;
      }
      return true;
    };

    /** place one piece on the best free spot that keeps the house walkable */
    const place = (o: number, ct: ContainerType | undefined, spots: [number, number][], score: (x: number, y: number) => number) => {
      const ranked = spots.map(([x, y]) => ({ x, y, s: score(x, y) + r.next() * 0.5 })).filter((c) => c.s < 1e5).sort((p, q) => p.s - q.s);
      for (const { x, y } of ranked) {
        const i = this.idx(x, y);
        if (this.obj[i] !== O.NONE || reserved.has(i)) continue;
        this.obj[i] = o;
        furniture.push(i);
        if (allReachable()) {
          if (ct) this.containers.set(i, { type: ct, items: null });
          return { x, y };
        }
        this.obj[i] = O.NONE;
        furniture.pop();
      }
      return null;
    };
    const dist = (x: number, y: number, p: { x: number; y: number } | null) => (p ? Math.abs(x - p.x) + Math.abs(y - p.y) : 0);
    const againstWall = (tall: boolean) => (x: number, y: number) => (wallNext(x, y) ? 0 : 1e6) + (tall && windowNext(x, y) ? 3 : 0);
    const C = O.CONTAINER;

    switch (b.kind) {
      case 'haus': {
        // kitchen corner: fridge, cupboards and a table close together
        const fridge = place(C, 'kuehlschrank', free, againstWall(true));
        const cup = place(C, 'schrank', free, (x, y) => againstWall(true)(x, y) + dist(x, y, fridge) * 2);
        if (r.chance(0.5)) place(C, 'schrank', free, (x, y) => againstWall(true)(x, y) + dist(x, y, cup ?? fridge) * 2);
        const kitchen = cup ?? fridge;
        // sleeping corner as far away as possible
        const bed = place(O.BED, undefined, free, (x, y) => againstWall(false)(x, y) - dist(x, y, kitchen) * 2);
        place(C, 'kommode', free, (x, y) => againstWall(true)(x, y) + dist(x, y, bed) * 2);
        if (b.w * b.h > 40) {
          place(O.BED, undefined, free, (x, y) => againstWall(false)(x, y) + dist(x, y, bed) * 1.5);
          place(C, 'kommode', free, (x, y) => againstWall(true)(x, y) - dist(x, y, bed));
          // table in the middle of the kitchen side
          place(O.TABLE, undefined, free, (x, y) => (wallNext(x, y) ? 4 : 0) + dist(x, y, kitchen) * 1.5);
        }
        break;
      }
      case 'laden': {
        const counter = place(C, 'theke', free, (x, y) => againstWall(false)(x, y) + Math.min(...entrances.map((e) => Math.abs(x - (e % this.W)) + Math.abs(y - Math.floor(e / this.W)))) * 2);
        // rows of shelves with aisles in between
        for (let y = b.y + 2; y < b.y + b.h - 2; y++)
          for (let x = b.x + 2; x < b.x + b.w - 2; x += 2) {
            if (y === b.y + Math.floor(b.h / 2)) continue;
            place(C, 'regal_essen', [[x, y]], () => 0);
          }
        place(C, 'kuehlschrank', free, (x, y) => againstWall(true)(x, y) - dist(x, y, counter));
        place(C, 'kuehlschrank', free, (x, y) => againstWall(true)(x, y) - dist(x, y, counter));
        break;
      }
      case 'apotheke': {
        const counter = place(C, 'theke', free, againstWall(false));
        for (let k = 0; k < 6; k++) place(C, 'regal_medizin', free, (x, y) => againstWall(true)(x, y) - dist(x, y, counter) * 0.5);
        place(C, 'regal_essen', free, againstWall(true));
        break;
      }
      case 'polizei': {
        const arms = place(C, 'waffenschrank', free, againstWall(true));
        place(C, 'waffenschrank', free, (x, y) => againstWall(true)(x, y) + dist(x, y, arms) * 2);
        const desk = place(O.TABLE, undefined, free, (x, y) => (wallNext(x, y) ? 3 : 0) - dist(x, y, arms));
        place(O.TABLE, undefined, free, (x, y) => (wallNext(x, y) ? 3 : 0) + dist(x, y, desk) * 2);
        place(C, 'kommode', free, (x, y) => againstWall(true)(x, y) + dist(x, y, desk));
        place(C, 'schrank', free, againstWall(true));
        place(O.BED, undefined, free, (x, y) => againstWall(false)(x, y) - dist(x, y, desk));
        break;
      }
      case 'werkstatt': {
        const bench = place(C, 'werkbank', free, againstWall(false));
        place(C, 'werkbank', free, (x, y) => againstWall(false)(x, y) + dist(x, y, bench));
        place(C, 'werkbank', free, (x, y) => againstWall(false)(x, y) + dist(x, y, bench));
        place(C, 'kiste', free, (x, y) => againstWall(false)(x, y) - dist(x, y, bench));
        place(C, 'kiste', free, (x, y) => againstWall(false)(x, y) - dist(x, y, bench));
        break;
      }
      case 'kirche': {
        const ax = b.x + Math.floor(b.w / 2);
        place(C, 'altar', [[ax, b.y + 1]], () => 0);
        // benches in rows, with an aisle down the middle
        for (let y = b.y + 3; y < b.y + b.h - 2; y += 2)
          for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
            if (x === ax) continue;
            place(O.TABLE, undefined, [[x, y]], () => 0);
          }
        break;
      }
      case 'gasthaus': {
        const bar = place(C, 'theke', free, againstWall(false));
        place(C, 'theke', free, (x, y) => againstWall(false)(x, y) + dist(x, y, bar));
        const fr = place(C, 'kuehlschrank', free, (x, y) => againstWall(true)(x, y) + dist(x, y, bar));
        place(C, 'schrank', free, (x, y) => againstWall(true)(x, y) + dist(x, y, fr));
        place(O.BED, undefined, free, (x, y) => againstWall(false)(x, y) - dist(x, y, bar) * 2);
        for (let k = 0; k < 4; k++) place(O.TABLE, undefined, free, (x, y) => (wallNext(x, y) ? 2 : 0) - dist(x, y, bar) * 0.3);
        break;
      }
      case 'scheune': {
        const crate = place(C, 'kiste', free, againstWall(false));
        place(C, 'kiste', free, (x, y) => againstWall(false)(x, y) + dist(x, y, crate));
        place(C, 'werkbank', free, (x, y) => againstWall(false)(x, y) - dist(x, y, crate));
        break;
      }
    }
  }

  private scatterNature() {
    const { W, H, seed } = this;
    const r = this.rng;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = this.idx(x, y);
        if (this.obj[i] !== O.NONE || this.bid[i] >= 0) continue;
        if (this.nearSettlement(x, y)) continue;
        const t = this.terrain[i];
        const bio = this.biome[i];
        const dense = fbm(x / 6, y / 6, seed + 33);
        const patch = fbm(x / 7, y / 7, seed + 44);
        if (t === T.FOREST) {
          const base = bio === B.TAIGA ? 0.35 : bio === B.BIRKENWALD ? 0.28 : 0.25;
          if (r.chance(base + dense * 0.35)) this.obj[i] = O.TREE;
          else if (r.chance(bio === B.TAIGA ? 0.03 : 0.08)) this.obj[i] = O.BUSH;
          else if (r.chance(0.02)) this.obj[i] = bio === B.TAIGA ? O.ROCK : O.LOG;
        } else if (t === T.SWAMP) {
          if (r.chance(0.05)) this.obj[i] = O.TREE; // dead trees
          else if (r.chance(0.22)) this.obj[i] = O.REEDS;
          else if (r.chance(0.02)) this.obj[i] = O.LOG;
        } else if (t === T.ROCK) {
          if (r.chance(0.14)) this.obj[i] = O.ROCK;
          else if (r.chance(0.03)) this.obj[i] = O.TREE;
        } else if (t === T.SHALLOW) {
          // reeds along lake and moor edges
          const shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.isLand(x + dx, y + dy));
          if (shore && bio !== B.STRAND && r.chance(0.3)) this.obj[i] = O.REEDS;
        } else if (t === T.GRASS) {
          switch (bio) {
            case B.STEPPE:
              if (patch > 0.6 && r.chance(0.55)) this.obj[i] = O.FLOWERS; // sunflower fields
              else if (r.chance(0.006)) this.obj[i] = O.TREE;
              else if (r.chance(0.015)) this.obj[i] = O.BUSH;
              break;
            case B.HEIDE:
              if (patch > 0.5 && r.chance(0.4)) this.obj[i] = O.FLOWERS; // heather
              else if (r.chance(0.015)) this.obj[i] = O.TREE;
              else if (r.chance(0.03)) this.obj[i] = O.BUSH;
              break;
            case B.FELSEN:
              if (r.chance(0.05)) this.obj[i] = O.ROCK;
              else if (r.chance(0.01)) this.obj[i] = O.TREE;
              break;
            case B.MOOR:
              if (r.chance(0.08)) this.obj[i] = O.REEDS;
              else if (r.chance(0.02)) this.obj[i] = O.TREE;
              break;
            case B.TAIGA:
              if (r.chance(0.04)) this.obj[i] = O.TREE;
              else if (r.chance(0.015)) this.obj[i] = O.ROCK;
              break;
            default:
              if (r.chance(0.025)) this.obj[i] = O.TREE;
              else if (r.chance(0.03)) this.obj[i] = O.BUSH;
              else if (patch > 0.68 && r.chance(0.25)) this.obj[i] = O.FLOWERS;
          }
        } else if (t === T.SAND && r.chance(0.006)) {
          this.obj[i] = O.LOG; // driftwood
        }
      }
    // trees must not sit on roads
    for (let i = 0; i < W * H; i++) {
      const t = this.terrain[i];
      if ((t === T.ROAD || t === T.DIRT) && this.obj[i] !== O.NONE && this.obj[i] !== O.CAR && this.bid[i] < 0 && this.obj[i] !== O.WELL && this.obj[i] !== O.FENCE) this.obj[i] = O.NONE;
    }
    // wayside crosses (a common sight on Slavic and German country roads)
    let crosses = 0;
    for (let k = 0; k < 2000 && crosses < 6; k++) {
      const x = r.int(2, W - 3), y = r.int(2, H - 3);
      const i = this.idx(x, y);
      if (this.terrain[i] !== T.GRASS || this.obj[i] !== O.NONE || this.nearSettlement(x, y)) continue;
      const road = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.t(x + dx, y + dy) === T.DIRT);
      if (road) { this.obj[i] = O.CROSS; crosses++; }
    }
  }

  private nearSettlement(x: number, y: number) {
    for (const s of this.settlements) {
      const rad = s.kind === 'stadt' ? 32 : 17;
      if (Math.abs(s.x - x) <= rad && Math.abs(s.y - y) <= rad) return true;
    }
    return false;
  }

  private scatterCars() {
    const r = this.rng;
    let n = 0;
    for (let k = 0; k < 9000 && n < 48; k++) {
      const x = r.int(2, this.W - 3), y = r.int(2, this.H - 3);
      const i = this.idx(x, y);
      const t = this.terrain[i];
      if ((t !== T.ROAD && t !== T.DIRT) || this.obj[i] !== O.NONE) continue;
      // keep at least one lane free
      const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
        const tt = this.t(x + dx, y + dy);
        return (tt === T.ROAD || tt === T.DIRT) && this.o(x + dx, y + dy) === O.NONE;
      }).length;
      if (neighbours < 3) continue;
      if (this.nearDoor(x, y, 2)) continue;
      this.obj[i] = O.CAR;
      this.containers.set(i, { type: 'auto', items: null });
      n++;
    }
  }

  /** the end of the world: trash, barrels, roadblocks, bodies and boarded windows */
  private scatterApocalypse() {
    const r = this.rng;
    const { W, H } = this;
    const free = (x: number, y: number) => this.inside(x, y) && this.obj[this.idx(x, y)] === O.NONE && this.bid[this.idx(x, y)] < 0 && this.isLand(x, y);
    const nextToDoor = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const o = this.o(x + dx, y + dy); return o === O.DOOR || o === O.DOOR_OPEN; });
    // trash on streets and around houses
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        if (!free(x, y) || nextToDoor(x, y)) continue;
        const t = this.terrain[this.idx(x, y)];
        const town = this.nearSettlement(x, y);
        const street = t === T.ROAD || t === T.COBBLE || t === T.DIRT;
        const p = town ? (street ? 0.07 : 0.025) : street ? 0.015 : 0;
        if (p && r.chance(p)) {
          // keep a lane free on narrow roads
          const blocked = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => this.solid(x + dx, y + dy)).length;
          if (blocked < 2) this.obj[this.idx(x, y)] = O.DEBRIS;
        }
      }
    // rusty barrels in town
    for (const s of this.settlements) {
      const rad = s.kind === 'stadt' ? 28 : 15;
      for (let k = 0, n = 0; k < 400 && n < (s.kind === 'stadt' ? 14 : 4); k++) {
        const x = s.x + r.int(-rad, rad), y = s.y + r.int(-rad, rad);
        if (!free(x, y) || nextToDoor(x, y)) continue;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => this.solid(x + dx, y + dy)).length) continue;
        this.obj[this.idx(x, y)] = O.BARREL; n++;
      }
      // roadblocks where the roads leave town (one lane stays open)
      if (s.kind === 'stadt') {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (let d = 26; d < 34; d++) {
            const x = s.x + dx * d, y = s.y + dy * d;
            const t = this.t(x, y);
            if ((t === T.ROAD || t === T.DIRT) && free(x, y)) {
              for (let side = -3; side <= 3; side++) {
                const bx = x + (dy ? side : 0), by = y + (dx ? side : 0);
                if (side === 0 || side === 1) continue; // the gap
                if (free(bx, by) && !nextToDoor(bx, by)) this.obj[this.idx(bx, by)] = O.BARRIER;
              }
              break;
            }
          }
        }
      }
    }
    // the dead who did not get up again: searchable bodies with blood around them
    for (let k = 0, n = 0; k < 5000 && n < 70; k++) {
      const x = r.int(2, W - 3), y = r.int(2, H - 3);
      if (!free(x, y) || nextToDoor(x, y)) continue;
      const town = this.nearSettlement(x, y);
      if (!town && r.chance(0.6)) continue;
      const i = this.idx(x, y);
      this.obj[i] = O.CORPSE;
      this.containers.set(i, { type: 'leiche', items: null });
      this.startBlood.push({ x: x + 0.5 + r.range(-0.3, 0.3), y: y + 0.5 + r.range(-0.3, 0.3), r: r.range(0.25, 0.45) });
      n++;
    }
    // some windows were boarded up by people who did not make it
    for (let i = 0; i < W * H; i++) {
      if (this.obj[i] === O.WINDOW && r.chance(0.18)) this.planks.set(i, r.int(1, 3));
      if (this.obj[i] === O.WINDOW && r.chance(0.08)) this.obj[i] = O.WINDOW_BROKEN;
    }
  }

  private placeZombies() {
    const r = this.rng;
    // start: inside a house in a village
    const villages = this.settlements.filter((s) => s.kind === 'dorf');
    const home = r.pick(villages.length ? villages : this.settlements);
    const houses = this.buildings.filter((b) => b.kind === 'haus' && Math.hypot(b.x - home.x, b.y - home.y) < 22);
    const hb = houses.length ? r.pick(houses) : this.buildings[0];
    if (hb) {
      outer: for (let y = hb.y + 1; y < hb.y + hb.h - 1; y++)
        for (let x = hb.x + 1; x < hb.x + hb.w - 1; x++)
          if (!this.solid(x, y)) { this.start = { x: x + 0.5, y: y + 0.5 }; break outer; }
    } else {
      this.start = { x: home.x + 0.5, y: home.y + 2.5 };
    }
    const add = (x: number, y: number) => {
      if (this.solid(x, y) || !this.isLand(x, y)) return false;
      if (Math.hypot(x - this.start.x, y - this.start.y) < 16) return false;
      this.zombieSpawns.push({ x: x + 0.5, y: y + 0.5 });
      return true;
    };
    for (const s of this.settlements) {
      const n = s.kind === 'stadt' ? 70 : home === s ? 8 : 14;
      const rad = s.kind === 'stadt' ? 30 : 15;
      let placed = 0;
      for (let k = 0; k < n * 20 && placed < n; k++)
        if (add(s.x + r.int(-rad, rad), s.y + r.int(-rad, rad))) placed++;
    }
    let placed = 0;
    for (let k = 0; k < 4000 && placed < 50; k++)
      if (add(r.int(2, this.W - 3), r.int(2, this.H - 3))) placed++;
  }
}
