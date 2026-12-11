// Graphics quality: what each level draws, a guess for this device, and automatic step-down when the game stutters.

import { settings } from './settings';

export type Level = 'niedrig' | 'mittel' | 'hoch' | 'ultra';
export const LEVELS: Level[] = ['niedrig', 'mittel', 'hoch', 'ultra'];

export interface Quality {
  /** render resolution: fraction of the screen's pixels, and the highest pixel ratio used */
  scale: number;
  dprCap: number;
  /** real shadows that follow the sun */
  castShadows: boolean;
  wind: boolean;
  water: boolean;
  clouds: boolean;
  /** standing grass tufts per tile (0 = none) */
  grass: number;
  /** rain drops on screen at full strength */
  rain: number;
  /** 0 = none, 1 = vignette and colour mood, 2 = also film grain */
  post: number;
  /** most particles at once */
  particles: number;
  /** fine surface noise on the ground */
  textures: boolean;
  /** firelight at night */
  fireLight: boolean;
}

export const QUALITY: Record<Level, Quality> = {
  niedrig: { scale: 0.6, dprCap: 1, castShadows: false, wind: false, water: false, clouds: false, grass: 0, rain: 40, post: 0, particles: 120, textures: false, fireLight: false },
  mittel: { scale: 0.85, dprCap: 1.5, castShadows: false, wind: true, water: true, clouds: true, grass: 0, rain: 110, post: 1, particles: 250, textures: true, fireLight: true },
  hoch: { scale: 1, dprCap: 2, castShadows: true, wind: true, water: true, clouds: true, grass: 1, rain: 200, post: 1, particles: 400, textures: true, fireLight: true },
  ultra: { scale: 1, dprCap: 2.5, castShadows: true, wind: true, water: true, clouds: true, grass: 2, rain: 320, post: 2, particles: 600, textures: true, fireLight: true },
};

export const LEVEL_NAMES: Record<Level, string> = { niedrig: 'Niedrig', mittel: 'Mittel', hoch: 'Hoch', ultra: 'Ultra' };

/** a first guess from the device: phones start lower than computers */
function guess(): Level {
  const mobile = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  if (mobile) return cores <= 4 || mem <= 3 ? 'niedrig' : 'mittel';
  if (cores <= 2 || mem <= 2) return 'mittel';
  return 'hoch';
}

let autoLevel: Level = guess();
let fpsSum = 0;
let fpsFrames = 0;
let fpsTime = 0;
let cooldown = 3;
const listeners: (() => void)[] = [];

/** the level in use right now */
export function currentLevel(): Level {
  return settings.quality === 'auto' ? autoLevel : settings.quality;
}

export function quality(): Quality {
  return QUALITY[currentLevel()];
}

export function onQualityChange(fn: () => void) {
  listeners.push(fn);
}

/** call once per frame; in auto mode it steps down when the game runs slower than 30 frames per second */
export function trackFrame(dt: number) {
  if (settings.quality !== 'auto' || dt <= 0) return;
  cooldown -= dt;
  fpsSum += 1 / dt;
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime < 3) return;
  const fps = fpsSum / fpsFrames;
  fpsSum = 0; fpsFrames = 0; fpsTime = 0;
  if (cooldown > 0) return;
  const k = LEVELS.indexOf(autoLevel);
  if (fps < 30 && k > 0) {
    autoLevel = LEVELS[k - 1];
    cooldown = 5;
    for (const fn of listeners) fn();
  }
}
