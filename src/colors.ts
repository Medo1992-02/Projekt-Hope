// Colours of the island shared by the 2D and the 3D view, the water depth and the minimap.

import { World, T, O, B } from './world';

/** how far every water tile is from land (for darker deep water) */
export function waterDepth(w: World) {
  const d = new Uint8Array(w.W * w.H).fill(255);
  const q: number[] = [];
  for (let i = 0; i < w.W * w.H; i++) {
    const t = w.terrain[i];
    if (t !== T.DEEP && t !== T.SHALLOW) { d[i] = 0; q.push(i); }
  }
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    if (d[i] >= 12) continue;
    const x = i % w.W, y = Math.floor(i / w.W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!w.inside(nx, ny)) continue;
      const ni = w.idx(nx, ny);
      if (d[ni] > d[i] + 1) { d[ni] = d[i] + 1; q.push(ni); }
    }
  }
  return d;
}

/** base colour of the ground, or null for man-made floors */
export function groundColor(w: World, depth: Uint8Array | null, x: number, y: number): string | null {
  if (!w.inside(x, y)) return '#1d5272';
  const i = w.idx(x, y);
  const t = w.terrain[i], b = w.biome[i];
  switch (t) {
    case T.DEEP:
    case T.SHALLOW: {
      // lighter near the shore, dark blue far out
      const d = Math.min(10, depth ? depth[i] : 5);
      const lerp = (a: number, c: number) => Math.round(a + (c - a) * (d / 10));
      return '#' + [lerp(0x46, 0x12), lerp(0x9a, 0x3c), lerp(0xb0, 0x5a)].map((v) => v.toString(16).padStart(2, '0')).join('');
    }
    case T.SAND: return '#d8c68f';
    case T.SWAMP: return '#3f4a2c';
    case T.ROCK: return '#8b877d';
    case T.DIRT: return '#8b6d47';
    case T.FIELD: return '#6e5534';
    case T.GRASS: return ['#5b8a3e', '#4f7c36', '#6a9845', '#53704a', '#4e5c36', '#6d7a4a', '#9c9655', '#6e7a58', '#6a9040'][b];
    case T.FOREST: return b === B.TAIGA ? '#3d5638' : b === B.BIRKENWALD ? '#557f3a' : b === B.STEPPE ? '#6b7a3a' : '#44672f';
    default: return null;
  }
}

/** colour of any ground tile, man-made floors included */
export function anyGroundColor(w: World, depth: Uint8Array | null, x: number, y: number): string {
  const c = groundColor(w, depth, x, y);
  if (c) return c;
  switch (w.t(x, y)) {
    case T.ROAD: return '#4c4e53';
    case T.COBBLE: return '#857c70';
    case T.WOOD: return '#8d6a45';
    case T.TILE: return '#b4ad9f';
    default: return '#5b8a3e';
  }
}

export function buildMinimap(w: World, depth: Uint8Array | null) {
  const c = document.createElement('canvas');
  c.width = w.W;
  c.height = w.H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w.W, w.H);
  for (let i = 0; i < w.W * w.H; i++) {
    const gc = anyGroundColor(w, depth, i % w.W, Math.floor(i / w.W));
    let r = parseInt(gc.slice(1, 3), 16), gg = parseInt(gc.slice(3, 5), 16), b = parseInt(gc.slice(5, 7), 16);
    const o = w.obj[i];
    if (w.bid[i] >= 0) {
      const n = parseInt(w.buildings[w.bid[i]].roof.slice(1), 16);
      r = n >> 16; gg = (n >> 8) & 255; b = n & 255;
    } else if (o === O.TREE) { r = Math.round(r * 0.6); gg = Math.round(gg * 0.7); b = Math.round(b * 0.6); }
    else if (o === O.ROCK) { r = 150; gg = 146; b = 138; }
    else if (o === O.FLOWERS && w.biome[i] === B.STEPPE) { r = 210; gg = 180; b = 60; }
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = gg;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
