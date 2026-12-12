// Player settings (kept in the browser) and the options chosen when starting a new game.

export interface Settings {
  quality: 'auto' | 'niedrig' | 'mittel' | 'hoch' | 'ultra';
  style: '3d' | '2d';
  sound: 'aus' | 'leise' | 'normal' | 'laut';
  music: 'aus' | 'leise' | 'normal';
  zoom: 'nah' | 'normal' | 'weit';
  nights: 'hell' | 'normal' | 'dunkel';
  shake: boolean;
  gore: 'aus' | 'normal' | 'extrem';
  buttons: 'klein' | 'normal' | 'gross';
  leftHanded: boolean;
  hints: boolean;
  fps: boolean;
  intro: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  style: '3d',
  sound: 'normal',
  music: 'normal',
  zoom: 'normal',
  nights: 'normal',
  shake: true,
  gore: 'extrem',
  buttons: 'normal',
  leftHanded: false,
  hints: true,
  fps: false,
  intro: true,
};

export type Difficulty = 'leicht' | 'normal' | 'schwer' | 'albtraum';
export type StartTime = 'morgen' | 'abend' | 'nacht';

export interface GameOptions {
  difficulty: Difficulty;
  start: StartTime;
  dayMinutes: 10 | 20 | 40; // real minutes per in-game day
}

export const DEFAULT_OPTIONS: GameOptions = { difficulty: 'normal', start: 'morgen', dayMinutes: 20 };

/** what each difficulty changes */
export const DIFFICULTY: Record<Difficulty, {
  label: string; desc: string; zombies: number; speed: number; damage: number; bite: number; loot: number;
}> = {
  leicht: { label: 'Leicht', desc: 'Wenige, langsame Zombies. Mehr Beute. Bisse sind selten.', zombies: 0.55, speed: 0.85, damage: 0.6, bite: 0.03, loot: 1 },
  normal: { label: 'Normal', desc: 'So ist das Spiel gedacht.', zombies: 1, speed: 1, damage: 1, bite: 0.06, loot: 0 },
  schwer: { label: 'Schwer', desc: 'Mehr und schnellere Zombies, die härter zuschlagen.', zombies: 1.5, speed: 1.12, damage: 1.3, bite: 0.09, loot: 0 },
  albtraum: { label: 'Albtraum', desc: 'Doppelt so viele Zombies, manche rennen. Wenig Beute.', zombies: 2.1, speed: 1.3, damage: 1.6, bite: 0.12, loot: -1 },
};

export const START_HOURS: Record<StartTime, number> = { morgen: 8, abend: 18, nacht: 22 };

const KEY = 'projekt-hope-settings-v1';

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      // older versions had a simple blood switch
      if (saved.blood === false && !saved.gore) saved.gore = 'aus';
      delete saved.blood;
      return { ...DEFAULT_SETTINGS, ...saved };
    }
  } catch { /* storage blocked */ }
  return { ...DEFAULT_SETTINGS };
}

/** the live settings; change them with setSetting so they are saved and applied */
export const settings: Settings = load();
const listeners: (() => void)[] = [];

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked */ }
  for (const fn of listeners) fn();
}

export function onSettingsChange(fn: () => void) {
  listeners.push(fn);
}

export function resetSettings() {
  Object.assign(settings, DEFAULT_SETTINGS);
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  for (const fn of listeners) fn();
}

/** the hidden mod menu is unlocked per device */
export const MOD_KEY = 'projekt-hope-mod';
export function modsUnlocked() {
  try { return localStorage.getItem(MOD_KEY) === '1'; } catch { return false; }
}
export function setModsUnlocked(on: boolean) {
  try { localStorage.setItem(MOD_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
}
