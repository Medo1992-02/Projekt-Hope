// Your survivor's look: chosen in the menu, kept in the browser, used by both renderers.

export type HairStyle = 'glatze' | 'kurz' | 'lang' | 'muetze';
export type Beard = 'stoppeln' | 'vollbart';

export interface Character {
  name: string;
  skin: string;
  hair: HairStyle;
  hairColor: string;
  beard: Beard;
  shirt: string;
  pants: string;
}

export const SKINS = ['#f0c8a8', '#e2ae8c', '#c88c64', '#a06a44', '#6e4a30'];
export const HAIR_COLORS = ['#1e1a16', '#4a3220', '#7a5230', '#c8a060', '#8a8a86', '#9a3a1a'];
export const SHIRTS = ['#7a8448', '#3e4a5e', '#8a3a32', '#c8c4b8', '#2e3036', '#c87a2a', '#4a6a8a', '#5a3a5a'];
export const PANTS = ['#7c9cc4', '#3e4a5e', '#5a5048', '#2a2c30', '#6a7048'];
export const HAIR_NAMES: Record<HairStyle, string> = { glatze: 'Glatze', kurz: 'Kurz', lang: 'Lang', muetze: 'Mütze' };
export const BEARD_NAMES: Record<Beard, string> = { stoppeln: 'Stoppeln', vollbart: 'Vollbart' };

export const DEFAULT_CHARACTER: Character = {
  name: '', skin: '#e2ae8c', hair: 'glatze', hairColor: '#4a3220', beard: 'stoppeln', shirt: '#7a8448', pants: '#7c9cc4',
};

const KEY = 'projekt-hope-character-v1';

function load(): Character {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_CHARACTER, ...JSON.parse(raw) };
  } catch { /* storage blocked */ }
  return { ...DEFAULT_CHARACTER };
}

/** the live character; change it with setCharacter so it is saved */
export const character: Character = load();

export function setCharacter(c: Partial<Character>) {
  Object.assign(character, c);
  try { localStorage.setItem(KEY, JSON.stringify(character)); } catch { /* storage blocked */ }
}

function shadeHex(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** a small pixel-art portrait of the character, seen from the front */
export function drawPreview(cv: HTMLCanvasElement, c: Character, t = 0) {
  const W = 48, H = 80;
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  const r = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const breathe = Math.round(Math.sin(t * 2) * 0.6);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.ellipse(24, 76, 13, 3, 0, 0, Math.PI * 2); g.fill();
  // legs and shoes
  r(16, 50, 7, 23, c.pants); r(25, 50, 7, 23, c.pants);
  r(16, 50, 2, 23, shadeHex(c.pants, 0.18)); r(30, 50, 2, 23, shadeHex(c.pants, -0.3));
  r(23, 50, 2, 10, shadeHex(c.pants, -0.4));
  r(15, 72, 9, 4, '#2a2622'); r(24, 72, 9, 4, '#2a2622');
  r(16, 49, 16, 2, '#3a2a1a'); r(23, 49, 2, 2, '#b8a060');
  // arms (skin below short sleeves)
  const y0 = 25 + breathe;
  r(8, y0 + 8, 5, 15, c.skin); r(35, y0 + 8, 5, 15, c.skin);
  r(8, y0 + 8, 1, 15, shadeHex(c.skin, 0.2)); r(39, y0 + 8, 1, 15, shadeHex(c.skin, -0.3));
  r(8, y0 + 22, 5, 4, shadeHex(c.skin, -0.1)); r(35, y0 + 22, 5, 4, shadeHex(c.skin, -0.1));
  // torso
  r(12, y0, 24, 25 - breathe, c.shirt);
  r(8, y0 + 1, 6, 8, c.shirt); r(34, y0 + 1, 6, 8, c.shirt);
  r(12, y0, 3, 25 - breathe, shadeHex(c.shirt, 0.15)); r(33, y0, 3, 25 - breathe, shadeHex(c.shirt, -0.3));
  r(17, y0 + 10, 14, 1, shadeHex(c.shirt, -0.15)); r(19, y0 + 16, 10, 1, shadeHex(c.shirt, -0.15));
  // neck and collar
  r(20, y0 - 4, 8, 5, shadeHex(c.skin, -0.15));
  r(19, y0, 10, 2, shadeHex(c.shirt, -0.35));
  // head
  const hy = 6 + breathe;
  r(16, hy, 16, 17, c.skin);
  r(15, hy + 3, 1, 11, c.skin); r(32, hy + 3, 1, 11, c.skin);
  r(16, hy, 2, 17, shadeHex(c.skin, 0.15)); r(30, hy, 2, 17, shadeHex(c.skin, -0.22));
  r(14, hy + 7, 2, 5, shadeHex(c.skin, -0.1)); r(32, hy + 7, 2, 5, shadeHex(c.skin, -0.25));
  // eyes, brows, nose, mouth
  r(19, hy + 8, 3, 2, '#f4f0e8'); r(26, hy + 8, 3, 2, '#f4f0e8');
  r(20, hy + 8, 2, 2, '#3a2818'); r(27, hy + 8, 2, 2, '#3a2818');
  const brow = c.hair === 'glatze' || c.hair === 'muetze' ? shadeHex(c.hairColor, 0.1) : c.hairColor;
  r(18, hy + 6, 5, 1, brow); r(25, hy + 6, 5, 1, brow);
  r(23, hy + 10, 2, 3, shadeHex(c.skin, -0.2));
  r(21, hy + 14, 6, 1, shadeHex(c.skin, -0.4));
  // beard
  if (c.beard === 'vollbart') {
    r(16, hy + 12, 16, 6, c.hairColor); r(18, hy + 17, 12, 2, c.hairColor); r(21, hy + 14, 6, 1, shadeHex(c.hairColor, -0.5));
    r(20, hy + 12, 8, 1, c.hairColor);
  } else {
    g.fillStyle = 'rgba(40,30,25,0.28)'; g.fillRect(16, hy + 12, 16, 5);
  }
  // hair or hat
  if (c.hair === 'kurz') { r(15, hy - 2, 18, 5, c.hairColor); r(15, hy + 3, 2, 4, c.hairColor); r(31, hy + 3, 2, 4, c.hairColor); }
  else if (c.hair === 'lang') { r(14, hy - 2, 20, 6, c.hairColor); r(13, hy + 3, 4, 19, c.hairColor); r(31, hy + 3, 4, 19, c.hairColor); }
  else if (c.hair === 'muetze') { r(14, hy - 3, 20, 7, c.hairColor); r(14, hy + 3, 20, 2, shadeHex(c.hairColor, -0.3)); r(22, hy - 5, 4, 2, c.hairColor); }
  else { g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(18, hy + 1, 6, 2); }
}
