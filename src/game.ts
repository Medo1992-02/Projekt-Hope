import { noteIndex } from './notes';
import { character, JOBS } from './character';
import { Trader } from './trader';
import { Survivors } from './survivors';
import { Story } from './story';
import { Recipe } from './crafting';
import { SkillId, SKILLS, Stats, EMPTY_STATS, levelOf, ACHIEVEMENTS, saveAchievement, SKILL_IDS } from './progress';
// Game state and rules: player, zombies, survival stats, combat, looting, saving.

import { World, O, T, MAX_PLANKS } from './world';
import { Item, ITEMS, makeItem, addItem, itemWeight, rollLoot, CONTAINER_NAMES, WearSlot } from './items';
import { Rng, hash2 } from './rng';
import type { Input } from './input';
import { GameOptions, DEFAULT_OPTIONS, DIFFICULTY, START_HOURS, settings } from './settings';
import { quality } from './quality';


export interface Zombie {
  x: number; y: number;
  hp: number; maxHp: number;
  angle: number;
  state: 'idle' | 'wander' | 'chase' | 'investigate';
  tx: number; ty: number;
  speed: number;
  atkCd: number;
  stagger: number;
  thinkT: number;
  lostT: number;
  look: number; // appearance seed
  dead: boolean;
  deadT: number;
  anim: number;
  hitT: number; // flashes after a hit
  lunge: number; // leans forward while biting
  headless: boolean;
  spurtT: number; // neck fountain after losing the head
  bleed: boolean; // leaves a blood trail
  dripT: number;
  fallDir: number; // which way the body falls
  hits?: number; // how often it was hit (shows as wounds)
  down?: number; // lying on the floor (fell in with a door), seconds left
  eat?: boolean; // kneeling over your body
  burn?: number; // on fire, seconds left
  burnT?: number;
  burnt?: boolean; // charred
  armOff?: boolean; // an arm hacked off
}

/** what sort of dead it is, fixed by its look so saves keep it */
export type DayEvent = 'normal' | 'keinehoffnung' | 'nebel' | 'hitze' | 'kaelte' | 'pluenderer' | 'glueck';
/** what each kind of day is called and what it does */
export const DAY_EVENTS: Record<Exclude<DayEvent, 'normal'>, { name: string; text: string }> = {
  keinehoffnung: { name: 'KEINE HOFFNUNG', text: 'Eine Horde zieht über die Insel. Die Toten sind heute schneller.' },
  nebel: { name: 'Nebeltag', text: 'Dichter Nebel den ganzen Tag. Du siehst sie erst spät – sie dich auch.' },
  hitze: { name: 'Hitzewelle', text: 'Brütende Hitze: Du bekommst viel schneller Durst.' },
  kaelte: { name: 'Kältewelle', text: 'Eisiger Wind und Schnee: Hunger und Müdigkeit steigen schneller.' },
  pluenderer: { name: 'Plünderer-Tag', text: 'Bewaffnete Banden sind unterwegs. Trau niemandem.' },
  glueck: { name: 'Glückstag', text: 'Heute findest du mehr in Schränken und Kisten.' },
};
export type ZombieKind = 'normal' | 'sprinter' | 'spucker' | 'aufgedunsen' | 'brennend' | 'feuerwehr' | 'sturm' | 'braut' | 'priester' | 'riese' | 'schreier' | 'duerr' | 'fett' | 'kriecher' | 'polizist' | 'arbeiter' | 'arzt' | 'soldat';
export function zombieKind(look: number): ZombieKind {
  const k = look % 100;
  if (k < 40) {
    // the plain dead come in many kinds
    const k2 = Math.floor(look / 100) % 100;
    if (k2 < 10) return 'sprinter';
    if (k2 < 18) return 'spucker';
    if (k2 < 24) return 'aufgedunsen';
    if (k2 < 29) return 'brennend';
    if (k2 < 33) return 'feuerwehr';
    if (k2 < 38) return 'sturm';
    if (k2 < 42) return 'braut';
    if (k2 < 46) return 'priester';
    return 'normal';
  }
  if (k < 42) return 'riese';
  if (k < 46) return 'schreier';
  if (k < 60) return 'duerr';
  if (k < 70) return 'fett';
  if (k < 77) return 'kriecher';
  if (k < 84) return 'polizist';
  if (k < 91) return 'arbeiter';
  if (k < 96) return 'arzt';
  return 'soldat';
}
/** what you are told the first time you meet a special kind */
const KIND_INTRO: Partial<Record<ZombieKind, string>> = {
  sprinter: 'Ein Sprinter! Der rennt – lauf nicht weg, kämpf.',
  spucker: 'Ein Spucker – er spuckt Säure aus der Ferne. Geh nah ran!',
  aufgedunsen: 'Ein Aufgedunsener … wenn der platzt, steh nicht daneben.',
  brennend: 'Ein brennender Zombie! Er setzt alles in Brand, was er berührt.',
  feuerwehr: 'Ein Feuerwehrmann – Feuer kann ihm nichts anhaben.',
  sturm: 'Sturmpolizei in Panzerung – Schläge prallen ab. Schieß!',
  braut: 'Eine Braut im blutigen Kleid …',
  priester: 'Ein Priester. Er hat bis zuletzt gebetet.',
  riese: 'Ein Riese! Sehr zäh – halte Abstand.',
};
const KIND_STATS: Record<ZombieKind, { hp: number; speed: number; dmg: number }> = {
  normal: { hp: 1, speed: 1, dmg: 1 },
  sprinter: { hp: 0.6, speed: 2.1, dmg: 0.9 }, spucker: { hp: 0.8, speed: 0.85, dmg: 0.8 }, aufgedunsen: { hp: 0.9, speed: 0.6, dmg: 1 },
  brennend: { hp: 0.8, speed: 1.15, dmg: 1.1 }, feuerwehr: { hp: 1.6, speed: 0.95, dmg: 1.1 }, sturm: { hp: 1.4, speed: 0.9, dmg: 1.2 },
  braut: { hp: 0.9, speed: 1.05, dmg: 1 }, priester: { hp: 1, speed: 0.95, dmg: 1 },
  riese: { hp: 4.5, speed: 0.75, dmg: 2.2 }, schreier: { hp: 0.6, speed: 1.15, dmg: 0.8 }, duerr: { hp: 0.7, speed: 1.35, dmg: 0.9 }, fett: { hp: 1.8, speed: 0.72, dmg: 1.35 },
  kriecher: { hp: 0.55, speed: 0.42, dmg: 0.8 }, polizist: { hp: 1.2, speed: 1, dmg: 1 }, arbeiter: { hp: 1.15, speed: 0.95, dmg: 1.1 },
  arzt: { hp: 0.9, speed: 1.05, dmg: 1 }, soldat: { hp: 1.5, speed: 1.05, dmg: 1.2 },
};

/** how a weapon is used: a stab, a wide swing, an overhead blow or a punch */
export type SwingKind = 'stich' | 'schwung' | 'hieb' | 'faust';
export function swingKind(id: string | undefined): SwingKind {
  if (!id) return 'faust';
  if (id === 'messer' || id === 'speer') return 'stich';
  if (['axt', 'hammer', 'pfanne', 'schaufel'].includes(id)) return 'hieb';
  return 'schwung';
}
export type DeathKind = 'gefressen' | 'umgerissen' | 'zusammenbruch';
export interface Mods { god: boolean; ammo: boolean; needs: boolean; invisible: boolean; fast: boolean }

const FURNITURE: number[] = [O.CONTAINER, O.BED, O.TABLE];

/** a car you can drive */
export interface Vehicle { x: number; y: number; a: number; speed: number; fuel: number; hp: number; color: string }
export const CAR_COLORS = ['#8a2d24', '#3d5a80', '#c9c1a8', '#4a6b3a', '#6b6b6b', '#d1a13a'];

/** deer and hares in the woods and fields */
export interface Animal { kind: 'hirsch' | 'hase'; x: number; y: number; a: number; hp: number; flee: number; tx: number; ty: number; anim: number; dead: boolean; deadT: number; meat: number }

function packBits(a: Uint8Array) {
  const bytes = new Uint8Array(Math.ceil(a.length / 8));
  for (let i = 0; i < a.length; i++) if (a[i]) bytes[i >> 3] |= 1 << (i & 7);
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
}
function unpackBits(b64: string, out: Uint8Array) {
  try {
    const s = atob(b64);
    for (let i = 0; i < out.length; i++) out[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1;
  } catch { /* broken save: forget the map */ }
}

/** a stray dog that can become your friend */
export interface Dog { x: number; y: number; a: number; tame: boolean; hp: number; anim: number; atkCd: number; barkT: number; name: string; dead: boolean; hx: number; hy: number; moving: boolean }
const DOG_NAMES = ['Bello', 'Rex', 'Wolke', 'Mischa', 'Bruno', 'Laika', 'Fussel', 'Burek'];
const DOG_FOOD = ['fleisch', 'fleisch_roh', 'wurst', 'konserve'];

/** a flock of crows on the ground */
export interface Crows { x: number; y: number; up: number; birds: { ox: number; oy: number; ph: number }[] }

export type ParticleKind = 'blood' | 'gib' | 'head' | 'bone' | 'splinter' | 'glass' | 'dust' | 'smoke';
export interface Particle {
  x: number; y: number; z: number; // z in world pixels above the ground
  vx: number; vy: number; vz: number;
  life: number; max: number;
  kind: ParticleKind;
  size: number; color: string; rot: number; vr: number;
  look?: number;
}
/** body parts lying on the ground */
export interface Prop { x: number; y: number; kind: 'head' | 'gib' | 'bone'; rot: number; size: number; color: string; look: number }

export interface Player {
  x: number; y: number; angle: number;
  hp: number; hunger: number; thirst: number; fatigue: number;
  bleeding: boolean; infected: boolean; infectedAt: number;
  inv: Item[];
  weapon: Item | null;
  swingMax?: number;
  swingKind?: SwingKind;
  /** the bag worn on the back (one of the items in inv) */
  bag?: Item | null;
  /** clothes and armour you wear (all of them are also in inv) */
  worn?: Partial<Record<WearSlot, Item>>;
  atkCd: number; swing: number; muzzle: number;
  running: boolean;
  moving: boolean;
  kills: number;
  reloadT: number;
  hurtT: number;
  noiseT: number;
  anim: number;
  dripT?: number;
  /** where the body is hurt: 0 chest, 1 left arm, 2 right arm, 3 left leg, 4 right leg, 5 head */
  wounds?: { part: number; bandaged: boolean; bite: boolean }[];
  /** experience per skill */
  skills?: Partial<Record<SkillId, number>>;
}

export interface Target {
  i: number; x: number; y: number;
  kind: 'container' | 'door' | 'window' | 'well' | 'bed' | 'furniture' | 'tree' | 'vehicle' | 'animal' | 'dog' | 'crop' | 'trader' | 'pump' | 'boat' | 'survivor';
  label: string;
  barricade?: string; // label of the second action (barricade, break open, push)
  alt?: 'barricade' | 'force' | 'push' | 'drive' | 'close' | 'home' | 'crush';
}

export interface Busy {
  t: number; total: number; label: string; done: () => void;
}

export interface Decal { x: number; y: number; r: number; a: number; kind: 'blood' | 'shell' | 'drip' | 'pool' | 'scorch' | 'fuel' | 'acid'; seed: number }

export type Weather = 'klar' | 'wolkig' | 'regen' | 'nebel' | 'schnee';
export const WEATHER_ICON: Record<Weather, string> = { klar: 'sonne', wolkig: 'wolke', regen: 'regen', nebel: 'nebel', schnee: 'schnee' };

const fmt = (n: number) => n.toFixed(1).replace('.', ',');

export type MsgKind = 'info' | 'good' | 'bad' | 'warn';

const SAVE_KEY = 'projekt-hope-save-v1';

export function hasSave(): boolean {
  try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; }
}
export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ }
}

export class Game {
  world: World;
  player: Player;
  zombies: Zombie[] = [];
  time = 0; // game minutes since start
  decals: Decal[] = [];
  particles: Particle[] = [];
  props: Prop[] = [];
  /** blood on the screen after you get hit: positions 0..1 */
  screenBlood: { x: number; y: number; r: number; t: number; seed: number }[] = [];
  onDecal: (d: Decal) => void = () => {};
  piles = new Set<number>(); // tiles with items on the ground
  busy: Busy | null = null;
  /** climbing through a window */
  climb: { t: number; dur: number; x0: number; y0: number; x1: number; y1: number; broken: boolean } | null = null;
  /** doors that zombies knocked flat */
  fallenDoors: { x: number; y: number; a: number }[] = [];
  /** how far zombies have shoved a piece of furniture */
  private shove = new Map<number, number>();
  deathT = 0;
  deathKind: DeathKind = 'zusammenbruch';
  deathDir = 1;
  /** cheats from the hidden mod menu */
  mods: Mods = { god: false, ammo: false, needs: false, invisible: false, fast: false };
  stats: Stats = { ...EMPTY_STATS };
  /** how much snow is falling and lying, 0..1 */
  snow = 0;
  /** things in the air, fires on the ground, alarm clocks ringing */
  projectiles: { id: string; x: number; y: number; x0: number; y0: number; x1: number; y1: number; t: number; dur: number }[] = [];
  fires: { x: number; y: number; r: number; t: number; dur: number }[] = [];
  alarms: { x: number; y: number; t: number; dur: number; next: number }[] = [];
  fuses: { x: number; y: number; t: number }[] = [];
  /** acid spat by spitters */
  seenKinds = new Set<ZombieKind>();
  spits: { x: number; y: number; x0: number; y0: number; x1: number; y1: number; t: number; dur: number }[] = [];
  /** petrol poured on the ground, per tile */
  fuel = new Map<number, number>();
  /** pouring petrol as you walk */
  pouring: { left: number; t: number; last: number } | null = null;
  private fuelQueue: { i: number; t: number }[] = [];
  /** houses on fire: building id → how long it has burned */
  buildingFires = new Map<number, { t: number; dur: number; spawn: number }>();
  /** buildings that burned down (saved) */
  burned = new Set<number>();
  /** corpses that have stirred and will get up */
  rising: { i: number; t: number }[] = [];
  /** corpses whose heads you smashed */
  crushed = new Set<number>();
  private corpseT = 0;
  private bloodySteps = 0;
  vehicles: Vehicle[] = [];
  animals: Animal[] = [];
  dog: Dog | null = null;
  /** potatoes in the ground: when they went in, in game minutes */
  crops: { x: number; y: number; at: number }[] = [];
  campfires: { x: number; y: number; t: number; dur: number }[] = [];
  /** the parts of the island you have seen; newly seen tiles wait here for the map */
  explored: Uint8Array;
  newlyExplored: number[] = [];
  private exploreT = 0;
  driving: Vehicle | null = null;
  private engineT = 0;
  /** achievements earned in this run */
  achieved = new Set<string>();
  sleighFound = false;
  notesRead = new Set<number>();
  /** pumps already drained */
  pumpsUsed = new Set<number>();
  crows: Crows[] = [];
  /** Jurek's broken fishing boat on the beach, and whether you have seen it */
  boat = { x: 0, y: 0, seen: false };
  /** where you chose to live */
  home: { x: number; y: number } | null = null;
  /** lightning: brightness of the current flash, and when the next one comes */
  lightning = 0;
  private boltT = 30;
  private coughT = 20;
  rescued = false;
  onLevelUp: (id: SkillId, level: number) => void = () => {};
  onAchievement: (name: string) => void = () => {};
  onRadio: () => void = () => {};
  onBroadcast: () => void = () => {};
  onNote: (n: number) => void = () => {};
  onWin: () => void = () => {};
  won = false;
  winText = '';
  story!: Story;
  trader!: Trader;
  survivors!: Survivors;
  /** places on the map you found or were told about (index into world.pois) */
  knownPois = new Set<number>();
  /** what kind of day it is */
  dayEvent: DayEvent = 'normal';
  onTrade: () => void = () => {};
  onTalk: (id: number) => void = () => {};
  onNewDay: (day: number) => void = () => {};
  private lastDay = 0;
  private achT = 0;
  private sneakT = 0;
  over = false;
  onMsg: (text: string, kind: MsgKind) => void = () => {};
  onDeath: () => void = () => {};
  onInvChange: () => void = () => {};
  /** a sound at a place in the world */
  onSound: (name: string, x: number, y: number) => void = () => {};
  private screamAt = -999;
  private stepT = 0;
  shake = 0;
  /** weather: what it is now, and smooth amounts for drawing */
  weather: Weather = 'klar';
  weatherUntil = 180; // game minutes
  rain = 0;
  fog = 0;
  clouds = 0;

  rng: Rng;
  private flow: Int16Array;
  private flowR = 36;
  private flowOx = 0;
  private flowOy = 0;
  private flowT = 0;
  private saveT = 0;

  readonly opts: GameOptions;
  /** in-game minutes per real second */
  readonly minPerSec: number;
  readonly startHour: number;
  private diff: (typeof DIFFICULTY)[keyof typeof DIFFICULTY];

  constructor(seed: number, opts: GameOptions = DEFAULT_OPTIONS) {
    this.opts = { ...DEFAULT_OPTIONS, ...opts };
    this.minPerSec = 1440 / (this.opts.dayMinutes * 60);
    this.startHour = START_HOURS[this.opts.start];
    this.diff = DIFFICULTY[this.opts.difficulty];
    this.world = new World(seed);
    this.rng = new Rng(seed ^ 0x5bd1e995);
    const n = this.flowR * 2 + 1;
    this.flow = new Int16Array(n * n);
    const s = this.world.start;
    this.player = {
      x: s.x, y: s.y, angle: 0,
      hp: 100, hunger: 15, thirst: 15, fatigue: 10,
      bleeding: false, infected: false, infectedAt: 0,
      inv: [makeItem('brot'), makeItem('wasser'), makeItem('funkgeraet')],
      weapon: null,
      atkCd: 0, swing: 0, muzzle: 0, running: false, moving: false, kills: 0, reloadT: 0, hurtT: 0, noiseT: 0, anim: 0,
    };
    this.explored = new Uint8Array(this.world.W * this.world.H);
    this.spawnHorde();
    this.spawnOutpost();
    this.spawnPois();
    this.spawnAnimals();
    this.spawnCrows();
    this.spawnDog();
    this.applyJob();
    this.trader = new Trader(this);
    this.survivors = new Survivors(this);
    this.story = new Story(this);
    // the boat lies on the beach a little way from the rescue point
    {
      const r = this.story.rescue, w = this.world;
      let bd = Infinity;
      this.boat = { x: r.x, y: r.y, seen: false };
      for (let y = Math.floor(r.y) - 14; y <= r.y + 14; y++)
        for (let x = Math.floor(r.x) - 14; x <= r.x + 14; x++) {
          if (!w.inside(x, y) || w.solid(x, y) || !w.isLand(x, y) || w.bid[w.idx(x, y)] >= 0) continue;
          const nearSea = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !w.isLand(x + dx, y + dy));
          if (!nearSea) continue;
          const d = Math.abs(Math.hypot(x + 0.5 - r.x, y + 0.5 - r.y) - 7);
          if (d < bd) { bd = d; this.boat = { x: x + 0.5, y: y + 0.5, seen: false }; }
        }
    }
    for (const b of this.world.startBlood) this.decals.push({ x: b.x, y: b.y, r: b.r, a: b.x * 7, kind: 'blood', seed: (b.x * 1000 + b.y) | 0 });
  }

  /** place the island's zombies, more or fewer depending on the difficulty */
  private spawnHorde() {
    const want = this.diff.zombies;
    const w = this.world;
    for (const z of w.zombieSpawns) {
      if (want < 1 && this.rng.next() > want) continue;
      this.spawnZombie(z.x, z.y);
    }
    // extra zombies next to the planned ones
    let extra = Math.round(w.zombieSpawns.length * Math.max(0, want - 1));
    for (let k = 0; k < extra * 10 && extra > 0; k++) {
      const base = this.rng.pick(w.zombieSpawns);
      const x = Math.floor(base.x + this.rng.range(-3, 3)), y = Math.floor(base.y + this.rng.range(-3, 3));
      if (w.solid(x, y) || !w.isLand(x, y)) continue;
      if (Math.hypot(x - w.start.x, y - w.start.y) < 16) continue;
      this.spawnZombie(x + 0.5, y + 0.5);
      extra--;
    }
  }

  /** your job: starting skills and what you carry */
  private applyJob() {
    const job = JOBS[character.job] ?? JOBS.arbeitslos;
    const p = this.player;
    p.skills = { ...(job.skills as Partial<Record<SkillId, number>>) };
    for (const [id, n] of job.items) {
      const it = makeItem(id, n);
      if (ITEMS[id].kind === 'gun') it.loaded = ITEMS[id].magazine;
      addItem(p.inv, it);
    }
    const w = p.inv.find((i) => ITEMS[i.id].kind === 'melee' || ITEMS[i.id].kind === 'gun');
    if (w) p.weapon = w;
    if (character.job === 'arbeitslos') this.luck = 1;
  }
  /** extra loot rolls for the lucky */
  luck = 0;

  // ------------------------------------------------------------------ skills and progress

  /** a skill's level, 0..10 */
  skill(id: SkillId) {
    return levelOf(this.player.skills?.[id] ?? 0);
  }
  /** earn experience; a new level is announced */
  xp(id: SkillId, amount: number) {
    const p = this.player;
    const sk = (p.skills ??= {});
    const before = levelOf(sk[id] ?? 0);
    sk[id] = (sk[id] ?? 0) + amount;
    const after = levelOf(sk[id]!);
    if (after > before) {
      this.msg(`${SKILLS[id].name}: Stufe ${after}!`, 'good');
      this.onSound('levelup', p.x, p.y);
      this.onLevelUp(id, after);
    }
  }
  get daysSurvived() { return Math.floor(this.time / 60 / 24); }
  checkAchievements() {
    const maxSkill = Math.max(...SKILL_IDS.map((id) => this.skill(id)));
    const ctx = { s: this.stats, days: this.daysSurvived, maxSkill, rescued: this.rescued, sleigh: this.sleighFound };
    for (const a of ACHIEVEMENTS) {
      if (this.achieved.has(a.id) || !a.test(ctx)) continue;
      this.achieved.add(a.id);
      saveAchievement(a.id);
      this.onSound('achieve', this.player.x, this.player.y);
      this.onAchievement(a.name);
    }
  }

  /** mark what you can see around you */
  private explore() {
    const p = this.player, w = this.world;
    const r = Math.round(16 - this.darkness() * 6);
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= w.W || y >= w.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
        const i = y * w.W + x;
        if (this.explored[i]) continue;
        this.explored[i] = 1;
        this.newlyExplored.push(i);
      }
  }

  // ------------------------------------------------------------------ animals and fire

  private spawnAnimals() {
    const w = this.world, r = this.rng;
    let deer = 0, hares = 0;
    for (let k = 0; k < 30000 && (deer < 45 || hares < 60); k++) {
      const x = r.int(4, w.W - 5), y = r.int(4, w.H - 5);
      const t = w.t(x, y);
      if (w.solid(x, y) || w.bid[w.idx(x, y)] >= 0 || (t !== T.FOREST && t !== T.GRASS && t !== T.FIELD)) continue;
      if (Math.hypot(x - w.start.x, y - w.start.y) < 14) continue;
      if (w.settlements.some((s) => Math.hypot(s.x - x, s.y - y) < (s.kind === 'stadt' ? 30 : 16))) continue;
      const kind: Animal['kind'] = deer < 45 && (t === T.FOREST || r.chance(0.3)) ? 'hirsch' : 'hase';
      if (kind === 'hirsch') deer++; else if (hares < 60) hares++; else continue;
      this.animals.push({ kind, x: x + 0.5, y: y + 0.5, a: r.range(0, 6.28), hp: kind === 'hirsch' ? 60 : 12, flee: 0, tx: x + 0.5, ty: y + 0.5, anim: r.next() * 9, dead: false, deadT: 0, meat: kind === 'hirsch' ? 3 : 1 });
    }
  }

  private spawnCrows() {
    const w = this.world, r = this.rng;
    for (let k = 0; k < 4000 && this.crows.length < 26; k++) {
      const x = r.int(4, w.W - 5), y = r.int(4, w.H - 5);
      if (w.solid(x, y) || !w.isLand(x, y) || w.bid[w.idx(x, y)] >= 0) continue;
      if (Math.hypot(x - w.start.x, y - w.start.y) < 12) continue;
      const birds = Array.from({ length: r.int(4, 9) }, () => ({ ox: r.range(-1.2, 1.2), oy: r.range(-1.2, 1.2), ph: r.range(0, 6) }));
      this.crows.push({ x: x + 0.5, y: y + 0.5, up: 0, birds });
    }
  }

  private updateCrows(dt: number) {
    const p = this.player;
    for (const c of this.crows) {
      if (c.up > 0) {
        c.up += dt;
        if (c.up > 14) {
          // they settle somewhere else
          c.up = 0;
          const w = this.world;
          for (let k = 0; k < 8; k++) {
            const nx = c.x + this.rng.range(-25, 25), ny = c.y + this.rng.range(-25, 25);
            const tx = Math.floor(nx), ty = Math.floor(ny);
            if (!w.inside(tx, ty) || !w.isLand(tx, ty) || w.solid(tx, ty) || w.bid[w.idx(tx, ty)] >= 0) continue;
            c.x = nx; c.y = ny;
            break;
          }
        }
        continue;
      }
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      const scare = p.running || this.driving ? 7 : p.moving ? 4.5 : 2.5;
      if (d < scare || this.zombies.some((z) => !z.dead && z.state === 'chase' && Math.hypot(z.x - c.x, z.y - c.y) < 2)) {
        c.up = 0.01;
        this.onSound('crows', c.x, c.y);
        this.noise(c.x, c.y, 16);
        if (d < 10) this.msg('Krähen fliegen kreischend auf – das hört jeder Zombie in der Nähe!', 'warn');
      }
    }
  }

  private updateSky(dt: number) {
    const p = this.player;
    // thunderstorms when it rains hard
    if (this.rain > 0.7) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = this.rng.range(12, 35);
        this.lightning = 1;
        const delay = this.rng.range(300, 2500);
        setTimeout(() => this.onSound('thunder', p.x, p.y), delay);
      }
    }
    // a sick cough when the infection takes hold
    if (p.infected && (this.time - p.infectedAt) / 60 > 4) {
      this.coughT -= dt;
      if (this.coughT <= 0) { this.coughT = this.rng.range(15, 35); this.onSound('cough', p.x, p.y); this.noise(p.x, p.y, 6); }
    }
  }

  private updateAnimals(dt: number) {
    const p = this.player;
    for (const an of this.animals) {
      if (an.dead) { an.deadT += dt; continue; }
      const d = Math.hypot(an.x - p.x, an.y - p.y);
      if (d > 45) continue;
      // they bolt from you and from the dead
      const scare = (p.running || this.driving ? 9 : 6) + (an.kind === 'hirsch' ? 2 : 0);
      let fx = 0, fy = 0;
      if (d < scare && !(p.moving === false && d > 3.5 && !p.running && this.skill('schleichen') >= 3)) { fx += (an.x - p.x) / d; fy += (an.y - p.y) / d; }
      for (const z of this.zombies) {
        if (z.dead) continue;
        const zd = Math.hypot(an.x - z.x, an.y - z.y);
        if (zd < 4 && zd > 0.01) { fx += (an.x - z.x) / zd; fy += (an.y - z.y) / zd; }
      }
      if (fx || fy) { an.flee = 3; an.a = Math.atan2(fy, fx); }
      let speed = 0;
      if (an.flee > 0) { an.flee -= dt; speed = an.kind === 'hirsch' ? 6.2 : 6.8; }
      else {
        if (Math.hypot(an.tx - an.x, an.ty - an.y) < 0.3 || Math.random() < dt * 0.05) {
          an.tx = an.x + this.rng.range(-4, 4); an.ty = an.y + this.rng.range(-4, 4);
        }
        if (Math.random() < 0.6) { an.a = Math.atan2(an.ty - an.y, an.tx - an.x); speed = 0.7; }
      }
      if (speed) {
        const ox = an.x, oy = an.y;
        const nx = an.x + Math.cos(an.a) * speed * dt, ny = an.y + Math.sin(an.a) * speed * dt;
        if (!this.collides(nx, ny, 0.25) && this.world.isLand(Math.floor(nx), Math.floor(ny))) { an.x = nx; an.y = ny; }
        else { an.a += Math.PI * (0.5 + Math.random()); an.tx = an.x; an.ty = an.y; }
        an.anim += Math.hypot(an.x - ox, an.y - oy) * 3;
      }
    }
    for (let k = this.campfires.length - 1; k >= 0; k--) {
      const c = this.campfires[k];
      c.t += dt;
      if (c.t > c.dur) { this.campfires.splice(k, 1); this.msg('Das Lagerfeuer ist ausgegangen.', 'info'); }
    }
  }

  private spawnDog() {
    const w = this.world, r = this.rng;
    for (let k = 0; k < 4000; k++) {
      const a = r.range(0, Math.PI * 2), d = r.range(18, 40);
      const x = Math.floor(w.start.x + Math.cos(a) * d), y = Math.floor(w.start.y + Math.sin(a) * d);
      if (!w.inside(x, y) || w.solid(x, y) || w.bid[w.idx(x, y)] >= 0 || !w.isLand(x, y)) continue;
      this.dog = { x: x + 0.5, y: y + 0.5, a: 0, tame: false, hp: 60, anim: 0, atkCd: 0, barkT: 0, name: r.pick(DOG_NAMES), dead: false, hx: x + 0.5, hy: y + 0.5, moving: false };
      return;
    }
  }

  private updateDog(dt: number) {
    const dg = this.dog, p = this.player;
    if (!dg || dg.dead) return;
    dg.atkCd -= dt; dg.barkT -= dt;
    dg.hp = Math.min(60, dg.hp + dt * 0.1);
    const d = Math.hypot(dg.x - p.x, dg.y - p.y);
    let tx = dg.x, ty = dg.y, speed = 0;
    if (!dg.tame) {
      // wary: keeps its distance unless you carry food
      const food = DOG_FOOD.some((id) => this.hasItem(id));
      if (d < 5 && !food) { const a = Math.atan2(dg.y - p.y, dg.x - p.x); tx = dg.x + Math.cos(a) * 3; ty = dg.y + Math.sin(a) * 3; speed = 3; }
      else if (Math.hypot(dg.hx - dg.x, dg.hy - dg.y) > 6) { tx = dg.hx; ty = dg.hy; speed = 1.5; }
      else if (Math.random() < dt * 0.3) { dg.a = this.rng.range(0, 6.28); }
      if (food && d < 8 && Math.random() < dt * 0.5) this.onSound('whine', dg.x, dg.y);
    } else {
      // the nearest dead thing close to you or the dog
      let foe: Zombie | null = null, fd = 5;
      for (const z of this.zombies) {
        if (z.dead) continue;
        const zd = Math.min(Math.hypot(z.x - dg.x, z.y - dg.y), Math.hypot(z.x - p.x, z.y - p.y) + 1);
        if (zd < fd) { fd = zd; foe = z; }
      }
      if (foe && !this.driving) {
        tx = foe.x; ty = foe.y; speed = 4.8;
        if (Math.hypot(foe.x - dg.x, foe.y - dg.y) < 0.85 && dg.atkCd <= 0) {
          dg.atkCd = 0.9;
          this.onSound('bark', dg.x, dg.y);
          this.hitZombie(foe, 16, 0.2, 'hund');
          foe.stagger = 0.6;
        }
        // the dead fight back
        if (Math.hypot(foe.x - dg.x, foe.y - dg.y) < 0.9 && Math.random() < dt * 0.6) {
          dg.hp -= 6;
          this.onSound('whine', dg.x, dg.y);
          if (dg.hp <= 0) { dg.dead = true; this.msg(`${dg.name} ist tot … er hat dich bis zuletzt beschützt.`, 'bad'); return; }
        }
      } else if (d > 2.5 && !(this.driving && d > 14)) { tx = p.x; ty = p.y; speed = d > 6 ? 5 : 3; }
      // a warning growl when the dead come close
      const near = this.zombies.some((z) => !z.dead && z.state !== 'chase' && Math.hypot(z.x - p.x, z.y - p.y) < 13);
      if (near && dg.barkT <= 0) { dg.barkT = 30; this.onSound('bark', dg.x, dg.y); this.msg(`${dg.name} knurrt – Zombies in der Nähe!`, 'warn'); }
    }
    dg.moving = false;
    if (speed) {
      const a = Math.atan2(ty - dg.y, tx - dg.x);
      const dd = Math.hypot(tx - dg.x, ty - dg.y);
      if (dd > 0.4) {
        dg.a = a;
        const ox = dg.x, oy = dg.y;
        this.move(dg, Math.cos(a) * Math.min(dd, speed * dt), Math.sin(a) * Math.min(dd, speed * dt), 0.25);
        dg.anim += Math.hypot(dg.x - ox, dg.y - oy) * 4;
        dg.moving = Math.hypot(dg.x - ox, dg.y - oy) > 0.001;
      }
    }
  }

  private feedDog() {
    const dg = this.dog!;
    const food = DOG_FOOD.map((id) => this.player.inv.find((i) => i.id === id)).find(Boolean);
    if (!food) { this.msg(`${dg.name} schnuppert an dir. Mit Fleisch oder Wurst könntest du ihn zähmen.`); return; }
    this.consumeOne(food);
    dg.hp = Math.min(60, dg.hp + 30);
    this.onSound('eat', dg.x, dg.y);
    if (!dg.tame) {
      dg.tame = true;
      this.stats.dog = 1;
      this.msg(`Der Hund frisst gierig … und wedelt mit dem Schwanz. Du nennst ihn ${dg.name}. Er folgt dir jetzt!`, 'good');
    } else this.msg(`${dg.name} frisst und leckt dir die Hand.`, 'good');
    this.onInvChange();
  }

  /** a hit on an animal; returns true if one was hit */
  private hitAnimal(x: number, y: number, a: number, reach: number, dmg: number, arc: number) {
    const p = this.player;
    for (const an of this.animals) {
      if (an.dead) continue;
      const d = Math.hypot(an.x - x, an.y - y);
      if (d > reach + 0.3) continue;
      let da = Math.atan2(an.y - y, an.x - x) - a;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > arc) continue;
      an.hp -= dmg;
      an.flee = 4; an.a = Math.atan2(an.y - p.y, an.x - p.x);
      this.bloodSpray(an.x, an.y, 12, an.a, 5, 0.8);
      if (an.hp <= 0) {
        an.dead = true; an.deadT = 0;
        this.stats.hunted = (this.stats.hunted ?? 0) + 1;
        this.onSound('thud', an.x, an.y);
        this.msg(`${an.kind === 'hirsch' ? 'Ein Hirsch' : 'Ein Hase'} – zerlege ihn mit einer Klinge.`, 'good');
      }
      return true;
    }
    return false;
  }

  nearAnimalBody(r = 1.4): Animal | null {
    const p = this.player;
    let best: Animal | null = null, bd = r;
    for (const an of this.animals) { if (!an.dead || an.meat <= 0) continue; const d = Math.hypot(an.x - p.x, an.y - p.y); if (d < bd) { bd = d; best = an; } }
    return best;
  }

  nearFire(r = 2.5) {
    const p = this.player;
    return this.campfires.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < r) || this.fires.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < r + f.r);
  }

  private butcher(an: Animal) {
    const blade = ['messer', 'machete', 'axt', 'speer'].find((id) => this.hasItem(id));
    if (!blade) { this.msg('Du brauchst eine Klinge: Messer, Machete oder Axt.', 'warn'); return; }
    this.busy = {
      t: 0, total: an.kind === 'hirsch' ? 4 : 2, label: 'Zerlege …',
      done: () => {
        if (an.meat <= 0) return;
        addItem(this.player.inv, makeItem('fleisch_roh', an.meat));
        this.msg(`${an.meat}× rohes Fleisch. Brate es an einem Feuer.`, 'good');
        an.meat = 0;
        this.xp('medizin', 3);
        this.onSound('gore', an.x, an.y);
        this.onInvChange();
      },
    };
    this.onSound('gore', an.x, an.y);
  }

  // ------------------------------------------------------------------ cars

  /** some cars still run: not burnt out, not on their roof, engine fine */
  carRuns(x: number, y: number) {
    const s = this.world.seed;
    return hash2(x, y, s + 99) >= 0.22 && hash2(x, y, s + 7) >= 0.22 && hash2(x, y, s + 61) < 0.55;
  }

  /** a parked car near you, to get into */
  nearVehicle(r = 1.6): Vehicle | null {
    const p = this.player;
    let best: Vehicle | null = null, bd = r;
    for (const v of this.vehicles) { const d = Math.hypot(v.x - p.x, v.y - p.y); if (d < bd) { bd = d; best = v; } }
    return best;
  }

  /** the first time you get into a car on the road it becomes a vehicle */
  private enterWreck(t: Target) {
    const w = this.world;
    const items = this.openContainer(t.i);
    for (const it of [...items]) this.dropAt(t.x, t.y, it);
    items.length = 0;
    w.containers.delete(t.i);
    w.set(t.i, O.NONE);
    const h = hash2(t.x, t.y, w.seed + 5);
    const along = w.t(t.x - 1, t.y) === w.t(t.x, t.y) && w.t(t.x + 1, t.y) === w.t(t.x, t.y);
    const v: Vehicle = { x: t.x + 0.5, y: t.y + 0.5, a: (along ? 0 : Math.PI / 2) + (h - 0.5) * 0.4, speed: 0, fuel: 0.15 + hash2(t.x, t.y, w.seed + 62) * 0.45, hp: 100, color: CAR_COLORS[Math.floor(h * CAR_COLORS.length)] };
    this.vehicles.push(v);
    this.enterVehicle(v);
  }

  enterVehicle(v: Vehicle) {
    this.driving = v;
    this.busy = null;
    this.player.x = v.x; this.player.y = v.y;
    this.onSound('door', v.x, v.y);
    this.msg(v.fuel > 0.01 ? `Eingestiegen. Benzin: ${Math.round(v.fuel * 100)} %` : 'Eingestiegen – aber der Tank ist leer. Du brauchst einen Benzinkanister.', v.fuel > 0.01 ? 'good' : 'warn');
  }

  exitVehicle() {
    const v = this.driving;
    if (!v) return;
    if (Math.abs(v.speed) > 2) { this.msg('Erst anhalten!', 'warn'); return; }
    // out on the driver's side, or anywhere free
    for (const side of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
      const x = v.x + Math.cos(v.a + side) * 1.1, y = v.y + Math.sin(v.a + side) * 1.1;
      if (this.collides(x, y, 0.3, true)) continue;
      this.player.x = x; this.player.y = y;
      v.speed = 0;
      this.driving = null;
      this.onSound('door', v.x, v.y);
      return;
    }
    this.msg('Hier kannst du nicht aussteigen.', 'warn');
  }

  private carHits(x: number, y: number) {
    const w = this.world;
    for (let ty = Math.floor(y - 0.75); ty <= Math.floor(y + 0.75); ty++)
      for (let tx = Math.floor(x - 0.75); tx <= Math.floor(x + 0.75); tx++) {
        const o = w.o(tx, ty);
        if (!w.solid(tx, ty) || o === O.BUSH) continue;
        const cx = Math.max(tx, Math.min(x, tx + 1)), cy = Math.max(ty, Math.min(y, ty + 1));
        if ((x - cx) ** 2 + (y - cy) ** 2 < 0.62 * 0.62) return { tx, ty };
      }
    return null;
  }

  private drive(dt: number, input: Input) {
    const v = this.driving!, p = this.player;
    const mx = input.moveX, my = input.moveY;
    const ml = Math.hypot(mx, my);
    const maxF = 9, maxR = 3.5;
    let accel = 0;
    if (ml > 0.2 && v.hp > 0) {
      const want = Math.atan2(my, mx);
      let diff = want - v.a;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > 2.3 && v.speed < 1) {
        // pull back towards the direction you point at, by reversing
        accel = -4 * Math.min(1, ml);
        let back = diff + (diff > 0 ? -Math.PI : Math.PI);
        v.a -= Math.max(-1, Math.min(1, back)) * 2.2 * dt * Math.min(1, Math.abs(v.speed) / 1.5);
      } else if (Math.abs(diff) > 2.3) accel = -8;
      else {
        accel = 5 * Math.min(1, ml) * (1 - Math.min(0.6, Math.abs(diff) / 3));
        v.a += Math.max(-1, Math.min(1, diff)) * 2.6 * dt * Math.min(1, Math.abs(v.speed) / 2);
      }
      if (v.fuel <= 0) { accel = 0; if (Math.random() < dt * 0.5) this.msg('Kein Benzin!', 'warn'); }
    }
    v.speed += accel * dt;
    v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (accel ? 0.6 : 2.2) * dt);
    v.speed = Math.max(-maxR, Math.min(maxF, v.speed));
    if (Math.abs(v.speed) > 0.2) v.fuel = Math.max(0, v.fuel - Math.abs(v.speed) * dt * 0.0016);
    const nx = v.x + Math.cos(v.a) * v.speed * dt, ny = v.y + Math.sin(v.a) * v.speed * dt;
    let hit = this.carHits(nx, ny);
    // a fast car smashes through a fence
    if (hit && this.world.o(hit.tx, hit.ty) === O.FENCE && Math.abs(v.speed) > 3) {
      this.world.set(this.world.idx(hit.tx, hit.ty), O.NONE);
      this.onSound('bang', hit.tx + 0.5, hit.ty + 0.5);
      this.puff('splinter', hit.tx + 0.5, hit.ty + 0.5, 10);
      v.speed *= 0.7;
      v.hp = Math.max(0, v.hp - 2);
      hit = this.carHits(nx, ny);
    }
    if (hit) {
      const imp = Math.abs(v.speed);
      if (imp > 3) {
        v.hp = Math.max(0, v.hp - imp * 2.5);
        this.onSound('bang', nx, ny);
        this.shake = Math.max(this.shake, imp * 0.08);
        if (imp > 6 && !this.mods.god) this.hurt(imp * 0.8, 'Autounfall');
        if (v.hp <= 0) this.msg('Motorschaden! Das Auto fährt nicht mehr.', 'bad');
        // a fence or a broken window gives way
      }
      v.speed *= -0.25;
    } else { v.x = nx; v.y = ny; }
    p.x = v.x; p.y = v.y; p.angle = v.a;
    // running the dead over
    if (Math.abs(v.speed) > 1.5) {
      for (const z of this.zombies) {
        if (z.dead || Math.hypot(z.x - v.x, z.y - v.y) > 0.95) continue;
        const sp = Math.abs(v.speed);
        const wasAlive = !z.dead;
        this.hitZombie(z, sp * 14, sp * 0.18, 'auto');
        if (wasAlive && z.dead) this.stats.roadkill = (this.stats.roadkill ?? 0) + 1;
        z.down = 1.2;
        v.speed *= 0.82;
        v.hp = Math.max(0, v.hp - 1.5);
        this.shake = Math.max(this.shake, 0.25);
        this.onSound('thud', z.x, z.y);
      }
    }
    // the engine is loud
    this.engineT -= dt;
    if (this.engineT <= 0) {
      this.engineT = 0.5;
      if (v.hp > 0 && (v.fuel > 0 || Math.abs(v.speed) > 0.5)) { this.noise(v.x, v.y, 10 + Math.abs(v.speed) * 1.5); this.onSound('engine', v.x, v.y); }
    }
    if (input.consumeReload()) { this.onSound('horn', v.x, v.y); this.noise(v.x, v.y, 30); }
  }

  // ------------------------------------------------------------------ crafting

  /** why a recipe cannot be made right now, or '' */
  craftProblem(r: Recipe): string {
    if (this.skill(r.skill) < r.level) return `Braucht ${SKILLS[r.skill].name} Stufe ${r.level}`;
    for (const t of r.tools ?? []) if (!this.hasItem(t)) return `Braucht ${ITEMS[t].name} als Werkzeug`;
    if (r.fire && !this.nearFire()) return 'Nur an einem Feuer';
    for (const [id, n] of r.needs) if (!this.hasItem(id, n)) return `Es fehlt: ${ITEMS[id].name}${n > 1 ? ` ×${n}` : ''}`;
    if (this.busy) return 'Du bist beschäftigt';
    return '';
  }
  craft(r: Recipe) {
    const problem = this.craftProblem(r);
    if (problem) { this.msg(problem, 'warn'); return; }
    this.busy = {
      t: 0, total: r.time * (1 - this.skill(r.skill) * 0.05), label: `Baue ${ITEMS[r.out].name} …`,
      done: () => {
        if (this.craftProblem({ ...r, needs: r.needs }) && this.craftProblem(r) !== 'Du bist beschäftigt') return;
        for (const [id, n] of r.needs) this.consume(id, n);
        const it = makeItem(r.out, r.qty);
        addItem(this.player.inv, it);
        this.autoWear();
        this.stats.crafted++;
        this.xp(r.skill, r.xp);
        this.onSound('craft', this.player.x, this.player.y);
        this.msg(`Gebaut: ${ITEMS[r.out].name}${r.qty > 1 ? ` ×${r.qty}` : ''}`, 'good');
        this.onInvChange();
      },
    };
    this.onSound('craft', this.player.x, this.player.y);
  }

  // ------------------------------------------------------------------ petrol, lighters and burning houses

  private pourAt(i: number) {
    const w = this.world;
    if (this.fuel.has(i) || w.solid(i % w.W, Math.floor(i / w.W))) return false;
    this.fuel.set(i, 1);
    const x = i % w.W + 0.5, y = Math.floor(i / w.W) + 0.5;
    this.addDecal({ x: x + this.rng.range(-0.2, 0.2), y: y + this.rng.range(-0.2, 0.2), r: this.rng.range(0.35, 0.5), a: this.rng.range(0, 6), kind: 'fuel', seed: this.rng.int(0, 1e6) });
    return true;
  }

  private updatePouring(dt: number) {
    const pr = this.pouring;
    if (!pr) return;
    pr.t += dt;
    const w = this.world, p = this.player;
    const i = w.idx(Math.floor(p.x), Math.floor(p.y));
    if (i !== pr.last) {
      pr.last = i;
      if (this.pourAt(i)) { pr.left--; if (Math.random() < 0.5) this.onSound('step_wasser', p.x, p.y); }
    }
    if (pr.left <= 0 || pr.t > 20) { this.pouring = null; this.msg('Der Kanister ist leer.'); }
  }

  /** set fire to a tile; petrol around it catches too */
  igniteTile(i: number) {
    const w = this.world;
    const x = i % w.W + 0.5, y = Math.floor(i / w.W) + 0.5;
    this.fuel.delete(i);
    this.fires.push({ x, y, r: 0.85, t: 0, dur: 9 + this.rng.range(0, 3) });
    this.fuelQueue.push({ i, t: 0.22 });
    this.addDecal({ x, y, r: 0.5, a: this.rng.range(0, 6), kind: 'scorch', seed: this.rng.int(0, 1e6) });
    this.catchBuildingNear(x, y);
  }

  /** fire that touches a house sets it alight */
  private catchBuildingNear(x: number, y: number) {
    const w = this.world;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const tx = Math.floor(x) + dx, ty = Math.floor(y) + dy;
        if (!w.inside(tx, ty)) continue;
        const bid = w.bid[w.idx(tx, ty)];
        if (bid >= 0) this.igniteBuilding(bid);
      }
  }

  igniteBuilding(bid: number) {
    if (this.buildingFires.has(bid) || this.burned.has(bid)) return;
    this.buildingFires.set(bid, { t: 0, dur: 75, spawn: 0 });
    const b = this.world.buildings[bid];
    this.noise(b.x + b.w / 2, b.y + b.h / 2, 18);
    if (Math.hypot(b.x + b.w / 2 - this.player.x, b.y + b.h / 2 - this.player.y) < 30) this.msg('Ein Haus fängt Feuer!', 'bad');
  }

  private useLighter() {
    const p = this.player, w = this.world;
    // petrol close by
    let best = -1, bd = 1.8;
    for (const i of this.fuel.keys()) {
      const d = Math.hypot(i % w.W + 0.5 - p.x, Math.floor(i / w.W) + 0.5 - p.y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) {
      this.igniteTile(best);
      this.onSound('fire', p.x, p.y);
      this.msg('Das Benzin fängt Feuer!', 'warn');
      return;
    }
    // or something in a house that burns: furniture, a door, curtains
    const fx = Math.floor(p.x + Math.cos(p.angle) * 0.9), fy = Math.floor(p.y + Math.sin(p.angle) * 0.9);
    const i = w.idx(fx, fy), o = w.obj[i];
    if (w.bid[i] >= 0 && (o === O.CONTAINER || o === O.BED || o === O.TABLE || o === O.DOOR || o === O.DOOR_OPEN || o === O.WINDOW)) {
      this.busy = {
        t: 0, total: 2.5, label: 'Zünde an …',
        done: () => { this.fires.push({ x: fx + 0.5, y: fy + 0.5, r: 0.8, t: 0, dur: 10 }); this.igniteBuilding(w.bid[i]); this.onSound('fire', fx + 0.5, fy + 0.5); },
      };
      return;
    }
    if (this.nearFire(2)) { this.msg('Hier brennt es schon.'); return; }
    this.msg('Hier brennt nichts. Schütte Benzin aus oder halte das Feuerzeug an Möbel, Türen oder Fenster.', 'warn');
  }

  private updateBurning(dt: number) {
    const w = this.world;
    // petrol trails: the flame runs along
    for (let k = this.fuelQueue.length - 1; k >= 0; k--) {
      const q = this.fuelQueue[k];
      q.t -= dt;
      if (q.t > 0) continue;
      this.fuelQueue.splice(k, 1);
      for (const d of [1, -1, w.W, -w.W, w.W + 1, w.W - 1, -w.W + 1, -w.W - 1]) if (this.fuel.has(q.i + d)) this.igniteTile(q.i + d);
    }
    // fire zones light petrol and houses they touch
    for (const f of this.fires) {
      if (f.t > 0.5 && f.t < 0.6) {
        const i = w.idx(Math.floor(f.x), Math.floor(f.y));
        if (this.fuel.has(i)) this.igniteTile(i);
        if (this.rng.chance(0.5)) this.catchBuildingNear(f.x, f.y);
      }
    }
    // burning houses
    for (const [bid, bf] of this.buildingFires) {
      bf.t += dt;
      const b = w.buildings[bid];
      const k = Math.min(1, bf.t / bf.dur);
      bf.spawn -= dt;
      if (bf.spawn <= 0 && bf.t < bf.dur - 6) {
        bf.spawn = 1.6 - k;
        const n = 1 + Math.floor(k * 3);
        for (let m = 0; m < n; m++) {
          const x = b.x + 1 + this.rng.int(0, Math.max(0, b.w - 3)), y = b.y + 1 + this.rng.int(0, Math.max(0, b.h - 3));
          this.fires.push({ x: x + 0.5, y: y + 0.5, r: 0.9, t: 0, dur: 6 + this.rng.range(0, 3) });
        }
        if (this.rng.chance(0.3)) this.onSound('fire', b.x + b.w / 2, b.y + b.h / 2);
        // glass bursts, doors give way
        if (k > 0.3) {
          for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
            const i = w.idx(x, y);
            if (w.obj[i] === O.WINDOW && this.rng.chance(0.15)) { w.planks.delete(i); w.set(i, O.WINDOW_BROKEN); this.onSound('glass', x + 0.5, y + 0.5); }
            if (w.obj[i] === O.DOOR && this.rng.chance(0.08)) { w.planks.delete(i); w.hp.set(i, 0); w.set(i, O.DOOR_OPEN); }
          }
        }
        // the fire jumps to a house next door
        if (k > 0.4 && this.rng.chance(0.06)) {
          for (const ob of w.buildings) {
            if (ob.id === bid || this.burned.has(ob.id) || this.buildingFires.has(ob.id)) continue;
            const gap = Math.max(ob.x - (b.x + b.w), b.x - (ob.x + ob.w), ob.y - (b.y + b.h), b.y - (ob.y + ob.h));
            if (gap <= 2) { this.igniteBuilding(ob.id); break; }
          }
        }
      }
      if (bf.t >= bf.dur) {
        // burned out: a black ruin, everything inside gone
        this.buildingFires.delete(bid);
        this.burned.add(bid);
        b.ruined = true;
        for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
          const i = w.idx(x, y), o = w.obj[i];
          if (o === O.CONTAINER || o === O.BED || o === O.TABLE) { w.containers.delete(i); w.obj[i] = O.DEBRIS; w.modified.add(i); }
          if (o === O.WINDOW) { w.obj[i] = O.WINDOW_BROKEN; w.modified.add(i); }
          if (o === O.DOOR || o === O.DOOR_OPEN) { w.hp.set(i, 0); w.obj[i] = O.DOOR_OPEN; w.modified.add(i); }
          w.planks.delete(i);
        }
        this.onBuildingBurned(bid);
        if (Math.hypot(b.x + b.w / 2 - this.player.x, b.y + b.h / 2 - this.player.y) < 30) this.msg('Das Haus ist niedergebrannt.', 'info');
      }
    }
  }
  onBuildingBurned: (bid: number) => void = () => {};

  /** a bloated one bursts: blood, guts and a stinking cloud */
  private burstBloater(z: Zombie) {
    const p = this.player;
    this.onSound('headpop', z.x, z.y);
    this.onSound('gore', z.x, z.y);
    this.shake = Math.max(this.shake, 0.6);
    for (let n = 0; n < 4; n++) this.bloodSpray(z.x, z.y, 20, (n / 4) * Math.PI * 2, 24, 1.8);
    for (let n = 0; n < 8; n++) this.addDecal({ x: z.x + this.rng.range(-1.6, 1.6), y: z.y + this.rng.range(-1.6, 1.6), r: this.rng.range(0.25, 0.55), a: this.rng.range(0, 6), kind: 'blood', seed: this.rng.int(0, 1e6) });
    for (let k = 0; k < 7; k++) {
      const ga = this.rng.range(0, Math.PI * 2), sp = this.rng.range(1.5, 4);
      this.particles.push({ x: z.x, y: z.y, z: 25, vx: Math.cos(ga) * sp, vy: Math.sin(ga) * sp, vz: this.rng.range(40, 90), life: 0, max: 3, kind: 'gib', size: this.rng.range(4, 7), color: this.rng.pick(['#7a1010', '#9a2a2a', '#6a5a2a']), rot: 0, vr: this.rng.range(-10, 10) });
    }
    if (Math.hypot(p.x - z.x, p.y - z.y) < 2.2) {
      this.hurt(10, 'Geplatzter Zombie');
      if (settings.gore !== 'aus') for (let k = 0; k < 4; k++) this.screenBlood.push({ x: this.rng.range(0.1, 0.9), y: this.rng.range(0.05, 0.6), r: this.rng.range(0.05, 0.11), t: 3, seed: this.rng.int(0, 1e6) });
      this.msg('Er ist geplatzt – du bist voller Blut und Gestank!', 'bad');
    }
    for (const q of this.zombies) if (!q.dead && q !== z && Math.hypot(q.x - z.x, q.y - z.y) < 2) { q.stagger = 0.8; q.hp -= 20; }
  }

  // ------------------------------------------------------------------ corpses that get up

  /** some of the bodies lying around are not done yet */
  corpseTurns(i: number) {
    const w = this.world;
    return !this.crushed.has(i) && hash2(i % w.W, Math.floor(i / w.W), w.seed + 909) < 0.3;
  }

  private updateCorpses(dt: number) {
    const w = this.world, p = this.player;
    this.corpseT -= dt;
    if (this.corpseT <= 0) {
      this.corpseT = 0.6;
      const cx = Math.floor(p.x), cy = Math.floor(p.y);
      for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 6; x <= cx + 6; x++) {
        if (!w.inside(x, y)) continue;
        const i = w.idx(x, y);
        if (w.obj[i] !== O.CORPSE || !this.corpseTurns(i) || this.rising.some((r) => r.i === i)) continue;
        if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > 5.5) continue;
        this.rising.push({ i, t: this.rng.range(2.5, 5) });
        this.onSound('gurgle', x + 0.5, y + 0.5);
        this.msg('Die Leiche zuckt … sie ist nicht tot!', 'bad');
      }
    }
    for (let k = this.rising.length - 1; k >= 0; k--) {
      const r = this.rising[k];
      if (w.obj[r.i] !== O.CORPSE || this.crushed.has(r.i)) { this.rising.splice(k, 1); continue; }
      r.t -= dt;
      if (r.t > 0) continue;
      this.rising.splice(k, 1);
      const x = r.i % w.W, y = Math.floor(r.i / w.W);
      const c = w.containers.get(r.i);
      if (c) { const items = [...this.openContainer(r.i)]; w.containers.delete(r.i); for (const it of items) this.dropAt(x, y, it); }
      w.set(r.i, O.NONE);
      this.spawnZombie(x + 0.5, y + 0.5);
      const z = this.zombies[this.zombies.length - 1];
      z.state = 'chase'; z.tx = p.x; z.ty = p.y; z.down = 0.9; z.bleed = true;
      this.onSound('growl', x + 0.5, y + 0.5);
      this.onSound('groan', x + 0.5, y + 0.5);
    }
  }

  private crushHead(t: Target) {
    const p = this.player;
    const w = p.weapon ? ITEMS[p.weapon.id] : null;
    this.busy = {
      t: 0, total: w && w.kind === 'melee' ? 1 : 2.2, label: 'Zertrümmere den Schädel …',
      done: () => {
        const turned = this.corpseTurns(t.i);
        this.crushed.add(t.i);
        this.bloodSpray(t.x + 0.5, t.y + 0.5, 6, this.rng.range(0, 6), 18, 1.2);
        for (let n = 0; n < 3; n++) this.addDecal({ x: t.x + 0.5 + this.rng.range(-0.4, 0.4), y: t.y + 0.5 + this.rng.range(-0.4, 0.4), r: this.rng.range(0.2, 0.4), a: this.rng.range(0, 6), kind: 'blood', seed: this.rng.int(0, 1e6) });
        this.onSound('headpop', t.x + 0.5, t.y + 0.5);
        this.msg(turned ? 'Gerade noch rechtzeitig – die wäre wieder aufgestanden.' : 'Jetzt ist sie wirklich tot.', turned ? 'good' : 'info');
      },
    };
  }

  // ------------------------------------------------------------------ throwing, fire and alarms

  throwItem(it: Item) {
    const p = this.player;
    const z = this.aimTarget(9);
    let tx: number, ty: number;
    if (z) { tx = z.x; ty = z.y; }
    else {
      let d = 6;
      for (let t = 0.5; t < 6; t += 0.25) if (this.world.opaque(Math.floor(p.x + Math.cos(p.angle) * t), Math.floor(p.y + Math.sin(p.angle) * t))) { d = t - 0.3; break; }
      tx = p.x + Math.cos(p.angle) * d; ty = p.y + Math.sin(p.angle) * d;
    }
    p.angle = Math.atan2(ty - p.y, tx - p.x);
    const dist = Math.hypot(tx - p.x, ty - p.y);
    this.projectiles.push({ id: it.id, x: p.x, y: p.y, x0: p.x, y0: p.y, x1: tx, y1: ty, t: 0, dur: Math.max(0.35, dist / 9) });
    this.consumeOne(it);
    this.stats.thrown++;
    p.swingKind = 'faust'; p.swingMax = 0.3; p.swing = 0.3;
    this.onSound('throw', p.x, p.y);
  }

  /** a grenade goes off */
  private explode(x: number, y: number) {
    const p = this.player;
    this.onSound('boom', x, y);
    this.onSound('shotgun', x, y);
    this.noise(x, y, 35);
    this.shake = Math.max(this.shake, Math.max(0.4, 2 - Math.hypot(p.x - x, p.y - y) * 0.15));
    this.puff('smoke', x, y, 14);
    this.puff('dust', x, y, 16);
    for (let n = 0; n < 6; n++) this.addDecal({ x: x + this.rng.range(-1.4, 1.4), y: y + this.rng.range(-1.4, 1.4), r: this.rng.range(0.3, 0.7), a: this.rng.range(0, 6), kind: 'scorch', seed: this.rng.int(0, 1e6) });
    this.fires.push({ x, y, r: 1.1, t: 0, dur: 2.5 });
    for (const z of this.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d > 3.2) continue;
      this.hitZombie(z, 160 * (1 - d / 3.4), 1.2 * (1 - d / 3.4), 'granate');
    }
    const pd = Math.hypot(p.x - x, p.y - y);
    if (pd < 3.2) { this.hurt(70 * (1 - pd / 3.4), 'Eigene Granate'); this.msg('Viel zu nah dran!', 'bad'); }
    for (const an of this.animals) if (!an.dead && Math.hypot(an.x - x, an.y - y) < 3) { an.hp = 0; an.dead = true; an.deadT = 0; }
  }

  private updateThrown(dt: number) {
    const p = this.player;
    for (let k = this.projectiles.length - 1; k >= 0; k--) {
      const q = this.projectiles[k];
      q.t += dt;
      const f = Math.min(1, q.t / q.dur);
      q.x = q.x0 + (q.x1 - q.x0) * f; q.y = q.y0 + (q.y1 - q.y0) * f;
      if (f < 1) continue;
      this.projectiles.splice(k, 1);
      if (q.id === 'molotow') {
        this.fires.push({ x: q.x1, y: q.y1, r: 1.7, t: 0, dur: 10 });
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const fi = this.world.idx(Math.floor(q.x1) + dx, Math.floor(q.y1) + dy); if (this.fuel.has(fi)) this.igniteTile(fi); }
        this.catchBuildingNear(q.x1, q.y1);
        this.onSound('glassbreak', q.x1, q.y1);
        this.onSound('fire', q.x1, q.y1);
        this.puff('glass', q.x1, q.y1, 8);
        this.noise(q.x1, q.y1, 12);
        for (let n = 0; n < 5; n++) this.addDecal({ x: q.x1 + this.rng.range(-1, 1), y: q.y1 + this.rng.range(-1, 1), r: this.rng.range(0.3, 0.6), a: this.rng.range(0, 6), kind: 'scorch', seed: this.rng.int(0, 1e6) });
      } else if (q.id === 'granate') {
        this.fuses.push({ x: q.x1, y: q.y1, t: 1.3 });
        this.onSound('thud', q.x1, q.y1);
      } else if (q.id === 'wecker') {
        this.alarms.push({ x: q.x1, y: q.y1, t: 0, dur: 15, next: 0.3 });
        this.onSound('thud', q.x1, q.y1);
      }
    }
    for (let k = this.fires.length - 1; k >= 0; k--) {
      const fz = this.fires[k];
      fz.t += dt;
      if (fz.t > fz.dur) { this.fires.splice(k, 1); continue; }
      const r = fz.r * Math.min(1, fz.t * 4) * (fz.t > fz.dur - 2 ? (fz.dur - fz.t) / 2 : 1);
      for (const z of this.zombies) {
        if (z.dead || Math.hypot(z.x - fz.x, z.y - fz.y) >= r) continue;
        const k = zombieKind(z.look);
        if (k === 'feuerwehr' || k === 'brennend') continue;
        z.burn = 6; z.burnt = true;
      }
      if (Math.hypot(p.x - fz.x, p.y - fz.y) < r && !this.mods.god) {
        this.hurt(16 * dt, 'Verbrannt');
        if (Math.random() < dt * 2) this.msg('Du stehst im Feuer!', 'bad');
      }
      if (Math.random() < dt * 4) this.puff('smoke', fz.x + this.rng.range(-1, 1), fz.y + this.rng.range(-1, 1), 1);
    }
    for (let k = this.spits.length - 1; k >= 0; k--) {
      const sp = this.spits[k];
      sp.t += dt;
      const f = Math.min(1, sp.t / sp.dur);
      sp.x = sp.x0 + (sp.x1 - sp.x0) * f; sp.y = sp.y0 + (sp.y1 - sp.y0) * f;
      if (f < 1) continue;
      this.spits.splice(k, 1);
      this.addDecal({ x: sp.x1, y: sp.y1, r: 0.35, a: 0, kind: 'acid', seed: this.rng.int(0, 1e6) });
      if (Math.hypot(this.player.x - sp.x1, this.player.y - sp.y1) < 0.8 && !this.mods.god) {
        this.hurt(7, 'Säure');
        this.player.hurtT = 0.3;
        this.msg('Säure! Es brennt auf der Haut.', 'bad');
      }
    }
    for (let k = this.fuses.length - 1; k >= 0; k--) {
      const f = this.fuses[k];
      f.t -= dt;
      if (f.t <= 0) { this.fuses.splice(k, 1); this.explode(f.x, f.y); }
    }
    for (let k = this.alarms.length - 1; k >= 0; k--) {
      const a = this.alarms[k];
      a.t += dt;
      if (a.t > a.dur) { this.alarms.splice(k, 1); continue; }
      a.next -= dt;
      if (a.next <= 0) {
        a.next = 1;
        this.noise(a.x, a.y, 18);
        this.onSound('ring', a.x, a.y);
      }
    }
    // burning zombies keep burning
    for (const z of this.zombies) {
      if (z.dead) continue;
      if (zombieKind(z.look) === 'brennend') {
        // it burns but does not burn up; petrol it walks over catches fire
        z.burn = 1;
        const fi = this.world.idx(Math.floor(z.x), Math.floor(z.y));
        if (this.fuel.has(fi)) this.igniteTile(fi);
        if (Math.random() < dt * 2) this.puff('smoke', z.x, z.y, 1);
        continue;
      }
      if (!z.burn || z.burn <= 0) continue;
      z.burn -= dt;
      z.burnT = (z.burnT ?? 0) - dt;
      if (z.burnT <= 0) {
        z.burnT = 0.5;
        z.hp -= 11;
        z.hitT = 0.1;
        if (z.hp <= 0) this.hitZombie(z, 1, 0, 'feuer');
      }
      if (Math.random() < dt * 3) this.puff('smoke', z.x, z.y, 1);
    }
  }

  /** you made it off the island */
  win(text: string) {
    if (this.over) return;
    this.rescued = true;
    this.won = true;
    this.over = true;
    this.winText = text;
    this.checkAchievements();
    clearSave();
    this.onWin();
  }

  /** every morning: what kind of day it will be */
  rollDayEvent(force?: DayEvent) {
    const r = this.rng.next();
    const ev: DayEvent = force ?? (r < 0.5 ? 'normal' : r < 0.63 ? 'keinehoffnung' : r < 0.72 ? 'nebel' : r < 0.8 ? 'hitze' : r < 0.88 ? 'kaelte' : r < 0.95 ? 'pluenderer' : 'glueck');
    this.dayEvent = ev;
    if (ev === 'keinehoffnung') { this.spawnHordeAround(10, 18, 30); this.onSound('horn', this.player.x, this.player.y); }
    else if (ev === 'nebel') { this.setWeather('nebel'); this.weatherUntil = this.time + 900; }
    else if (ev === 'kaelte') { this.setWeather('schnee'); this.weatherUntil = this.time + 600; }
    else if (ev === 'hitze') { this.setWeather('klar'); this.weatherUntil = this.time + 900; }
    else if (ev === 'pluenderer') this.survivors.hurry();
    if (ev !== 'normal') this.msg(`${DAY_EVENTS[ev].name}: ${DAY_EVENTS[ev].text}`, ev === 'glueck' ? 'good' : 'bad');
  }

  /** a group of the dead appears out of sight and comes for you */
  spawnHordeAround(n: number, dmin: number, dmax: number) {
    const p = this.player;
    let made = 0;
    for (let k = 0; k < n * 40 && made < n; k++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(dmin, dmax);
      const x = Math.floor(p.x + Math.cos(a) * d), y = Math.floor(p.y + Math.sin(a) * d);
      if (!this.world.inside(x, y) || this.world.solid(x, y) || !this.world.isLand(x, y)) continue;
      this.spawnZombie(x + 0.5, y + 0.5);
      const z = this.zombies[this.zombies.length - 1];
      z.state = 'investigate'; z.tx = p.x; z.ty = p.y;
      made++;
    }
    return made;
  }

  // ------------------------------------------------------------------ mod menu helpers

  modHeal() {
    const p = this.player;
    Object.assign(p, { hp: 100, hunger: 0, thirst: 0, fatigue: 0, bleeding: false, infected: false, wounds: [] });
    this.msg('Vollständig geheilt.', 'good');
  }
  modKillNear(r = 25) {
    let n = 0;
    for (const z of this.zombies) {
      if (z.dead || Math.hypot(z.x - this.player.x, z.y - this.player.y) > r) continue;
      z.hp = 0; z.dead = true; z.deadT = 0; z.fallDir = 1; n++;
    }
    this.msg(`${n} Zombies erledigt.`, 'good');
  }
  modHorde(n = 12) {
    const p = this.player;
    let made = 0;
    for (let k = 0; k < 400 && made < n; k++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(7, 13);
      const x = Math.floor(p.x + Math.cos(a) * d), y = Math.floor(p.y + Math.sin(a) * d);
      if (this.world.solid(x, y) || !this.world.isLand(x, y)) continue;
      this.spawnZombie(x + 0.5, y + 0.5);
      const z = this.zombies[this.zombies.length - 1];
      z.state = 'chase'; z.tx = p.x; z.ty = p.y;
      made++;
    }
    this.msg(`Eine Horde von ${made} Zombies kommt!`, 'bad');
  }
  /** jump to a spot, or the nearest free tile next to it */
  teleport(x: number, y: number) {
    const w = this.world;
    for (let r = 0; r < 8; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const tx = Math.floor(x) + dx, ty = Math.floor(y) + dy;
          if (w.solid(tx, ty) || w.climbable(tx, ty) || !w.isLand(tx, ty)) continue;
          this.player.x = tx + 0.5; this.player.y = ty + 0.5;
          this.climb = null; this.busy = null;
          return true;
        }
    return false;
  }
  setHour(h: number) {
    const now = this.hour;
    let add = h - now;
    if (add < 0) add += 24;
    this.time += add * 60;
  }
  setWeather(wt: Weather) {
    this.weather = wt;
    this.weatherUntil = this.time + 240;
    this.rain = wt === 'regen' ? 1 : 0;
    this.snow = wt === 'schnee' ? 1 : 0;
    this.fog = wt === 'nebel' ? 1 : 0;
    this.clouds = wt === 'klar' ? 0 : 1;
  }

  /** the dead around the field hospital and the wreck */
  private spawnPois() {
    for (const s of this.world.poiSpawns) {
      if (this.world.solid(Math.floor(s.x), Math.floor(s.y))) continue;
      this.spawnZombie(s.x, s.y);
      const z = this.zombies[this.zombies.length - 1];
      z.look = s.look;
      const ks = KIND_STATS[zombieKind(z.look)];
      z.hp = z.maxHp = this.rng.range(70, 130) * ks.hp;
      z.speed = this.rng.range(0.75, 1.15) * ks.speed * this.diff.speed;
    }
  }

  spawnZombieAt(x: number, y: number) { this.spawnZombie(x, y); }

  /** someone else's bullet or blade */
  npcHitZombie(z: Zombie, dmg: number, a: number) {
    z.hp -= dmg;
    z.hitT = 0.15;
    z.stagger = 0.4;
    if (settings.gore !== 'aus') this.bloodSpray(z.x, z.y, 30, a, settings.gore === 'extrem' ? 10 : 5, 1);
    this.onSound(z.hp <= 0 ? 'hit' : 'zombiehit', z.x, z.y);
    if (z.hp <= 0 && !z.dead) { z.dead = true; z.deadT = 0; z.fallDir = Math.cos(a) > 0 ? 1 : -1; this.addDecal({ x: z.x, y: z.y, r: 0.4, a: 0, kind: 'pool', seed: this.rng.int(0, 1e6) }); }
  }

  /** a looter's bullet (or club) finds you */
  shotByLooter(name: string, melee = false) {
    const p = this.player;
    if (this.mods.god || this.over) return;
    const arm = this.armor();
    if (arm > 0) this.wearDownArmor(this.rng.range(4, 9));
    this.hurt(this.rng.range(10, 18) * (1 - arm) * this.diff.damage, melee ? `Plünderer ${name}` : `Erschossen von ${name}`);
    p.hurtT = 0.35;
    this.shake = Math.max(this.shake, 0.6);
    this.onSound('hurt', p.x, p.y);
    this.bloodSpray(p.x, p.y, 30, this.rng.range(0, 6.28), 8, 1);
    if (this.rng.chance(0.5 * (1 - arm))) { p.bleeding = true; this.wound(false); }
    this.msg(arm > 0.3 ? 'Treffer! Deine Weste hat das Schlimmste abgefangen.' : melee ? `${name} schlägt zu!` : 'Du wurdest angeschossen!', 'bad');
  }

  private spawnOutpost() {
    for (const s of this.world.outpostSpawns) {
      this.spawnZombie(s.x, s.y);
      const z = this.zombies[this.zombies.length - 1];
      z.look = this.rng.int(0, 9999) * 100 + 97;
      z.hp = z.maxHp = this.rng.range(110, 170);
      z.speed = this.rng.range(0.75, 1.15) * KIND_STATS.soldat.speed * this.diff.speed;
    }
  }

  private spawnZombie(x: number, y: number) {
    const r = this.rng;
    const look = r.int(0, 1e6);
    const ks = KIND_STATS[zombieKind(look)];
    const hp = r.range(70, 130) * ks.hp;
    this.zombies.push({
      x, y, hp, maxHp: hp, angle: r.range(0, Math.PI * 2), state: 'idle', tx: x, ty: y,
      speed: r.range(0.75, 1.15) * ks.speed * this.diff.speed * (this.opts.difficulty === 'albtraum' && r.chance(0.15) ? 2 : 1), atkCd: 0, stagger: 0, thinkT: r.next(), lostT: 0,
      look, dead: false, deadT: 0, anim: r.next() * 10,
      hitT: 0, lunge: 0, headless: false, spurtT: 0, bleed: false, dripT: 0, fallDir: 1,
    });
  }

  // ------------------------------------------------------------------ time

  get day() { return Math.floor((this.time / 60 + this.startHour) / 24) + 1; }
  get hour() { return ((this.time / 60 + this.startHour) % 24); }
  clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour % 1) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  /** 0 = bright day, 1 = darkest night */
  darkness(): number {
    const h = this.hour;
    if (h >= 7 && h < 19) return 0;
    if (h >= 19 && h < 21.5) return (h - 19) / 2.5;
    if (h >= 4.5 && h < 7) return 1 - (h - 4.5) / 2.5;
    return 1;
  }

  // ------------------------------------------------------------------ helpers

  hasItem(id: string, n = 1) {
    return this.count(id) >= n;
  }
  count(id: string) {
    return this.player.inv.filter((i) => i.id === id).reduce((s, i) => s + i.qty, 0);
  }
  consume(id: string, n = 1) {
    const inv = this.player.inv;
    for (let k = inv.length - 1; k >= 0 && n > 0; k--) {
      const it = inv[k];
      if (it.id !== id) continue;
      const take = Math.min(n, it.qty);
      it.qty -= take;
      n -= take;
      if (it.qty <= 0) this.removeItem(it);
    }
  }
  removeItem(it: Item) {
    const inv = this.player.inv;
    const k = inv.indexOf(it);
    if (k >= 0) inv.splice(k, 1);
    if (this.player.weapon === it) this.player.weapon = null;
    if (this.player.bag === it) { this.player.bag = null; this.msg(`${ITEMS[it.id].name} abgelegt – weniger Platz.`, 'warn'); }
    const w = this.player.worn;
    if (w) for (const k of Object.keys(w) as WearSlot[]) if (w[k] === it) delete w[k];
    this.onInvChange();
  }
  /** what weighs you down: clothes, armour and the bag you wear sit on the body and do not count */
  weight() {
    const p = this.player;
    const worn = new Set<Item | null | undefined>([p.bag, ...Object.values(p.worn ?? {})]);
    return p.inv.reduce((s, i) => s + (worn.has(i) ? 0 : itemWeight(i)), 0);
  }
  capacity() {
    const b = this.player.bag;
    let c = 9 + (b ? ITEMS[b.id].capacity ?? 0 : 0);
    for (const it of Object.values(this.player.worn ?? {})) if (it) c += ITEMS[it.id].capacity ?? 0;
    return c;
  }

  /** the share of a blow your clothes and armour stop (0..0.7) */
  armor() {
    let a = 0;
    for (const it of Object.values(this.player.worn ?? {})) {
      if (!it) continue;
      const d = ITEMS[it.id];
      if ((it.dur ?? 1) > 0) a += d.armor ?? 0;
      for (const pd of it.plates ?? []) if (pd > 0) a += 0.2;
    }
    return Math.min(0.7, a);
  }

  /** armour takes the blow and wears down; plates and helmets can break */
  private wearDownArmor(amount: number) {
    const p = this.player;
    const worn = Object.values(p.worn ?? {}).filter((it): it is Item => !!it && ((ITEMS[it.id].armor ?? 0) > 0 || (it.plates?.length ?? 0) > 0));
    if (!worn.length) return;
    const it = this.rng.pick(worn);
    const d = ITEMS[it.id];
    if (it.plates?.some((x) => x > 0)) {
      const k = it.plates.findIndex((x) => x > 0);
      it.plates[k] -= amount * 1.4;
      if (it.plates[k] <= 0) { it.plates.splice(k, 1); this.onSound('break', p.x, p.y); this.msg('Eine Panzerplatte ist zerbrochen!', 'warn'); }
    } else if (it.dur !== undefined) {
      it.dur -= amount;
      if (it.dur <= 0) {
        this.onSound('break', p.x, p.y);
        this.msg(`${d.name} ist kaputt!`, 'bad');
        this.removeItem(it);
      }
    }
    this.onInvChange();
  }

  /** put on clothing or armour; the same again takes it off */
  wear(it: Item) {
    const p = this.player;
    const d = ITEMS[it.id];
    if (!d.slot) return;
    p.worn = p.worn ?? {};
    if (p.worn[d.slot] === it) {
      delete p.worn[d.slot];
      this.msg(`${d.name} ausgezogen.`, 'info');
    } else {
      p.worn[d.slot] = it;
      if (d.plates && !it.plates) it.plates = [];
      this.msg(`${d.name} angezogen${d.armor ? ` – Schutz jetzt ${Math.round(this.armor() * 100)} %` : ''}.`, 'good');
    }
    this.onSound('equip', p.x, p.y);
    this.onInvChange();
  }

  /** slide an armour plate into the carrier you wear */
  insertPlate(plate: Item) {
    const p = this.player;
    const carrier = p.worn?.weste;
    const max = carrier ? ITEMS[carrier.id].plates ?? 0 : 0;
    if (!carrier || !max) { this.msg('Du brauchst einen Plattenträger (Weste), um Panzerplatten zu tragen.', 'warn'); return; }
    carrier.plates = carrier.plates ?? [];
    if (carrier.plates.length >= max) { this.msg('Im Plattenträger ist kein Platz mehr.', 'warn'); return; }
    carrier.plates.push(plate.dur ?? 100);
    this.removeItem(plate);
    this.onSound('equip', p.x, p.y);
    this.msg(`Panzerplatte eingesetzt (${carrier.plates.length}/${max}) – Schutz jetzt ${Math.round(this.armor() * 100)} %.`, 'good');
  }
  /** wear the best bag you carry, if it beats the one you wear */
  autoWear() {
    const p = this.player;
    const cap = (it: Item | null | undefined) => (it ? ITEMS[it.id].capacity ?? 0 : 0);
    let best: Item | null = p.bag ?? null;
    for (const it of p.inv) if (ITEMS[it.id].kind === 'bag' && cap(it) > cap(best)) best = it;
    if (best && best !== p.bag) this.wearBag(best);
  }

  /** put on a bag (or take it off when it is already worn) */
  wearBag(it: Item | null) {
    const p = this.player;
    if (it && p.bag === it) it = null;
    p.bag = it;
    this.onSound('equip', p.x, p.y);
    this.msg(it ? `${ITEMS[it.id].name} angelegt: ${fmt(this.capacity())} kg Tragkraft.` : 'Tasche abgenommen.', it ? 'good' : 'info');
    this.onInvChange();
  }
  hasLight() {
    return this.hasItem('taschenlampe');
  }

  /** tile index the player is standing in */
  playerTile() {
    return this.world.idx(Math.floor(this.player.x), Math.floor(this.player.y));
  }
  /** building the player is inside, or -1 */
  playerBuilding() {
    const w = this.world;
    const i = this.playerTile();
    const b = w.bid[i];
    if (b < 0) return -1;
    const bb = w.buildings[b];
    const px = this.player.x, py = this.player.y;
    // inside the outer walls (standing in a door counts as inside)
    if (px > bb.x + 0.6 && py > bb.y + 0.6 && px < bb.x + bb.w - 0.6 && py < bb.y + bb.h - 0.6) return b;
    const o = w.obj[i];
    return o === O.DOOR_OPEN || o === O.WINDOW_BROKEN || o === O.WINDOW_OPEN ? b : -1;
  }

  collides(x: number, y: number, r: number, player = false) {
    const w = this.world;
    for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++)
      for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
        if (!w.solid(tx, ty) && !(player && !this.climb && w.climbable(tx, ty))) continue;
        const cx = Math.max(tx, Math.min(x, tx + 1));
        const cy = Math.max(ty, Math.min(y, ty + 1));
        if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true;
      }
    return false;
  }

  move(e: { x: number; y: number }, dx: number, dy: number, r: number) {
    const pl = e === this.player;
    // Mirek does not move aside
    if (this.trader) {
      const before = Math.hypot(e.x - this.trader.x, e.y - this.trader.y), after = Math.hypot(e.x + dx - this.trader.x, e.y + dy - this.trader.y);
      if (after < 0.55 && after < before) return;
    }
    // parked cars are in the way
    for (const v of this.vehicles) {
      if (v === this.driving) continue;
      const ex = e.x + dx - v.x, ey = e.y + dy - v.y;
      // the car is about 1.7 long and 0.8 wide
      const lx = ex * Math.cos(v.a) + ey * Math.sin(v.a), ly = -ex * Math.sin(v.a) + ey * Math.cos(v.a);
      if (Math.abs(lx) < 0.85 + r && Math.abs(ly) < 0.42 + r) { dx *= -0.1; dy *= -0.1; break; }
    }
    const nx = e.x + dx;
    if (!this.collides(nx, e.y, r, pl)) e.x = nx;
    const ny = e.y + dy;
    if (!this.collides(e.x, ny, r, pl)) e.y = ny;
  }

  /** line of sight between two points */
  los(x0: number, y0: number, x1: number, y1: number) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d / 0.3);
    const t0 = this.world.idx(Math.floor(x0), Math.floor(y0));
    const t1 = this.world.idx(Math.floor(x1), Math.floor(y1));
    for (let k = 1; k < steps; k++) {
      const x = x0 + ((x1 - x0) * k) / steps, y = y0 + ((y1 - y0) * k) / steps;
      const tx = Math.floor(x), ty = Math.floor(y);
      const i = this.world.idx(tx, ty);
      if (i === t0 || i === t1) continue;
      if (this.world.opaque(tx, ty)) return false;
    }
    return true;
  }

  msg(text: string, kind: MsgKind = 'info') {
    this.onMsg(text, kind);
  }

  noise(x: number, y: number, radius: number) {
    // rain drowns out sounds
    radius *= 1 - this.rain * 0.3;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d > radius) continue;
      if (z.state !== 'chase') {
        z.state = 'investigate';
        z.tx = x + this.rng.range(-1.5, 1.5);
        z.ty = y + this.rng.range(-1.5, 1.5);
      }
    }
  }

  // ------------------------------------------------------------------ update

  update(dt: number, input: Input) {
    if (this.over) { if (!this.won) this.updateDeath(dt); return; }
    const p = this.player;
    if (this.climb) {
      const c = this.climb;
      c.t += dt;
      const k = Math.min(1, c.t / c.dur);
      p.x = c.x0 + (c.x1 - c.x0) * k;
      p.y = c.y0 + (c.y1 - c.y0) * k;
      if (k >= 1) {
        this.climb = null;
        this.onSound('thud', p.x, p.y);
        this.stats.climbed++;
        this.xp('fitness', 3);
        if (c.broken && this.rng.chance(0.35) && !this.mods.god) {
          this.hurt(4, 'Glasscherben');
          p.bleeding = true;
          (p.wounds ??= []).push({ part: this.rng.pick([1, 2, 3]), bandaged: false, bite: false });
          this.msg('Du hast dich an den Scherben geschnitten!', 'bad');
        }
      }
    }
    this.time += dt * this.minPerSec;
    const hours = (dt * this.minPerSec) / 60;

    // --- movement
    if (this.driving) this.drive(dt, input);
    let mx = this.climb || this.driving ? 0 : input.moveX, my = this.climb || this.driving ? 0 : input.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const moving = ml > 0.1;
    if (moving && this.busy) { this.busy = null; this.msg('Abgebrochen', 'warn'); }
    p.moving = moving;
    p.running = moving && input.run && p.fatigue < 95;
    let speed = (p.running ? 4.1 * (1 + this.skill('fitness') * 0.02) : 2.5) * (this.mods.fast ? 1.8 : 1);
    if (this.weight() > this.capacity()) speed *= 0.65;
    if (p.fatigue > 85) speed *= 0.8;
    if (p.hp < 25) speed *= 0.85;
    const tt = this.world.t(Math.floor(p.x), Math.floor(p.y));
    if (tt === T.SHALLOW) speed *= 0.5;
    if (tt === T.SWAMP) speed *= 0.7;
    speed *= 1 - this.snow * 0.12;
    if (tt === T.FIELD || tt === T.FOREST) speed *= 0.9;
    if (moving) {
      const ox = p.x, oy = p.y;
      this.move(p, mx * speed * dt, my * speed * dt, 0.3);
      const moved = Math.hypot(p.x - ox, p.y - oy);
      this.stats.distance += moved;
      if (p.running) this.xp('fitness', moved * 0.09);
      else {
        // sneaking past the dead
        this.sneakT += dt;
        if (this.sneakT > 1) {
          this.sneakT = 0;
          const near = this.zombies.some((z) => !z.dead && Math.hypot(z.x - p.x, z.y - p.y) < 9);
          const chased = this.zombies.some((z) => !z.dead && z.state === 'chase' && Math.hypot(z.x - p.x, z.y - p.y) < 20);
          if (near && !chased) this.xp('schleichen', 0.8);
        }
      }
      p.anim += dt * speed * 2.2;
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = p.running ? 0.28 : 0.42;
        this.onSound(this.stepSound(p.x, p.y), p.x, p.y);
        // walking through blood leaves red footprints for a while
        if (settings.gore !== 'aus') {
          if (this.decals.some((d) => (d.kind === 'blood' || d.kind === 'pool') && Math.abs(d.x - p.x) < d.r * 1.2 + 0.2 && Math.abs(d.y - p.y) < d.r * 1.2 + 0.2)) this.bloodySteps = 10;
          if (this.bloodySteps > 0) {
            this.bloodySteps--;
            const side = this.bloodySteps % 2 ? 1 : -1;
            this.addDecal({ x: p.x + Math.cos(p.angle + Math.PI / 2) * 0.12 * side, y: p.y + Math.sin(p.angle + Math.PI / 2) * 0.12 * side, r: 0.06, a: p.angle, kind: 'drip', seed: this.rng.int(0, 1e6) });
          }
        }
      }
      p.noiseT -= dt;
      if (p.noiseT <= 0) {
        p.noiseT = 0.5;
        this.noise(p.x, p.y, p.running ? 7 : 2.2 * (1 - this.skill('schleichen') * 0.07));
      }
    }
    // aiming
    if (input.aimAngle !== null) p.angle = input.aimAngle;
    else if (moving) p.angle = Math.atan2(my, mx);

    // --- busy action (barricading)
    if (this.busy) {
      this.busy.t += dt;
      if (this.busy.t >= this.busy.total) {
        const b = this.busy;
        this.busy = null;
        b.done();
      }
    }

    // --- combat
    p.atkCd -= dt;
    p.swing = Math.max(0, p.swing - dt);
    p.muzzle = Math.max(0, p.muzzle - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) this.finishReload();
    }
    if (input.attack && p.atkCd <= 0 && !this.busy && !this.climb && !this.driving) this.attack(input.autoAim);
    if (input.consumeReload()) this.startReload();

    // --- stats
    const runMul = p.running ? 1.8 * (1 - this.skill('fitness') * 0.05) : 1;
    if (!this.mods.needs) {
      p.hunger = Math.min(100, p.hunger + 3.2 * hours);
      const ev = this.dayEvent;
      if (ev === 'kaelte') p.hunger = Math.min(100, p.hunger + 1.3 * hours);
      p.thirst = Math.min(100, p.thirst + 4.6 * hours * runMul * (ev === 'hitze' ? 1.8 : 1));
      p.fatigue = Math.min(100, p.fatigue + 3.4 * hours * runMul * (ev === 'kaelte' ? 1.4 : 1));
    }
    if (p.hunger >= 100) this.hurt(6 * hours, 'Hunger');
    if (p.thirst >= 100) this.hurt(9 * hours, 'Durst');
    if (p.bleeding) this.hurt(dt * 0.45, 'Blutung');
    if (p.infected) {
      const sick = (this.time - p.infectedAt) / 60;
      if (sick > 8) this.hurt(4.5 * hours, 'Infektion');
    }
    if (!p.bleeding && !(p.infected && (this.time - p.infectedAt) / 60 > 8) && p.hunger < 70 && p.thirst < 70 && p.hp < 100)
      p.hp = Math.min(100, p.hp + 2.5 * hours);

    // --- zombies
    this.flowT -= dt;
    if (this.flowT <= 0) {
      this.flowT = 0.35;
      this.computeFlow();
    }
    this.updateZombies(dt);

    // autosave every 30 s
    this.saveT += dt;
    if (this.saveT > 30) {
      this.saveT = 0;
      this.save();
    }
    this.shake = Math.max(0, this.shake - dt * 3);
    this.updateThrown(dt);
    this.updatePouring(dt);
    this.updateBurning(dt);
    this.updateCorpses(dt);
    this.story.update(dt);
    if (this.day !== this.lastDay) { if (this.lastDay) { this.rollDayEvent(); this.onNewDay(this.day); } this.lastDay = this.day; }
    this.updateAnimals(dt);
    this.updateDog(dt);
    this.updateCrows(dt);
    if (!this.boat.seen && Math.hypot(this.boat.x - this.player.x, this.boat.y - this.player.y) < 10) {
      this.boat.seen = true;
      this.msg('Ein Fischerboot am Strand! Mit Motorteilen und Benzin könntest du es reparieren.', 'good');
    }
    this.updateSky(dt);
    this.trader.update(dt);
    this.survivors.update(dt);
    // places you stumble upon
    for (let k = 0; k < this.world.pois.length; k++) {
      if (this.knownPois.has(k)) continue;
      const q = this.world.pois[k];
      if (Math.hypot(q.x - this.player.x, q.y - this.player.y) < 14) { this.knownPois.add(k); this.msg(`Entdeckt: ${q.name}`, 'good'); this.onSound('achieve', q.x, q.y); }
    }
    this.exploreT -= dt;
    if (this.exploreT <= 0) { this.exploreT = 0.4; this.explore(); }
    this.achT += dt;
    if (this.achT > 2) { this.achT = 0; this.checkAchievements(); }
    this.updateGore(dt);
    this.updateWeather(dt);
  }

  hurt(amount: number, cause: string) {
    const p = this.player;
    if (this.over || this.mods.god) return;
    p.hp -= amount;
    if (p.hp <= 0) {
      p.hp = 0;
      this.over = true;
      this.deathCause = cause;
      this.deathT = 0;
      this.climb = null;
      if (this.driving) { this.driving.speed = 0; this.driving = null; }
      this.busy = null;
      const byZombie = cause.startsWith('Zombie');
      this.deathKind = byZombie ? (this.rng.chance(0.6) ? 'gefressen' : 'umgerissen') : 'zusammenbruch';
      this.deathDir = this.rng.chance(0.5) ? 1 : -1;
      this.onSound('death', p.x, p.y);
      clearSave();
      this.onDeath();
    }
  }
  deathCause = '';

  // ------------------------------------------------------------------ combat

  private aimTarget(range: number): Zombie | null {
    const p = this.player;
    let best: Zombie | null = null, bd = range;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d < bd && this.los(p.x, p.y, z.x, z.y)) { bd = d; best = z; }
    }
    return best;
  }

  private attack(autoAim: boolean) {
    const p = this.player;
    const w = p.weapon ? ITEMS[p.weapon.id] : null;
    if (w && w.kind === 'gun') {
      if (p.reloadT > 0) return;
      if (!p.weapon!.loaded) {
        if (!this.startReload()) { this.msg('Keine Munition!', 'warn'); p.atkCd = 0.5; this.onSound('empty', p.x, p.y); }
        return;
      }
      if (autoAim) {
        const t = this.aimTarget(w.reach!);
        if (t) p.angle = Math.atan2(t.y - p.y, t.x - p.x);
      }
      const bow = w.id === 'bogen';
      this.onSound(bow ? 'bow' : w.pellets ? 'shotgun' : 'shot', p.x, p.y);
      this.shoot(w.damage!, w.reach!, w.pellets ?? 1, w.id);
      if (!this.mods.ammo) p.weapon!.loaded!--;
      p.atkCd = w.cooldown!;
      this.noise(p.x, p.y, w.noise!);
      if (bow) { p.swingKind = 'faust'; p.swingMax = 0.3; p.swing = 0.3; return; }
      p.muzzle = 0.08;
      this.shake = 0.4;
      this.addDecal({ x: p.x + this.rng.range(-0.3, 0.3), y: p.y + this.rng.range(-0.3, 0.3), r: 0.05, a: this.rng.range(0, 6), kind: 'shell', seed: 0 });
      // gun smoke
      for (let k = 0; k < 3; k++) this.particles.push({
        x: p.x + Math.cos(p.angle) * 0.6, y: p.y + Math.sin(p.angle) * 0.6, z: 28, vx: Math.cos(p.angle) * 0.4 + this.rng.range(-0.2, 0.2), vy: Math.sin(p.angle) * 0.4 + this.rng.range(-0.2, 0.2),
        vz: this.rng.range(4, 10), life: 0, max: this.rng.range(0.6, 1.1), kind: 'smoke', size: this.rng.range(4, 7), color: '#cccccc', rot: 0, vr: 0,
      });
      this.onInvChange();
      return;
    }
    // melee
    const reach = w?.reach ?? 0.8;
    if (autoAim) {
      const t = this.aimTarget(reach + 1.2);
      if (t) p.angle = Math.atan2(t.y - p.y, t.x - p.x);
    }
    const dmg = w?.damage ?? 9;
    p.atkCd = w?.cooldown ?? 0.5;
    if (p.fatigue > 85) p.atkCd *= 1.4;
    p.swingKind = swingKind(p.weapon?.id);
    p.swingMax = Math.min(p.atkCd * 0.9, p.swingKind === 'hieb' ? 0.5 : p.swingKind === 'schwung' ? 0.42 : 0.28);
    p.swing = p.swingMax;
    this.onSound('swing', p.x, p.y);
    let hits = 0;
    const cands = this.zombies
      .filter((z) => !z.dead)
      .map((z) => ({ z, d: Math.hypot(z.x - p.x, z.y - p.y) }))
      .filter((c) => c.d < reach + 0.35)
      .sort((a, b) => a.d - b.d);
    for (const { z } of cands) {
      let da = Math.atan2(z.y - p.y, z.x - p.x) - p.angle;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > 0.95) continue;
      if (!this.los(p.x, p.y, z.x, z.y)) continue;
      const fatigueMul = p.fatigue > 85 ? 0.7 : 1;
      this.hitZombie(z, dmg * this.rng.range(0.8, 1.25) * fatigueMul * (1 + this.skill('kampf') * 0.06), w ? 0.35 : 0.6, p.weapon?.id ?? 'faust');
      hits++;
      if (hits >= (w ? 2 : 1)) break;
    }
    if (!hits && this.survivors.hitRay(p.x, p.y, p.angle, reach + 0.35, dmg * (1 + this.skill('kampf') * 0.06), 0.95)) hits++;
    if (!hits && this.hitAnimal(p.x, p.y, p.angle, reach, dmg * (1 + this.skill('kampf') * 0.06), 0.95)) hits++;
    this.noise(p.x, p.y, w?.noise ?? 2);
    if (hits && p.weapon && p.weapon.dur !== undefined && !this.rng.chance(this.skill('kampf') * 0.05)) {
      p.weapon.dur -= 1;
      if (p.weapon.dur <= 0) {
        this.msg(`${ITEMS[p.weapon.id].name} ist zerbrochen!`, 'bad');
        this.onSound('break', p.x, p.y);
        this.removeItem(p.weapon);
      }
      this.onInvChange();
    }
  }

  private shoot(dmg: number, range: number, pellets: number, id = 'pistole') {
    const p = this.player;
    this.stats.shots++;
    this.xp('schiessen', 1);
    for (let k = 0; k < pellets; k++) {
      const a = p.angle + (pellets > 1 ? this.rng.range(-0.2, 0.2) : this.rng.range(-0.04, 0.04));
      const dx = Math.cos(a), dy = Math.sin(a);
      // distance to the first wall
      let wall = range;
      for (let t = 0.3; t < range; t += 0.2) {
        if (this.world.opaque(Math.floor(p.x + dx * t), Math.floor(p.y + dy * t))) { wall = t; break; }
      }
      let best: Zombie | null = null, bt = wall;
      for (const z of this.zombies) {
        if (z.dead) continue;
        const rx = z.x - p.x, ry = z.y - p.y;
        const t = rx * dx + ry * dy;
        if (t < 0 || t > bt) continue;
        const perp = Math.abs(rx * dy - ry * dx);
        if (perp < 0.38) { best = z; bt = t; }
      }
      if (!best && !this.survivors.hitRay(p.x, p.y, a, Math.min(wall, 10), dmg, 0)) this.hitAnimal(p.x, p.y, a, Math.min(wall, 10), dmg, 0.06);
      if (best) {
        this.hitZombie(best, dmg * this.rng.range(0.85, 1.2) * (1 + this.skill('schiessen') * 0.05), 0.25, id === 'bogen' ? 'bogen' : pellets > 1 && bt < 3 ? 'flinte-nah' : pellets > 1 ? 'flinte' : 'pistole');
        // arrows can often be pulled out again
        if (id === 'bogen' && this.rng.chance(0.6)) this.dropAt(Math.floor(best.x), Math.floor(best.y), makeItem('pfeil', 1));
      }
      this.tracers.push({ x0: p.x + dx * 0.5, y0: p.y + dy * 0.5, x1: p.x + dx * bt, y1: p.y + dy * bt, t: 0.06 });
    }
  }
  tracers: { x0: number; y0: number; x1: number; y1: number; t: number }[] = [];

  private hitZombie(z: Zombie, dmg: number, knock: number, weapon: string) {
    const p = this.player;
    const kind = zombieKind(z.look);
    if (kind === 'sturm' && !['pistole', 'flinte', 'flinte-nah', 'bogen', 'granate', 'feuer', 'auto'].includes(weapon)) {
      // riot armour: blows glance off
      dmg *= 0.4;
      if (Math.random() < 0.5) this.onSound('equip', z.x, z.y);
    }
    z.hp -= dmg;
    z.hits = (z.hits ?? 0) + 1;
    const gun = weapon === 'pistole' || weapon.startsWith('flinte') || weapon === 'bogen';
    this.stats.hits++;
    if (!gun && !['feuer', 'hund', 'auto', 'granate'].includes(weapon)) this.xp('kampf', 2);
    const a = Math.atan2(z.y - p.y, z.x - p.x);
    this.move(z, Math.cos(a) * knock, Math.sin(a) * knock, 0.28);
    z.stagger = 0.45;
    z.state = 'chase';
    z.hitT = 0.15;
    this.onSound(z.hp <= 0 ? 'hit' : 'zombiehit', z.x, z.y);
    const gore = settings.gore;
    if (gore !== 'aus') this.onSound('gore', z.x, z.y);
    const heavy = ['axt', 'schaufel', 'schlaeger', 'brechstange', 'flinte-nah', 'granate'].includes(weapon);
    if (gore !== 'aus') {
      this.bloodSpray(z.x, z.y, 30, a, gore === 'extrem' ? (heavy ? 28 : 18) : 8, heavy ? 1.6 : 1.1);
      for (let n = 0; n < (gore === 'extrem' ? 3 : 1); n++) this.addDecal({ x: z.x + Math.cos(a) * (0.3 + n * 0.35) + this.rng.range(-0.15, 0.15), y: z.y + Math.sin(a) * (0.3 + n * 0.35) + this.rng.range(-0.15, 0.15), r: this.rng.range(0.15, 0.32) * (1 - n * 0.2), a, kind: 'blood', seed: this.rng.int(0, 1e6) });
      if (z.hp < z.maxHp * 0.5) z.bleed = true;
      // a heavy blade can take an arm off
      if (z.hp > 0 && !z.armOff && gore === 'extrem' && ['axt', 'machete', 'schaufel'].includes(weapon) && this.rng.chance(0.22)) {
        z.armOff = true;
        const ga = a + this.rng.range(-0.6, 0.6);
        this.particles.push({ x: z.x, y: z.y, z: 30, vx: Math.cos(ga) * 2.2, vy: Math.sin(ga) * 2.2, vz: 70, life: 0, max: 4, kind: 'gib', size: 9, color: '#9a8a7a', rot: 0, vr: this.rng.range(-12, 12) });
        this.bloodSpray(z.x, z.y, 32, ga, 14, 1.3);
        this.onSound('headpop', z.x, z.y);
        this.msg('Arm ab!', 'good');
      }
    }
    if (z.hp <= 0) {
      z.dead = true;
      z.deadT = 0;
      z.fallDir = this.rng.chance(0.5) ? 1 : -1;
      p.kills++;
      this.stats.kills++;
      if (kind === 'aufgedunsen') this.burstBloater(z);
      if (weapon === 'feuer') this.stats.fireKills++;
      else if (gun) { this.stats.gunKills++; this.xp('schiessen', 6); }
      else if (!['hund', 'auto', 'granate'].includes(weapon)) { this.stats.meleeKills++; this.xp('kampf', 6); }
      this.onSound('gurgle', z.x, z.y);
      setTimeout(() => this.onSound('thud', z.x, z.y), 450);
      if (gore === 'extrem') {
        // a heavy blow can take the head off, a close shotgun blast tears the body apart
        const decap = { granate: 0.6, axt: 0.6, 'flinte-nah': 0.75, flinte: 0.3, schaufel: 0.35, schlaeger: 0.25, brechstange: 0.2, pistole: 0.12, messer: 0.05 }[weapon] ?? 0;
        if (this.rng.chance(decap)) {
          z.headless = true;
          z.spurtT = 1.4;
          this.particles.push({
            x: z.x, y: z.y, z: 44, vx: Math.cos(a) * this.rng.range(1.5, 3), vy: Math.sin(a) * this.rng.range(1.5, 3), vz: this.rng.range(60, 110),
            life: 0, max: 3, kind: 'head', size: 7, color: '#8fa07f', rot: 0, vr: this.rng.range(-12, 12), look: z.look,
          });
          this.msg('Kopf ab!', 'good');
          this.stats.decaps++;
          this.onSound('headpop', z.x, z.y);
        }
        if (weapon === 'flinte-nah' || weapon === 'granate' || (heavy && this.rng.chance(0.35))) {
          const n = weapon === 'flinte-nah' ? this.rng.int(4, 7) : this.rng.int(2, 3);
          for (let k = 0; k < n; k++) {
            const ga = a + this.rng.range(-0.8, 0.8), sp = this.rng.range(1.5, 4);
            const bone = this.rng.chance(0.3);
            this.particles.push({
              x: z.x, y: z.y, z: this.rng.range(15, 35), vx: Math.cos(ga) * sp, vy: Math.sin(ga) * sp, vz: this.rng.range(40, 90),
              life: 0, max: 3, kind: bone ? 'bone' : 'gib', size: this.rng.range(3, 6), color: bone ? '#e8e0cc' : this.rng.pick(['#7a1010', '#9a2a2a', '#6b0d0d', '#b04a4a']),
              rot: this.rng.range(0, 6), vr: this.rng.range(-10, 10),
            });
          }
        }
        this.bloodSpray(z.x, z.y, 25, a, 18, 1.6);
      }
      // sometimes a zombie carries something
      if (this.rng.chance(0.18)) {
        const loot = this.rng.pick(['verband', 'wasser', 'chips', 'schokolade', 'naegel', 'mun9', 'apfel', 'messer']);
        const it = makeItem(loot, loot === 'naegel' || loot === 'mun9' ? this.rng.int(2, 6) : 1);
        this.dropAt(Math.floor(z.x), Math.floor(z.y), it);
      }
      // keep the number of corpses bounded
      const dead = this.zombies.filter((q) => q.dead);
      if (dead.length > 90) this.zombies.splice(this.zombies.indexOf(dead[0]), 1);
    }
  }

  private updateWeather(dt: number) {
    if (this.time > this.weatherUntil) {
      const r = this.rng.next();
      const prev = this.weather;
      this.weather = r < 0.36 ? 'klar' : r < 0.58 ? 'wolkig' : r < 0.74 ? 'regen' : r < 0.9 ? 'schnee' : 'nebel';
      // fog belongs to cool mornings and evenings
      if (this.weather === 'nebel' && this.hour > 10 && this.hour < 17) this.weather = 'wolkig';
      this.weatherUntil = this.time + this.rng.range(120, 420);
      if (this.weather !== prev) {
        if (this.weather === 'regen') this.msg('Es fängt an zu regnen. Der Regen übertönt deine Schritte.', 'info');
        else if (this.weather === 'nebel') this.msg('Nebel zieht auf. Du siehst nicht weit – die Zombies auch nicht.', 'info');
        else if (this.weather === 'schnee') this.msg('Es fängt an zu schneien. Im Schnee kommen alle langsamer voran.', 'info');
        else if (prev === 'regen') this.msg('Der Regen hört auf.', 'info');
      }
    }
    const k = Math.min(1, dt * 0.25);
    const want = (w: Weather) => (this.weather === w ? 1 : 0);
    this.rain += (want('regen') - this.rain) * k;
    this.fog += (want('nebel') - this.fog) * k;
    this.snow += (want('schnee') - this.snow) * k * 0.5;
    this.clouds += ((this.weather === 'klar' ? 0 : 1) - this.clouds) * k;
  }

  addDecal(d: Decal) {
    this.decals.push(d);
    if (this.decals.length > 1500) this.decals.splice(0, this.decals.length - 1500);
    this.onDecal(d);
  }

  /** a cone of blood drops flying away from a hit */
  bloodSpray(x: number, y: number, z: number, angle: number, n: number, force = 1) {
    if (settings.gore === 'aus') return;
    for (let k = 0; k < n; k++) {
      const a = angle + this.rng.range(-0.9, 0.9);
      const sp = this.rng.range(0.6, 3) * force;
      this.particles.push({
        x, y, z: z + this.rng.range(-6, 8), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: this.rng.range(10, 70) * force,
        life: 0, max: 2, kind: 'blood', size: this.rng.range(1.2, 3), color: this.rng.chance(0.5) ? '#8a0e0e' : '#a51818', rot: 0, vr: 0,
      });
    }
  }

  private puff(kind0: 'splinter' | 'glass' | 'dust' | 'smoke', x: number, y: number, n: number) {
    const kind = kind0 === 'smoke' ? 'dust' : kind0;
    const color = kind0 === 'smoke' ? '#2e2a28' : kind === 'splinter' ? '#a57d4d' : kind === 'glass' ? '#cfe8f2' : '#b8a888';
    for (let k = 0; k < n; k++) {
      const a = this.rng.range(0, Math.PI * 2), sp = this.rng.range(0.3, 1.6);
      this.particles.push({
        x, y, z: kind === 'dust' ? 2 : this.rng.range(15, 45), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: kind === 'dust' ? this.rng.range(5, 15) : this.rng.range(10, 50),
        life: 0, max: kind === 'dust' ? 0.7 : 1.5, kind, size: kind === 'dust' ? this.rng.range(3, 6) : this.rng.range(1.5, 3.5), color, rot: this.rng.range(0, 6), vr: this.rng.range(-8, 8),
      });
    }
  }

  private updateGore(dt: number) {
    const g = 260; // gravity, world px per second²
    const keep: Particle[] = [];
    for (const q of this.particles) {
      q.life += dt;
      if (q.kind === 'smoke') {
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.size += dt * 6;
        if (q.life < q.max) keep.push(q);
        continue;
      }
      if (q.kind === 'dust') {
        q.x += q.vx * dt * 0.5; q.y += q.vy * dt * 0.5; q.z += q.vz * dt * 0.3; q.size += dt * 5;
        if (q.life < q.max) keep.push(q);
        continue;
      }
      q.vz -= g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      q.rot += q.vr * dt;
      // no flying through walls
      if (this.world.solid(Math.floor(q.x), Math.floor(q.y)) && q.z < 60) { q.vx *= -0.3; q.vy *= -0.3; q.x += q.vx * dt * 2; q.y += q.vy * dt * 2; }
      if (q.z <= 0) {
        if (q.kind === 'blood') {
          this.addDecal({ x: q.x, y: q.y, r: q.size * 0.018 + 0.02, a: Math.atan2(q.vy, q.vx), kind: 'drip', seed: (q.x * 1000) | 0 });
          continue;
        }
        if (q.kind === 'head' || q.kind === 'gib' || q.kind === 'bone') {
          if (Math.abs(q.vz) > 40) { q.vz = -q.vz * 0.3; q.z = 0; q.vx *= 0.5; q.vy *= 0.5; keep.push(q); continue; }
          this.props.push({ x: q.x, y: q.y, kind: q.kind, rot: q.rot, size: q.size, color: q.color, look: q.look ?? 0 });
          if (this.props.length > 80) this.props.shift();
          if (q.kind !== 'bone') this.addDecal({ x: q.x, y: q.y, r: 0.18, a: q.rot, kind: 'blood', seed: (q.y * 1000) | 0 });
          continue;
        }
        continue; // splinters and glass vanish
      }
      if (q.life < q.max) keep.push(q);
    }
    const cap = quality().particles;
    this.particles = keep.length > cap ? keep.slice(keep.length - cap) : keep;
    for (const sb of this.screenBlood) sb.t -= dt;
    this.screenBlood = this.screenBlood.filter((sb) => sb.t > 0);

    // zombies: flash, lunge, bleeding trails, neck fountains
    for (const z of this.zombies) {
      z.hitT = Math.max(0, z.hitT - dt);
      z.lunge = Math.max(0, z.lunge - dt);
      if (settings.gore === 'aus') continue;
      if (z.dead) {
        if (z.spurtT > 0) {
          z.spurtT -= dt;
          if (Math.random() < 0.6) this.bloodSpray(z.x + Math.cos(z.angle + z.fallDir) * 0.4, z.y + Math.sin(z.angle + z.fallDir) * 0.4, 6, z.angle + z.fallDir * 1.5, 1, 0.6);
        }
        continue;
      }
      if (z.bleed && z.state !== 'idle') {
        z.dripT -= dt;
        if (z.dripT <= 0) {
          z.dripT = 0.5 + Math.random() * 0.5;
          this.addDecal({ x: z.x + this.rng.range(-0.15, 0.15), y: z.y + this.rng.range(-0.15, 0.15), r: 0.05, a: 0, kind: 'drip', seed: this.rng.int(0, 1e6) });
        }
      }
    }
    const p = this.player;
    if (p.bleeding && p.moving && settings.gore !== 'aus') {
      p.dripT = (p.dripT ?? 0) - dt;
      if (p.dripT <= 0) {
        p.dripT = 0.4;
        this.addDecal({ x: p.x + this.rng.range(-0.1, 0.1), y: p.y + this.rng.range(-0.1, 0.1), r: 0.05, a: 0, kind: 'drip', seed: this.rng.int(0, 1e6) });
      }
    }
    if (p.running && p.moving && Math.random() < dt * 6) this.puff('dust', p.x, p.y, 1);
  }

  startReload(): boolean {
    const p = this.player;
    if (!p.weapon || p.reloadT > 0) return false;
    const w = ITEMS[p.weapon.id];
    if (w.kind !== 'gun') return false;
    if ((p.weapon.loaded ?? 0) >= w.magazine!) return false;
    if (!this.hasItem(w.ammo!)) return false;
    p.reloadT = (w.id === 'bogen' ? 0.6 : w.magazine! > 2 ? 1.6 : 1.2) * (1 - this.skill('schiessen') * 0.06);
    this.onSound(w.id === 'bogen' ? 'click' : 'reload', p.x, p.y);
    if (w.id !== 'bogen') this.msg('Lade nach …');
    return true;
  }
  private finishReload() {
    const p = this.player;
    if (!p.weapon) return;
    const w = ITEMS[p.weapon.id];
    const need = w.magazine! - (p.weapon.loaded ?? 0);
    const have = this.count(w.ammo!);
    const n = Math.min(need, have);
    this.consume(w.ammo!, n);
    p.weapon.loaded = (p.weapon.loaded ?? 0) + n;
    this.onInvChange();
  }

  // ------------------------------------------------------------------ zombies

  private computeFlow() {
    const w = this.world;
    const R = this.flowR, N = R * 2 + 1;
    const px = Math.floor(this.player.x), py = Math.floor(this.player.y);
    this.flowOx = px - R;
    this.flowOy = py - R;
    const f = this.flow;
    f.fill(-1);
    const q = new Int32Array(N * N);
    let head = 0, tail = 0;
    f[R * N + R] = 0;
    q[tail++] = R * N + R;
    while (head < tail) {
      const c = q[head++];
      const cx = c % N, cy = (c / N) | 0;
      const d = f[c];
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const ni = ny * N + nx;
        if (f[ni] >= 0) continue;
        const wx = nx + this.flowOx, wy = ny + this.flowOy;
        if (!w.inside(wx, wy)) continue;
        if (w.solid(wx, wy) && !w.breakable(w.idx(wx, wy))) continue;
        f[ni] = d + 1;
        q[tail++] = ni;
      }
    }
  }

  private flowAt(x: number, y: number) {
    const N = this.flowR * 2 + 1;
    const fx = x - this.flowOx, fy = y - this.flowOy;
    if (fx < 0 || fy < 0 || fx >= N || fy >= N) return -1;
    return this.flow[fy * N + fx];
  }

  private updateZombies(dt: number) {
    const p = this.player;
    const w = this.world;
    const dark = this.darkness();
    const indoorsB = this.playerBuilding();
    let sight = (13 - dark * 6 + (this.hasLight() && dark > 0.5 ? 2 : 0)) * (1 - this.fog * 0.45) * (1 - this.rain * 0.15);
    if (!p.running) sight *= 0.85 * (1 - this.skill('schleichen') * 0.04);
    const active: Zombie[] = [];
    for (const z of this.zombies) {
      if (z.dead) { z.deadT += dt; continue; }
      const dx = p.x - z.x, dy = p.y - z.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 48) continue; // frozen far away
      active.push(z);
      z.anim += dt;
      z.atkCd -= dt;
      if (z.down && z.down > 0) { z.down -= dt; continue; }
      if (z.stagger > 0) { z.stagger -= dt; continue; }

      // perception
      z.thinkT -= dt;
      if (z.thinkT <= 0) {
        z.thinkT = 0.25 + Math.random() * 0.15;
        const sees = !this.mods.invisible && dist < sight && (indoorsB < 0 || dist < 9) && this.los(z.x, z.y, p.x, p.y);
        if (sees) {
          if (z.state !== 'chase' && zombieKind(z.look) === 'schreier') {
            // a shriek that wakes every dead thing around
            this.onSound('scream', z.x, z.y);
            this.onSound('scream', z.x, z.y);
            for (const q of this.zombies) {
              if (q.dead || q === z || Math.hypot(q.x - z.x, q.y - z.y) > 26) continue;
              if (q.state !== 'chase') { q.state = 'investigate'; q.tx = p.x; q.ty = p.y; }
            }
            z.lunge = 0.3;
            this.msg('Ein Schreier hat dich entdeckt – alle in der Nähe kommen!', 'bad');
          }
          const zk = zombieKind(z.look);
          if (z.state !== 'chase' && KIND_INTRO[zk] && !this.seenKinds.has(zk)) {
            this.seenKinds.add(zk);
            this.msg(KIND_INTRO[zk]!, 'bad');
          } else if (z.state !== 'chase' && dist < 9) {
            this.msg('Ein Zombie hat dich gesehen!', 'warn');
            if (this.time - this.screamAt > 40) { this.screamAt = this.time; this.onSound('scream', z.x, z.y); }
          }
          z.state = 'chase';
          z.lostT = 0;
          z.tx = p.x; z.ty = p.y;
        } else if (z.state === 'chase') {
          z.lostT += 0.3;
          if (z.lostT > 8 && dist > 14) { z.state = 'investigate'; }
        } else if (z.state === 'idle' && Math.random() < 0.03) {
          z.state = 'wander';
          z.tx = z.x + this.rng.range(-5, 5);
          z.ty = z.y + this.rng.range(-5, 5);
        }
      }

      let tx = z.tx, ty = z.ty;
      let spd = z.speed * (1 - this.snow * 0.15) * (this.dayEvent === 'keinehoffnung' ? 1.25 : 1);
      if (z.state === 'chase') {
        const zx = Math.floor(z.x), zy = Math.floor(z.y);
        const here = this.flowAt(zx, zy);
        if (dist < 1.6 || (dist < 7 && this.los(z.x, z.y, p.x, p.y) && here >= 0 && here <= Math.ceil(dist * 1.5) + 1)) {
          tx = p.x; ty = p.y;
        } else if (here > 0) {
          // follow the flow field downhill
          let best = here, bx = 0, by = 0;
          for (let oy = -1; oy <= 1; oy++)
            for (let ox = -1; ox <= 1; ox++) {
              if (!ox && !oy) continue;
              const v = this.flowAt(zx + ox, zy + oy);
              if (v < 0 || v >= best) continue;
              if (ox && oy && (w.solid(zx + ox, zy) || w.solid(zx, zy + oy))) continue;
              best = v; bx = ox; by = oy;
            }
          if (bx || by) {
            const nx = zx + bx, ny = zy + by;
            const ni = w.idx(nx, ny);
            if (w.solid(nx, ny) && w.breakable(ni)) {
              // bang on the door / window / barricade
              const cd = Math.hypot(nx + 0.5 - z.x, ny + 0.5 - z.y);
              if (cd < 1.15) {
                spd = 0;
                z.angle = Math.atan2(ny + 0.5 - z.y, nx + 0.5 - z.x);
                if (z.atkCd <= 0 && FURNITURE.includes(w.obj[ni])) {
                  z.atkCd = 1.1;
                  this.pushedByZombies(z, nx, ny);
                } else if (z.atkCd <= 0) {
                  z.atkCd = 1.4;
                  const wasDoor = w.obj[ni] === O.DOOR && !w.planks.get(ni);
                  const wasWindow = w.obj[ni] === O.WINDOW && !w.planks.get(ni);
                  const broke = w.damage(ni, this.rng.range(4, 9) * (zombieKind(z.look) === 'riese' ? 3.5 : 1));
                  this.onSound(broke && wasWindow ? 'glass' : 'bang', nx + 0.5, ny + 0.5);
                  this.puff(w.planks.get(ni) || w.obj[ni] === O.DOOR ? 'splinter' : 'glass', nx + 0.5, ny + 0.5, broke ? 8 : 2);
                  if (broke && wasWindow) this.puff('glass', nx + 0.5, ny + 0.5, 10);
                  this.noise(nx + 0.5, ny + 0.5, 6);
                  if (Math.hypot(nx - p.x, ny - p.y) < 14) this.shake = Math.max(this.shake, 0.15);
                  if (broke) this.msg(w.obj[ni] === O.WINDOW_BROKEN ? 'Ein Fenster ist zerbrochen!' : 'Etwas ist durchgebrochen!', 'bad');
                  if (broke && wasDoor) {
                    // the door gives way and the zombie crashes down on top of it
                    const a = Math.atan2(ny + 0.5 - z.y, nx + 0.5 - z.x);
                    this.fallenDoors.push({ x: nx + 0.5 + Math.cos(a) * 0.5, y: ny + 0.5 + Math.sin(a) * 0.5, a });
                    if (this.fallenDoors.length > 30) this.fallenDoors.shift();
                    z.x = nx + 0.5 + Math.cos(a) * 0.35; z.y = ny + 0.5 + Math.sin(a) * 0.35;
                    z.angle = a;
                    z.down = 1.7;
                    this.onSound('smash', nx + 0.5, ny + 0.5);
                    setTimeout(() => this.onSound('thud', nx + 0.5, ny + 0.5), 200);
                    this.puff('dust', nx + 0.5, ny + 0.5, 8);
                  }
                }
              }
            }
            tx = nx + 0.5; ty = ny + 0.5;
          } else { tx = z.tx; ty = z.ty; }
        } else {
          tx = z.tx; ty = z.ty;
        }
      } else if (z.state === 'wander') {
        spd *= 0.4;
      } else if (z.state === 'investigate') {
        spd *= 0.8;
      } else {
        spd = 0;
      }

      const ddx = tx - z.x, ddy = ty - z.y;
      const dd = Math.hypot(ddx, ddy);
      if (spd > 0 && dd > 0.08) {
        const ao = w.o(Math.floor(z.x + (ddx / dd) * 0.35), Math.floor(z.y + (ddy / dd) * 0.35));
        if (ao === O.WINDOW_OPEN || ao === O.WINDOW_BROKEN) spd *= 0.3; // clambering over the sill
        z.angle = Math.atan2(ddy, ddx);
        const step = Math.min(dd, spd * dt);
        const ox = z.x, oy = z.y;
        this.move(z, (ddx / dd) * step, (ddy / dd) * step, 0.28);
        if (Math.abs(z.x - ox) + Math.abs(z.y - oy) < step * 0.2 && z.state !== 'chase') {
          z.state = 'idle';
        }
      } else if (z.state === 'wander' || z.state === 'investigate') {
        if (dd <= 0.3) z.state = 'idle';
      }

      // spitters stop at a distance and spit acid
      if (z.state === 'chase' && zombieKind(z.look) === 'spucker' && dist > 2.2 && dist < 7 && z.atkCd <= 0 && this.los(z.x, z.y, p.x, p.y) && !this.mods.invisible) {
        z.atkCd = 2.8;
        z.lunge = 0.3;
        z.angle = Math.atan2(dy, dx);
        this.spits.push({ x: z.x, y: z.y, x0: z.x, y0: z.y, x1: p.x, y1: p.y, t: 0, dur: dist / 7 });
        this.onSound('spit', z.x, z.y);
      }
      // moaning, more often when they are after you
      if (z.state !== 'idle' && Math.random() < dt * (z.state === 'chase' ? 0.25 : 0.06)) this.onSound('groan', z.x, z.y);
      // attack the player
      if (dist < (this.driving ? 1.05 : 0.78) && z.atkCd <= 0 && !this.mods.invisible) {
        z.atkCd = 1.3;
        z.angle = Math.atan2(dy, dx);
        const car = this.driving;
        if (car && (car.hp > 25 || Math.random() > 0.3)) {
          // they claw at the doors and windows
          car.hp = Math.max(0, car.hp - 2.5);
          z.lunge = 0.3;
          this.onSound('bang', z.x, z.y);
          this.shake = Math.max(this.shake, 0.12);
          if (car.hp < 30 && Math.random() < 0.3) this.msg('Die Scheiben geben nach!', 'bad');
        } else {
          this.zombieHits(z);
          if (zombieKind(z.look) === 'brennend' && !this.mods.god) { this.hurt(6, 'Verbrannt'); this.msg('Er setzt dich in Brand!', 'bad'); }
        }
      }
      // never stand inside the player
      if (dist < 0.55 && dist > 0.001) {
        const push = (0.55 - dist) / dist;
        this.move(z, -dx * push, -dy * push, 0.28);
      }
    }
    // separation between zombies
    for (let a = 0; a < active.length; a++)
      for (let b = a + 1; b < active.length; b++) {
        const za = active[a], zb = active[b];
        const dx = zb.x - za.x, dy = zb.y - za.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.3 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (0.55 - d) * 0.5 / d;
        this.move(za, -dx * push, -dy * push, 0.28);
        this.move(zb, dx * push, dy * push, 0.28);
      }
  }

  private zombieHits(z: Zombie) {
    const p = this.player;
    if (this.mods.god) return;
    this.onSound('growl', z.x, z.y);
    this.onSound('hurt', p.x, p.y);
    const r = this.rng.next();
    z.lunge = 0.3;
    if (settings.gore !== 'aus') {
      this.bloodSpray(p.x, p.y, 30, Math.atan2(p.y - z.y, p.x - z.x), settings.gore === 'extrem' ? 8 : 4, 0.8);
      const n = settings.gore === 'extrem' && this.screenBlood.length < 5 ? 1 + this.rng.int(0, 1) : this.screenBlood.length < 2 ? 1 : 0;
      for (let k = 0; k < n; k++) {
        const edge = this.rng.int(0, 3);
        const t = this.rng.next();
        this.screenBlood.push({
          x: edge === 0 ? this.rng.range(0, 0.15) : edge === 1 ? this.rng.range(0.85, 1) : t,
          y: edge === 2 ? this.rng.range(0, 0.15) : edge === 3 ? this.rng.range(0.85, 1) : t,
          r: this.rng.range(0.025, 0.06), t: 2.5, seed: this.rng.int(0, 1e6),
        });
      }
    }
    p.hurtT = 0.35;
    this.shake = Math.max(this.shake, 0.5);
    const arm = this.armor();
    const dmg = this.diff.damage * KIND_STATS[zombieKind(z.look)].dmg * (1 - arm);
    if (arm > 0) this.wearDownArmor(this.rng.range(3, 7));
    if (arm > 0.25 && this.rng.chance(arm * 0.6)) {
      // the teeth slide off the armour
      this.hurt(this.rng.range(1, 3), 'Zombie');
      this.onSound('equip', p.x, p.y);
      if (this.rng.chance(0.3)) this.msg('Deine Rüstung hat den Biss abgefangen!', 'good');
      return;
    }
    if (r < this.diff.bite * (1 - arm)) {
      this.hurt(this.rng.range(12, 18) * dmg, 'Zombiebiss');
      p.bleeding = true;
      this.wound(true);
      this.onSound('bite', p.x, p.y);
      this.stats.bitten++;
      if (!p.infected) { p.infected = true; p.infectedAt = this.time; }
      this.msg('Du wurdest gebissen!', 'bad');
    } else if (r < 0.3) {
      this.hurt(this.rng.range(6, 10) * dmg, 'Zombie');
      p.bleeding = true;
      this.wound(false);
      this.msg('Kratzer! Du blutest.', 'bad');
    } else {
      this.hurt(this.rng.range(3, 7) * dmg, 'Zombie');
      if (this.rng.chance(0.35)) this.wound(false);
    }
    if (settings.gore !== 'aus') this.addDecal({ x: p.x, y: p.y, r: 0.15, a: 0, kind: 'blood', seed: this.rng.int(0, 1e6) });
  }

  // ------------------------------------------------------------------ interaction

  findTarget(): Target | null {
    if (this.driving) return null;
    const p = this.player;
    const w = this.world;
    const fx = p.x + Math.cos(p.angle) * 0.6, fy = p.y + Math.sin(p.angle) * 0.6;
    let best: Target | null = null, bs = Infinity;
    const ptx = Math.floor(p.x), pty = Math.floor(p.y);
    for (let ty = pty - 1; ty <= pty + 1; ty++)
      for (let tx = ptx - 1; tx <= ptx + 1; tx++) {
        if (!w.inside(tx, ty)) continue;
        const i = w.idx(tx, ty);
        const cx = tx + 0.5, cy = ty + 0.5;
        // the tile must be really close to the player
        const nx = Math.max(tx, Math.min(p.x, tx + 1)), ny = Math.max(ty, Math.min(p.y, ty + 1));
        if (Math.hypot(nx - p.x, ny - p.y) > 0.75) continue;
        let t: Target | null = null;
        const o = w.obj[i];
        const c = w.containers.get(i);
        if (c && (o === O.CONTAINER || o === O.CAR || o === O.CORPSE || o === O.SLEIGH || o === O.CRATE || o === O.MILCRATE || o === O.HELIWRECK || o === O.HOCHSITZ)) {
          t = { i, x: tx, y: ty, kind: 'container', label: `${CONTAINER_NAMES[c.type]} durchsuchen` };
          if (o === O.CORPSE && !this.crushed.has(i)) { t.barricade = 'Kopf zertrümmern'; t.alt = 'crush'; }
          if (o === O.CAR && this.carRuns(tx, ty)) { t.label = 'Auto durchsuchen'; t.barricade = 'Einsteigen'; t.alt = 'drive'; }
        } else if (this.piles.has(i)) {
          t = { i, x: tx, y: ty, kind: 'container', label: 'Boden durchsuchen' };
        } else if ((o === O.DOOR || o === O.DOOR_OPEN) && !w.doorBroken(i)) {
          const planks = w.planks.get(i) ?? 0;
          if (w.locked(i)) {
            t = this.playerBuilding() >= 0
              ? { i, x: tx, y: ty, kind: 'door', label: 'Tür aufschließen' }
              : { i, x: tx, y: ty, kind: 'door', label: 'Abgeschlossen', barricade: 'Aufbrechen', alt: 'force' };
          } else t = { i, x: tx, y: ty, kind: 'door', label: planks ? 'Tür ist verbarrikadiert' : o === O.DOOR ? 'Tür öffnen' : 'Tür schließen' };
        } else if (o === O.WINDOW || o === O.WINDOW_OPEN || o === O.WINDOW_BROKEN) {
          const planks = w.planks.get(i) ?? 0;
          t = { i, x: tx, y: ty, kind: 'window', label: planks ? 'Fenster ist verbarrikadiert' : o === O.WINDOW ? 'Fenster öffnen' : 'Durchs Fenster klettern' };
        } else if (o === O.DOOR_OPEN && w.doorBroken(i)) {
          t = { i, x: tx, y: ty, kind: 'window', label: '' };
        } else if (o === O.WELL) {
          t = { i, x: tx, y: ty, kind: 'well', label: 'Aus dem Brunnen trinken' };
        } else if (o === O.BED) {
          t = { i, x: tx, y: ty, kind: 'bed', label: 'Schlafen' };
        } else if (o === O.TABLE) {
          t = { i, x: tx, y: ty, kind: 'furniture', label: 'Tisch' };
        } else if (o === O.PUMP) {
          t = { i, x: tx, y: ty, kind: 'pump', label: this.pumpsUsed.has(i) ? 'Zapfsäule (leer)' : 'Benzin zapfen' };
        } else if (o === O.TREE && this.hasItem('axt')) {
          t = { i, x: tx, y: ty, kind: 'tree', label: 'Baum fällen (Bretter)' };
        }
        if (!t) continue;
        if (!t.alt && (t.kind === 'door' || t.kind === 'window') && (w.planks.get(i) ?? 0) < MAX_PLANKS) {
          if (this.hasItem('hammer') && this.hasItem('bretter') && this.hasItem('naegel', 2)) { t.barricade = 'Verbarrikadieren'; t.alt = 'barricade'; }
        }
        if (!t.alt && FURNITURE.includes(o) && w.bid[i] >= 0) { t.barricade = 'Schieben'; t.alt = 'push'; }
        if (!t.alt && o === O.WINDOW_OPEN && !w.planks.get(i)) { t.barricade = 'Fenster schließen'; t.alt = 'close'; }
        const s = Math.hypot(cx - fx, cy - fy);
        if (s < bs) { bs = s; best = t; }
      }
    // the fishing boat
    if (Math.hypot(this.boat.x - p.x, this.boat.y - p.y) < 2) {
      const bx = Math.floor(this.boat.x), by = Math.floor(this.boat.y);
      best = { i: w.idx(bx, by), x: bx, y: by, kind: 'boat', label: 'Fischerboot reparieren' };
    }
    // someone alive to talk to
    const sv = this.survivors.near(1.8);
    if (sv) return { i: w.idx(Math.floor(sv.x), Math.floor(sv.y)), x: Math.floor(sv.x), y: Math.floor(sv.y), kind: 'survivor', label: `Mit ${sv.name} reden` };
    // the trader
    if (this.trader.near(1.8)) {
      const tx = Math.floor(this.trader.x), ty = Math.floor(this.trader.y);
      best = { i: w.idx(tx, ty), x: tx, y: ty, kind: 'trader', label: 'Mit Mirek handeln' };
    }
    // potatoes
    if (!best) {
      const fx2 = Math.floor(p.x + Math.cos(p.angle) * 0.7), fy2 = Math.floor(p.y + Math.sin(p.angle) * 0.7);
      const crop = this.crops.find((c) => (c.x === fx2 && c.y === fy2) || (c.x === Math.floor(p.x) && c.y === Math.floor(p.y)));
      if (crop) {
        const days = (this.time - crop.at) / 60 / 24;
        best = { i: w.idx(crop.x, crop.y), x: crop.x, y: crop.y, kind: 'crop', label: days >= 2 ? 'Kartoffeln ernten' : `Kartoffeln wachsen (${Math.min(99, Math.round(days * 50))} %)` };
      }
    }
    // the dog
    const dg = this.dog;
    if (dg && !dg.dead && !best && Math.hypot(dg.x - p.x, dg.y - p.y) < 1.6) {
      const dx = Math.floor(dg.x), dy = Math.floor(dg.y);
      const food = DOG_FOOD.some((id) => this.hasItem(id));
      best = { i: w.idx(dx, dy), x: dx, y: dy, kind: 'dog', label: dg.tame ? (food && dg.hp < 50 ? `${dg.name} füttern` : `${dg.name} streicheln`) : food ? 'Hund füttern' : 'Ein streunender Hund' };
    }
    // an animal you killed
    const body = this.nearAnimalBody();
    if (body && !best) {
      const bx = Math.floor(body.x), by = Math.floor(body.y);
      best = { i: w.idx(bx, by), x: bx, y: by, kind: 'animal', label: `${body.kind === 'hirsch' ? 'Hirsch' : 'Hasen'} zerlegen` };
    }
    // a car you parked
    const v = this.nearVehicle(1.5);
    if (v && (!best || Math.hypot(v.x - fx, v.y - fy) < bs)) {
      const vx = Math.floor(v.x), vy = Math.floor(v.y);
      best = { i: w.idx(vx, vy), x: vx, y: vy, kind: 'vehicle', label: v.hp > 0 ? `Einsteigen (Benzin ${Math.round(v.fuel * 100)} %)` : 'Auto mit Motorschaden' };
    }
    return best;
  }

  /** returns the container items list if a loot window should open */
  interact(t: Target): Item[] | null {
    const w = this.world;
    const p = this.player;
    switch (t.kind) {
      case 'container': {
        const c = w.containers.get(t.i);
        if (c && c.type === 'abwurf' && !c.seen) { c.seen = true; this.stats.drops++; }
        return this.openContainer(t.i);
      }
      case 'door': {
        if (w.planks.get(t.i)) { this.msg('Die Tür ist zugenagelt.', 'warn'); return null; }
        if (w.locked(t.i)) {
          if (this.playerBuilding() >= 0) {
            w.unlocked.add(t.i);
            w.modified.add(t.i);
            this.msg('Du schließt die Tür von innen auf.');
            this.onSound('click', t.x + 0.5, t.y + 0.5);
          } else {
            this.msg('Die Tür ist abgeschlossen. Brich sie auf – mit einer Brechstange geht es leiser.', 'warn');
            this.onSound('click', t.x + 0.5, t.y + 0.5);
          }
          return null;
        }
        const o = w.obj[t.i];
        if (o === O.DOOR_OPEN) {
          // not while someone stands in the doorway
          const blocked = [p, ...this.zombies.filter((z) => !z.dead)].some((e) => Math.floor(e.x) === t.x && Math.floor(e.y) === t.y);
          if (blocked) { this.msg('Etwas steht im Weg.', 'warn'); return null; }
          w.set(t.i, O.DOOR);
        } else w.set(t.i, O.DOOR_OPEN);
        this.noise(t.x + 0.5, t.y + 0.5, 3);
        this.onSound('door', t.x + 0.5, t.y + 0.5);
        return null;
      }
      case 'window': {
        if (w.planks.get(t.i)) { this.msg('Das Fenster ist zugenagelt.', 'warn'); return null; }
        const o = w.obj[t.i];
        if (o === O.WINDOW) {
          w.set(t.i, O.WINDOW_OPEN);
          this.puff('dust', t.x + 0.5, t.y + 0.5, 2);
          this.msg('Fenster geöffnet – jetzt kannst du hindurchklettern.');
        } else if (o === O.WINDOW_OPEN || o === O.WINDOW_BROKEN) {
          this.startClimb(t);
          return null;
        }
        this.noise(t.x + 0.5, t.y + 0.5, 2);
        this.onSound('click', t.x + 0.5, t.y + 0.5);
        return null;
      }
      case 'well':
        p.thirst = 0;
        this.onSound('drink', p.x, p.y);
        this.msg('Du trinkst kaltes Brunnenwasser.', 'good');
        return null;
      case 'bed':
        if (!this.home || Math.floor(this.home.x) !== t.x || Math.floor(this.home.y) !== t.y) {
          this.home = { x: t.x + 0.5, y: t.y + 0.5 };
          this.msg('Hier ist jetzt dein Zuhause – es steht auf der Karte.', 'info');
        }
        this.sleep();
        return null;
      case 'furniture':
        this.msg('Ein schwerer Tisch. Du kannst ihn schieben – zum Beispiel vor eine Tür.');
        return null;
      case 'pump': {
        if (this.pumpsUsed.has(t.i)) { this.msg('Die Säule ist leer gepumpt.'); return null; }
        this.busy = {
          t: 0, total: 3, label: 'Pumpe Benzin von Hand …',
          done: () => {
            this.pumpsUsed.add(t.i);
            addItem(p.inv, makeItem('benzin', 2));
            this.msg('2 Benzinkanister gefüllt.', 'good');
            this.onInvChange();
          },
        };
        const pumpJob = this.busy;
        for (let k = 0; k < 4; k++) setTimeout(() => { if (this.busy && this.busy === pumpJob) this.onSound('click', t.x + 0.5, t.y + 0.5); }, k * 700);
        this.noise(t.x + 0.5, t.y + 0.5, 5);
        return null;
      }
      case 'boat': {
        const need: [string, number][] = [['motorteile', 2], ['benzin', 2]];
        const missing = need.filter(([id, n]) => !this.hasItem(id, n)).map(([id, n]) => `${n - this.count(id)}× ${ITEMS[id].name}`);
        if (!this.hasItem('hammer') && !this.hasItem('brechstange')) missing.push('Werkzeug (Hammer oder Brechstange)');
        if (missing.length) { this.msg(`Jureks Fischerboot. Es fehlt noch: ${missing.join(', ')}.`, 'warn'); return null; }
        this.busy = {
          t: 0, total: 9 * (1 - this.skill('zimmern') * 0.05), label: 'Repariere den Bootsmotor …',
          done: () => {
            this.consume('motorteile', 2); this.consume('benzin', 2);
            this.onSound('engine', this.boat.x, this.boat.y);
            this.stats.boat = 1;
            this.win('Der Motor springt an. Mit Jureks Fischerboot fährst du in den Morgennebel – weg von Nadeschda.');
          },
        };
        const boatJob = this.busy;
        for (let k = 0; k < 10; k++) setTimeout(() => { if (this.busy && this.busy === boatJob) this.onSound(k % 3 ? 'hammer' : 'click', this.boat.x, this.boat.y); }, 300 + k * 800);
        this.noise(this.boat.x, this.boat.y, 14);
        return null;
      }
      case 'trader':
        this.onTrade();
        return null;
      case 'survivor': {
        const sv = this.survivors.near(2.2);
        if (sv) this.onTalk(sv.id);
        return null;
      }
      case 'crop': {
        const k = this.crops.findIndex((c) => c.x === t.x && c.y === t.y);
        if (k < 0) return null;
        if ((this.time - this.crops[k].at) / 60 / 24 < 2) { this.msg('Noch nicht reif.'); return null; }
        this.crops.splice(k, 1);
        addItem(p.inv, makeItem('kartoffel', this.rng.int(3, 5)));
        if (this.rng.chance(0.5)) addItem(p.inv, makeItem('saatgut', 1));
        this.stats.harvested = (this.stats.harvested ?? 0) + 1;
        this.xp('zimmern', 4);
        this.onSound('pickup', p.x, p.y);
        this.msg('Geerntet! Brate die Kartoffeln am Feuer.', 'good');
        this.onInvChange();
        return null;
      }
      case 'dog': {
        const dg = this.dog!;
        if (!dg.tame || (dg.hp < 50 && DOG_FOOD.some((id) => this.hasItem(id)))) this.feedDog();
        else { this.msg(`${dg.name} wedelt mit dem Schwanz.`, 'good'); this.onSound('whine', dg.x, dg.y); }
        return null;
      }
      case 'animal': {
        const an = this.nearAnimalBody();
        if (an) this.butcher(an);
        return null;
      }
      case 'vehicle': {
        const v = this.nearVehicle(1.6);
        if (v && v.hp > 0) this.enterVehicle(v);
        else this.msg('Der Motor ist hin.', 'warn');
        return null;
      }
      case 'tree':
        this.busy = {
          t: 0, total: 4.5 * (1 - this.skill('zimmern') * 0.06), label: 'Fälle den Baum …',
          done: () => {
            if (w.obj[t.i] !== O.TREE) return;
            w.set(t.i, O.NONE);
            addItem(p.inv, makeItem('bretter', 2));
            this.xp('zimmern', 6);
            this.onSound('thud', t.x + 0.5, t.y + 0.5);
            this.puff('splinter', t.x + 0.5, t.y + 0.5, 10);
            this.msg('Baum gefällt: 2 Bretter.', 'good');
            this.onInvChange();
          },
        };
        const treeJob = this.busy;
        for (let k = 0; k < 6; k++) setTimeout(() => { if (this.busy && this.busy === treeJob) this.onSound('hammer', t.x + 0.5, t.y + 0.5); }, 200 + k * 650);
        this.noise(t.x + 0.5, t.y + 0.5, 9);
        return null;
    }
  }

  /** the second action of a target: barricade, break open, push or get in */
  altAction(t: Target) {
    if (t.alt === 'home') {
      this.home = { x: t.x + 0.5, y: t.y + 0.5 };
      this.msg('Dein Zuhause ist jetzt auf der Karte markiert.', 'good');
      this.onSound('pickup', t.x + 0.5, t.y + 0.5);
      return;
    }
    if (t.alt === 'crush') { this.crushHead(t); return; }
    if (t.alt === 'drive') this.enterWreck(t);
    else if (t.alt === 'close') {
      const blocked = [this.player, ...this.zombies.filter((z) => !z.dead)].some((e) => Math.floor(e.x) === t.x && Math.floor(e.y) === t.y);
      if (blocked) { this.msg('Etwas steht im Weg.', 'warn'); return; }
      this.world.set(t.i, O.WINDOW);
      this.onSound('click', t.x + 0.5, t.y + 0.5);
      this.noise(t.x + 0.5, t.y + 0.5, 2);
    }
    else if (t.alt === 'barricade') this.barricade(t);
    else if (t.alt === 'force') this.forceDoor(t);
    else if (t.alt === 'push') this.pushFurniture(t);
  }

  private startClimb(t: Target) {
    const w = this.world, p = this.player;
    const cx = t.x + 0.5, cy = t.y + 0.5;
    // which way through: across the wall the window sits in
    const horiz = w.o(t.x - 1, t.y) === O.WALL || w.o(t.x + 1, t.y) === O.WALL;
    let x1 = cx, y1 = cy;
    if (horiz) y1 = cy + (p.y < cy ? 0.95 : -0.95);
    else x1 = cx + (p.x < cx ? 0.95 : -0.95);
    if (this.collides(x1, y1, 0.3, false)) { this.msg('Auf der anderen Seite ist kein Platz.', 'warn'); return; }
    const broken = w.obj[t.i] === O.WINDOW_BROKEN;
    this.climb = { t: 0, dur: broken ? 1.25 : 1.0, x0: p.x, y0: p.y, x1, y1, broken };
    p.angle = Math.atan2(y1 - p.y, x1 - p.x);
    this.busy = null;
    this.noise(cx, cy, 3);
    this.onSound('climb', cx, cy);
  }

  /** break a locked door open: quiet with a crowbar, loud with an axe or your boots */
  forceDoor(t: Target) {
    const w = this.world;
    const tool = this.hasItem('brechstange') ? 'brechstange' : this.hasItem('axt') ? 'axt' : this.hasItem('hammer') ? 'hammer' : null;
    const total = (tool === 'brechstange' ? 2.2 : tool === 'axt' ? 3 : tool === 'hammer' ? 4 : 5.5) * (1 - this.skill('zimmern') * 0.07);
    this.busy = {
      t: 0, total, label: tool === 'brechstange' ? 'Hebele die Tür auf …' : tool ? 'Schlage die Tür ein …' : 'Trete die Tür ein …',
      done: () => {
        if (w.obj[t.i] !== O.DOOR) return;
        this.stats.doorsForced++;
        this.xp('zimmern', 8);
        if (tool === 'brechstange') {
          w.unlocked.add(t.i);
          w.set(t.i, O.DOOR_OPEN);
          this.onSound('door', t.x + 0.5, t.y + 0.5);
          this.msg('Tür aufgehebelt – sie lässt sich wieder schließen.', 'good');
          this.noise(t.x + 0.5, t.y + 0.5, 6);
        } else {
          w.hp.set(t.i, 0);
          w.set(t.i, O.DOOR_OPEN);
          const p = this.player;
          const a = Math.atan2(t.y + 0.5 - p.y, t.x + 0.5 - p.x);
          this.fallenDoors.push({ x: t.x + 0.5 + Math.cos(a) * 0.5, y: t.y + 0.5 + Math.sin(a) * 0.5, a });
          this.onSound('smash', t.x + 0.5, t.y + 0.5);
          this.puff('splinter', t.x + 0.5, t.y + 0.5, 12);
          this.msg('Die Tür kracht nach innen!', 'good');
          this.noise(t.x + 0.5, t.y + 0.5, 15);
        }
      },
    };
    const n = Math.floor(total / 0.7);
    const doorJob = this.busy;
    for (let k = 0; k < n; k++) setTimeout(() => { if (this.busy && this.busy === doorJob) this.onSound(tool === 'brechstange' ? 'click' : 'bang', t.x + 0.5, t.y + 0.5); }, 300 + k * 700);
    this.noise(t.x + 0.5, t.y + 0.5, tool === 'brechstange' ? 4 : 10);
  }

  /** a free floor tile furniture can go on */
  private canPlace(x: number, y: number, bid: number) {
    const w = this.world;
    if (!w.inside(x, y)) return false;
    const j = w.idx(x, y);
    if (w.obj[j] !== O.NONE || w.planks.get(j) || w.bid[j] !== bid || this.piles.has(j)) return false;
    return ![this.player, ...this.zombies.filter((z) => !z.dead)].some((e) => Math.floor(e.x) === x && Math.floor(e.y) === y);
  }

  private moveFurniture(i: number, j: number) {
    const w = this.world;
    const c = w.containers.get(i);
    if (c) { this.openContainer(i); w.containers.delete(i); w.containers.set(j, c); }
    const o = w.obj[i];
    w.set(i, O.NONE);
    w.set(j, o);
    this.shove.delete(i);
  }

  /** push a cupboard, bed or table one step away from you */
  pushFurniture(t: Target) {
    const w = this.world, p = this.player;
    const dx = t.x + 0.5 - p.x, dy = t.y + 0.5 - p.y;
    const sx = Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : 0, sy = sx ? 0 : Math.sign(dy);
    const nx = t.x + sx, ny = t.y + sy;
    const bid = w.bid[t.i];
    if (!this.canPlace(nx, ny, bid)) { this.msg('Dahinter ist kein Platz.', 'warn'); return; }
    this.busy = {
      t: 0, total: 0.8, label: 'Schiebe …',
      done: () => {
        if (!FURNITURE.includes(w.obj[t.i]) || !this.canPlace(nx, ny, bid)) return;
        this.moveFurniture(t.i, w.idx(nx, ny));
        this.noise(t.x + 0.5, t.y + 0.5, 5);
        this.stats.pushed++;
        this.xp('zimmern', 2);
        if (w.blocksEntry(w.idx(nx, ny))) this.msg('Das blockiert den Eingang. Ein einzelner Zombie kommt hier nicht durch.', 'good');
      },
    };
    this.onSound('push', t.x + 0.5, t.y + 0.5);
  }

  /** zombies pile up against furniture in a doorway; only a crowd can shove it aside */
  private pushedByZombies(z: Zombie, x: number, y: number) {
    const w = this.world;
    const i = w.idx(x, y);
    const crowd = this.zombies.filter((q) => !q.dead && Math.hypot(q.x - (x + 0.5), q.y - (y + 0.5)) < 2.3).length;
    this.onSound('bang', x + 0.5, y + 0.5);
    this.puff('dust', x + 0.5, y + 0.5, 2);
    this.noise(x + 0.5, y + 0.5, 6);
    if (crowd < 3) return;
    const prog = (this.shove.get(i) ?? 0) + crowd;
    this.shove.set(i, prog);
    if (Math.hypot(x - this.player.x, y - this.player.y) < 14) this.shake = Math.max(this.shake, 0.2);
    if (prog < 14) return;
    this.shove.delete(i);
    const dx = x + 0.5 - z.x, dy = y + 0.5 - z.y;
    const sx = Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : 0, sy = sx ? 0 : Math.sign(dy);
    if (this.canPlace(x + sx, y + sy, w.bid[i])) this.moveFurniture(i, w.idx(x + sx, y + sy));
    else {
      // nowhere to go: it tips over and breaks
      const c = w.containers.get(i);
      if (c) { for (const it of this.openContainer(i)) this.dropAt(x, y, it); w.containers.delete(i); }
      w.set(i, O.DEBRIS);
    }
    this.onSound('smash', x + 0.5, y + 0.5);
    this.msg('Die Zombies haben die Möbel weggedrückt!', 'bad');
  }

  /** after you die: the body falls, and the dead come to feed */
  private updateDeath(dt: number) {
    this.deathT += dt;
    const p = this.player;
    for (const z of this.zombies) {
      if (z.dead) { z.deadT += dt; continue; }
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d > 10) continue;
      z.anim += dt;
      if (this.deathKind === 'zusammenbruch' && !z.eat && d > 3) continue;
      if (d > 0.75) {
        const a = Math.atan2(p.y - z.y, p.x - z.x);
        z.angle = a;
        this.move(z, Math.cos(a) * z.speed * 0.8 * dt, Math.sin(a) * z.speed * 0.8 * dt, 0.28);
      } else {
        if (!z.eat && this.deathT > 0.4) z.eat = true;
        z.angle = Math.atan2(p.y - z.y, p.x - z.x);
        if (z.eat && Math.random() < dt * 1.8 && settings.gore !== 'aus') {
          this.bloodSpray(p.x, p.y, 8, this.rng.range(0, Math.PI * 2), 4, 0.6);
          if (Math.random() < 0.5) this.onSound('gore', p.x, p.y);
          if (Math.random() < 0.15) this.addDecal({ x: p.x + this.rng.range(-0.4, 0.4), y: p.y + this.rng.range(-0.4, 0.4), r: this.rng.range(0.15, 0.3), a: 0, kind: 'blood', seed: this.rng.int(0, 1e6) });
        }
      }
    }
    this.updateGore(dt);
  }

  openContainer(i: number): Item[] {
    const c = this.world.containers.get(i)!;
    if (!c.items) {
      this.stats.searched++;
      if (c.type === 'schlitten') this.sleighFound = true;
      const x = i % this.world.W, y = Math.floor(i / this.world.W);
      let s = Math.floor(hash2(x, y, this.world.seed) * 1e9);
      const rnd = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      c.items = rollLoot(c.type, rnd, this.diff.loot + (this.luck && rnd() < 0.35 ? 1 : 0) + (this.dayEvent === 'glueck' ? 1 : 0));
    }
    return c.items;
  }

  dropAt(x: number, y: number, it: Item) {
    const w = this.world;
    const i = w.idx(x, y);
    let c = w.containers.get(i);
    if (!c) {
      c = { type: 'kiste', items: [] };
      w.containers.set(i, c);
      this.piles.add(i);
    }
    if (!c.items) c.items = [];
    addItem(c.items, it);
    if (c.type === 'kiste' && w.obj[i] === O.NONE) this.piles.add(i);
  }

  /** remove empty ground piles */
  cleanPile(i: number) {
    const c = this.world.containers.get(i);
    if (this.piles.has(i) && c && c.items && c.items.length === 0) {
      this.piles.delete(i);
      this.world.containers.delete(i);
    }
  }

  barricade(t: Target) {
    const w = this.world;
    if ((w.obj[t.i] === O.DOOR_OPEN && !w.doorBroken(t.i)) || w.obj[t.i] === O.WINDOW_OPEN) {
      const blocked = [this.player, ...this.zombies.filter((z) => !z.dead)].some((e) => Math.floor(e.x) === t.x && Math.floor(e.y) === t.y);
      if (blocked) { this.msg('Etwas steht im Weg.', 'warn'); return; }
    }
    this.busy = {
      t: 0, total: 2.2 * (1 - this.skill('zimmern') * 0.07), label: 'Verbarrikadiere …',
      done: () => {
        if (!this.hasItem('hammer') || !this.hasItem('bretter') || !this.hasItem('naegel', 2)) return;
        if (w.obj[t.i] === O.DOOR_OPEN && !w.doorBroken(t.i)) w.set(t.i, O.DOOR);
        if (w.obj[t.i] === O.WINDOW_OPEN) w.set(t.i, O.WINDOW);
        this.consume('bretter', 1);
        this.consume('naegel', 2);
        w.planks.set(t.i, (w.planks.get(t.i) ?? 0) + 1);
        this.stats.barricades++;
        this.xp('zimmern', 12);
        this.onSound('hammer', t.x + 0.5, t.y + 0.5);
        w.modified.add(t.i);
        w.onChange(t.i);
        this.noise(t.x + 0.5, t.y + 0.5, 12);
        this.msg(`Brett angenagelt (${w.planks.get(t.i)}/${MAX_PLANKS}). Das war laut!`, 'good');
        this.onInvChange();
      },
    };
    this.noise(t.x + 0.5, t.y + 0.5, 12);
    for (let k = 0; k < 4; k++) setTimeout(() => this.onSound('hammer', t.x + 0.5, t.y + 0.5), k * 500);
  }

  private stepSound(x: number, y: number) {
    const w = this.world;
    const ix = Math.floor(x), iy = Math.floor(y);
    if (!w.inside(ix, iy)) return 'step';
    if (w.bid[w.idx(ix, iy)] >= 0) return 'step_holz';
    const t = w.t(ix, iy);
    if (t === T.SHALLOW || t === T.SWAMP) return 'step_wasser';
    if (t === T.GRASS || t === T.FOREST || t === T.FIELD || t === T.SAND) return 'step_gras';
    return 'step';
  }

  private wound(bite: boolean) {
    const p = this.player;
    const ws = (p.wounds ??= []);
    ws.push({ part: bite ? this.rng.pick([1, 2, 0, 5]) : this.rng.int(0, 4), bandaged: false, bite });
    if (ws.length > 8) ws.shift();
  }

  sleep() {
    const p = this.player;
    if (p.fatigue < 30) { this.msg('Du bist nicht müde.', 'info'); return; }
    const near = this.zombies.some((z) => !z.dead && (z.state === 'chase' || Math.hypot(z.x - p.x, z.y - p.y) < 12));
    if (near) { this.msg('Zu gefährlich – Zombies sind in der Nähe!', 'warn'); return; }
    const hours = Math.min(9, p.fatigue / 11);
    this.time += hours * 60;
    p.fatigue = 0;
    p.hunger = Math.min(100, p.hunger + hours * 1.6);
    p.thirst = Math.min(100, p.thirst + hours * 2.2);
    if (!p.bleeding) p.hp = Math.min(100, p.hp + hours * 4);
    if (p.bleeding) this.hurt(hours * 4, 'Blutung im Schlaf');
    if (p.infected && (this.time - p.infectedAt) / 60 > 8) this.hurt(hours * 4.5, 'Infektion');
    this.msg(`Du hast ${hours.toFixed(1).replace('.', ',')} Stunden geschlafen.`, 'good');
    this.onSound('sleep', p.x, p.y);
    this.stats.slept++;
    if (p.wounds) p.wounds = p.wounds.filter((wd) => wd.bite || Math.random() > hours / 8);
    this.save();
  }

  useItem(it: Item) {
    const p = this.player;
    const d = ITEMS[it.id];
    if (it.id === 'panzerplatte') { this.insertPlate(it); return; }
    switch (d.kind) {
      case 'food':
      case 'drink':
        if (d.hunger) p.hunger = Math.max(0, p.hunger - d.hunger);
        if (d.thirst) p.thirst = Math.max(0, Math.min(100, p.thirst - d.thirst));
        this.msg(`${d.name} ${d.kind === 'food' ? 'gegessen' : 'getrunken'}.`, 'good');
        this.onSound(d.kind === 'food' ? 'eat' : 'drink', p.x, p.y);
        if (d.kind === 'food') this.stats.ate++; else this.stats.drank++;
        if (it.id === 'fleisch_roh' && this.rng.chance(0.6)) { this.hurt(8, 'Lebensmittelvergiftung'); p.thirst = Math.min(100, p.thirst + 15); this.msg('Dir wird übel … das war keine gute Idee.', 'bad'); }
        this.consumeOne(it);
        break;
      case 'med':
        if (it.id === 'antibiotika') {
          if (!p.infected) { this.msg('Du hast keine Infektion.'); return; }
          p.infectedAt += 12 * 60;
          this.msg('Das Fieber lässt etwas nach … die Infektion schreitet langsamer voran.', 'good');
          this.onSound('pills', p.x, p.y);
          this.consumeOne(it);
          break;
        }
        if (it.id === 'naehzeug' && p.wounds?.length) {
          const k = p.wounds.findIndex((wd) => !wd.bite);
          if (k >= 0) p.wounds.splice(k, 1);
        }
        if (d.stopsBleeding && p.bleeding) { p.bleeding = false; this.msg('Die Blutung ist gestoppt.', 'good'); }
        else if (d.stopsBleeding && !d.heal) { this.msg('Du blutest gerade nicht.'); return; }
        if (d.stopsBleeding) { for (const wd of p.wounds ?? []) wd.bandaged = true; this.stats.bandaged++; }
        this.xp('medizin', d.stopsBleeding ? 8 : 4);
        this.onSound(d.stopsBleeding ? 'bandage' : 'pills', p.x, p.y);
        if (d.heal) p.hp = Math.min(100, p.hp + d.heal * (1 + this.skill('medizin') * 0.1));
        this.consumeOne(it);
        break;
      case 'melee':
      case 'gun':
        p.weapon = p.weapon === it ? null : it;
        this.onSound('equip', p.x, p.y);
        this.msg(p.weapon ? `${d.name} ausgerüstet.` : 'Waffe weggesteckt.');
        break;
      case 'bag':
        this.wearBag(it);
        return;
      case 'wear':
        this.wear(it);
        return;
      case 'throw':
        this.throwItem(it);
        break;
      case 'ammo':
        if (!this.startReload()) this.msg('Rüste zuerst eine passende Waffe aus.');
        break;
      case 'tool':
        if (it.id === 'funkgeraet') { this.onRadio(); return; }
        if (it.id === 'feuerzeug') { this.useLighter(); return; }
        if (it.id === 'klebeband') {
          const wp = p.weapon;
          if (!wp || ITEMS[wp.id].kind !== 'melee' || wp.dur === undefined) { this.msg('Rüste zuerst eine Nahkampfwaffe aus.', 'warn'); return; }
          const max = ITEMS[wp.id].durability ?? 1;
          if (wp.dur >= max) { this.msg('Die Waffe ist noch in Ordnung.'); return; }
          wp.dur = Math.min(max, wp.dur + max * 0.5);
          this.consumeOne(it);
          this.onSound('bandage', p.x, p.y);
          this.xp('zimmern', 3);
          this.msg(`${ITEMS[wp.id].name} geflickt: ${Math.round((wp.dur / max) * 100)} %`, 'good');
          break;
        }
        if (it.id === 'saatgut') {
          const w = this.world;
          const tx = Math.floor(p.x + Math.cos(p.angle) * 0.9), ty = Math.floor(p.y + Math.sin(p.angle) * 0.9);
          const tt = w.t(tx, ty);
          if ((tt !== T.FIELD && tt !== T.GRASS && tt !== T.DIRT) || w.o(tx, ty) !== O.NONE || w.bid[w.idx(tx, ty)] >= 0 || this.crops.some((c) => c.x === tx && c.y === ty)) {
            this.msg('Hier kannst du nichts pflanzen – such ein Feld oder eine Wiese.', 'warn'); return;
          }
          this.crops.push({ x: tx, y: ty, at: this.time });
          this.consumeOne(it);
          this.onSound('step_gras', p.x, p.y);
          this.msg('Kartoffeln gepflanzt. In zwei Tagen kannst du ernten.', 'good');
          break;
        }
        if (it.id === 'lagerfeuer') {
          const fx = p.x + Math.cos(p.angle) * 0.9, fy = p.y + Math.sin(p.angle) * 0.9;
          if (this.collides(fx, fy, 0.3)) { this.msg('Hier ist kein Platz für ein Feuer.', 'warn'); return; }
          this.campfires.push({ x: fx, y: fy, t: 0, dur: 240 });
          this.consumeOne(it);
          this.onSound('fire', fx, fy);
          this.noise(fx, fy, 6);
          this.msg('Das Feuer brennt. Hier kannst du Fleisch braten.', 'good');
          break;
        }
        if (it.id === 'notiz') { this.onNote(it.note ?? 0); this.notesRead.add(noteIndex(it.note ?? 0)); this.stats.notes = this.notesRead.size; return; }
        if (it.id === 'benzin') {
          const v = this.driving ?? this.nearVehicle(2.2);
          if (!v) {
            // no car: pour it out as a trail while you walk
            this.consumeOne(it);
            this.pouring = { left: 14, t: 0, last: -1 };
            this.onSound('drink', p.x, p.y);
            this.msg('Du schüttest Benzin aus – lauf eine Spur, dann zünde sie mit dem Feuerzeug an.', 'warn');
            this.onInvChange();
            return;
          }
          v.fuel = Math.min(1, v.fuel + 0.5);
          this.consumeOne(it);
          this.onSound('drink', p.x, p.y);
          this.msg(`Getankt: ${Math.round(v.fuel * 100)} %`, 'good');
          break;
        }
        if (it.id === 'geschenk') {
          const r = this.rng;
          const got = r.pick(['lebkuchen', 'schokolade', 'gluehwein', 'erstehilfe', 'mun9', 'machete', 'verband', 'taschenlampe', 'naehzeug', 'axt']);
          this.consumeOne(it);
          addItem(p.inv, makeItem(got, got === 'mun9' ? r.int(6, 14) : 1));
          this.msg(`Ausgepackt: ${ITEMS[got].name}! Frohe Weihnachten.`, 'good');
          this.onSound('pickup', p.x, p.y);
          break;
        }
        this.msg(d.desc ?? d.name);
        break;
      default: {
        const t = this.findTarget();
        if ((it.id === 'bretter' || it.id === 'naegel') && t?.barricade) this.barricade(t);
        else if (d.desc) this.msg(d.desc);
      }
    }
    this.onInvChange();
  }

  private consumeOne(it: Item) {
    it.qty--;
    if (it.qty <= 0) this.removeItem(it);
  }

  drop(it: Item) {
    this.removeItem(it);
    this.dropAt(Math.floor(this.player.x), Math.floor(this.player.y), it);
    this.msg(`${ITEMS[it.id].name} abgelegt.`);
  }

  take(list: Item[], it: Item, i: number) {
    const k = list.indexOf(it);
    if (k < 0) return;
    list.splice(k, 1);
    addItem(this.player.inv, it);
    this.stats.looted++;
    this.onSound('pickup', this.player.x, this.player.y);
    // auto equip the first weapon found
    const d = ITEMS[it.id];
    if (!this.player.weapon && (d.kind === 'melee' || d.kind === 'gun')) {
      this.player.weapon = this.player.inv.find((x) => x.id === it.id) ?? null;
      this.msg(`${d.name} ausgerüstet.`, 'good');
    }
    if (d.kind === 'wear' && d.slot && !this.player.worn?.[d.slot]) this.wear(this.player.inv.find((x) => x.id === it.id) ?? it);
    if (it.id === 'panzerplatte' && this.player.worn?.weste && (this.player.worn.weste.plates?.length ?? 99) < (ITEMS[this.player.worn.weste.id].plates ?? 0)) this.insertPlate(it);
    if (d.kind === 'bag' && (d.capacity ?? 0) > (this.player.bag ? ITEMS[this.player.bag.id].capacity ?? 0 : 0)) {
      this.wearBag(this.player.inv.find((x) => x.id === it.id && x !== this.player.bag) ?? null);
    }
    if (this.weight() > this.capacity()) this.msg('Du trägst zu viel – du wirst langsamer.', 'warn');
    this.cleanPile(i);
    this.onInvChange();
  }

  put(list: Item[], it: Item) {
    this.removeItem(it);
    addItem(list, it);
    this.onInvChange();
  }

  /** status effects shown as little badges */
  moodles(): { icon: string; text: string; level: number }[] {
    const p = this.player;
    const m: { icon: string; text: string; level: number }[] = [];
    const lvl = (v: number) => (v > 90 ? 3 : v > 75 ? 2 : 1);
    if (p.hunger > 55) m.push({ icon: 'hunger', text: p.hunger > 90 ? 'Verhungernd' : p.hunger > 75 ? 'Sehr hungrig' : 'Hungrig', level: lvl(p.hunger) });
    if (p.thirst > 55) m.push({ icon: 'durst', text: p.thirst > 90 ? 'Verdurstend' : p.thirst > 75 ? 'Sehr durstig' : 'Durstig', level: lvl(p.thirst) });
    if (p.fatigue > 60) m.push({ icon: 'schlaf', text: p.fatigue > 85 ? 'Erschöpft' : 'Müde', level: lvl(p.fatigue) });
    if (p.bleeding) m.push({ icon: 'blut', text: 'Blutung – Verband benutzen!', level: 3 });
    if (p.infected && (this.time - p.infectedAt) / 60 > 4) m.push({ icon: 'fieber', text: 'Fieber', level: 3 });
    if (this.weight() > this.capacity()) m.push({ icon: 'gewicht', text: 'Überladen', level: 2 });
    if (p.hp < 30) m.push({ icon: 'verletzt', text: 'Schwer verletzt', level: 3 });
    return m;
  }

  // ------------------------------------------------------------------ save / load

  save() {
    if (this.over) return;
    const w = this.world;
    const p = this.player;
    const tiles: [number, number, number, number][] = [];
    for (const i of w.modified) tiles.push([i, w.obj[i], w.hp.get(i) ?? -1, w.planks.get(i) ?? 0]);
    const containers: [number, string, Item[]][] = [];
    for (const [i, c] of w.containers) if (c.items) containers.push([i, c.type, c.items]);
    const data = {
      v: 1,
      seed: w.seed,
      opts: this.opts,
      weather: [this.weather, this.weatherUntil],
      time: this.time,
      player: { ...p, inv: p.inv, weapon: p.weapon ? p.inv.indexOf(p.weapon) : -1, bag: p.bag ? p.inv.indexOf(p.bag) : -1, worn: Object.fromEntries(Object.entries(p.worn ?? {}).map(([k, it]) => [k, it ? p.inv.indexOf(it) : -1])) },
      zombies: this.zombies.filter((z) => !z.dead).map((z) => [Math.round(z.x * 10) / 10, Math.round(z.y * 10) / 10, Math.round(z.hp), Math.round(z.maxHp), z.look, Math.round(z.speed * 100) / 100]),
      tiles,
      containers,
      piles: [...this.piles],
      unlocked: [...w.unlocked],
      stats: this.stats,
      achieved: [...this.achieved],
      flags: { sleigh: this.sleighFound, notes: [...this.notesRead], luck: this.luck },
      story: this.story.save(),
      vehicles: this.vehicles,
      animals: this.animals.filter((a) => !a.dead || a.meat > 0).map((a) => [a.kind === 'hirsch' ? 1 : 0, Math.round(a.x * 10) / 10, Math.round(a.y * 10) / 10, a.dead ? 1 : 0, a.meat]),
      campfires: this.campfires,
      dog: this.dog,
      crops: this.crops,
      trader: this.trader.save(),
      pumps: [...this.pumpsUsed],
      home: this.home,
      boatSeen: this.boat.seen,
      burned: [...this.burned],
      crushed: [...this.crushed],
      survivors: this.survivors.save(),
      knownPois: [...this.knownPois],
      dayEvent: this.dayEvent,
      fuel: [...this.fuel.keys()],
      explored: packBits(this.explored),
      driving: this.driving ? this.vehicles.indexOf(this.driving) : -1,
    };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* storage blocked or full */ }
  }

  static load(): Game | null {
    let data: any;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      data = JSON.parse(raw);
    } catch { return null; }
    if (!data || data.v !== 1) return null;
    const g = new Game(data.seed, data.opts ?? DEFAULT_OPTIONS);
    const w = g.world;
    g.time = data.time;
    if (data.weather) {
      [g.weather, g.weatherUntil] = data.weather;
      g.rain = g.weather === 'regen' ? 1 : 0;
      g.snow = g.weather === 'schnee' ? 1 : 0;
      g.fog = g.weather === 'nebel' ? 1 : 0;
      g.clouds = g.weather === 'klar' ? 0 : 1;
    }
    const { weapon, bag, worn, ...pp } = data.player;
    Object.assign(g.player, pp);
    g.player.weapon = weapon >= 0 ? g.player.inv[weapon] ?? null : null;
    if (typeof bag === 'number') g.player.bag = bag >= 0 ? g.player.inv[bag] ?? null : null;
    g.player.worn = {};
    if (worn && typeof worn === 'object') for (const [k, n] of Object.entries(worn as Record<string, number>)) { const it = g.player.inv[n]; if (it) g.player.worn[k as WearSlot] = it; }
    else {
      // older saves: wear the biggest bag carried
      let best: Item | null = null;
      for (const it of g.player.inv) if ((ITEMS[it.id]?.capacity ?? 0) > (best ? ITEMS[best.id].capacity ?? 0 : 0)) best = it;
      g.player.bag = best;
    }
    g.player.inv = g.player.inv.filter((it: Item) => ITEMS[it.id]);
    g.zombies = [];
    for (const [x, y, hp, maxHp, look, speed] of data.zombies) {
      g.spawnZombie(x, y);
      const z = g.zombies[g.zombies.length - 1];
      z.hp = hp; z.maxHp = maxHp; z.look = look;
      if (speed) z.speed = speed;
    }
    for (const [i, o, hp, planks] of data.tiles) {
      w.obj[i] = o;
      if (hp >= 0) w.hp.set(i, hp);
      if (planks) w.planks.set(i, planks);
      w.modified.add(i);
    }
    for (const [i, type, items] of data.containers) w.containers.set(i, { type, items });
    for (const i of data.piles) g.piles.add(i);
    for (const i of data.unlocked ?? []) w.unlocked.add(i);
    if (data.stats) g.stats = { ...EMPTY_STATS, ...data.stats };
    for (const a of data.achieved ?? []) g.achieved.add(a);
    g.sleighFound = !!data.flags?.sleigh;
    for (const n of data.flags?.notes ?? []) g.notesRead.add(n);
    g.luck = data.flags?.luck ?? 0;
    if (data.vehicles) g.vehicles = data.vehicles;
    if (data.animals) g.animals = data.animals.map(([k, x, y, dead, meat]: number[]) => ({ kind: k ? 'hirsch' : 'hase', x, y, a: 0, hp: dead ? 0 : k ? 60 : 12, flee: 0, tx: x, ty: y, anim: 0, dead: !!dead, deadT: 9, meat }));
    if (data.campfires) g.campfires = data.campfires;
    if (data.dog !== undefined) g.dog = data.dog;
    if (data.crops) g.crops = data.crops;
    if (data.trader) g.trader.load(data.trader);
    for (const i of data.pumps ?? []) g.pumpsUsed.add(i);
    if (data.home) g.home = data.home;
    g.boat.seen = !!data.boatSeen;
    for (const b of data.burned ?? []) { g.burned.add(b); if (w.buildings[b]) w.buildings[b].ruined = true; }
    for (const c of data.crushed ?? []) g.crushed.add(c);
    if (data.survivors) g.survivors.load(data.survivors);
    for (const k of data.knownPois ?? []) g.knownPois.add(k);
    if (data.dayEvent) g.dayEvent = data.dayEvent;
    for (const f of data.fuel ?? []) g.fuel.set(f, 1);
    if (data.explored) unpackBits(data.explored, g.explored);
    if (data.driving >= 0) g.driving = g.vehicles[data.driving] ?? null;
    if (data.story) g.story.load(data.story);
    else if (!g.hasItem('funkgeraet')) g.player.inv.push(makeItem('funkgeraet')); // older saves: hand out the radio
    // crates dropped from the sky
    for (const d of g.story.drops) { const i = w.idx(Math.floor(d.x), Math.floor(d.y)); if (!w.containers.has(i)) w.containers.set(i, { type: 'abwurf', items: [] }); }
    return g;
  }
}
