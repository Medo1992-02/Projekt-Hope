// Pixel-art icons for items, the HUD and the buttons, painted on a 24×24 grid and given a dark outline,
// so they all share one look. Each icon is drawn once and cached as an image URL.

type Painter = (p: Pix) => void;

/** a tiny pixel canvas with a few drawing helpers */
class Pix {
  readonly n = 24;
  private px: (string | null)[] = new Array(24 * 24).fill(null);
  set(x: number, y: number, c: string) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.n && y < this.n) this.px[y * this.n + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: string) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  disc(cx: number, cy: number, r: number, c: string, sy = 1) {
    for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) if ((x * x) / (r * r) + (y * y) / (r * r * sy * sy) <= 1.02) this.set(cx + x, cy + y, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: string, w = 1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
      for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) this.set(x + a - (w >> 1), y + b - (w >> 1), c);
    }
  }
  poly(pts: number[][], c: string) {
    // fill a polygon by testing pixel centres
    for (let y = 0; y < this.n; y++)
      for (let x = 0; x < this.n; x++) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if ((yi > y + 0.5) !== (yj > y + 0.5) && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.set(x, y, c);
      }
  }
  /** a dark outline around everything that was drawn */
  outline(c = '#14100c') {
    const out: [number, number][] = [];
    for (let y = 0; y < this.n; y++)
      for (let x = 0; x < this.n; x++) {
        if (this.px[y * this.n + x]) continue;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const xx = x + dx, yy = y + dy;
          return xx >= 0 && yy >= 0 && xx < this.n && yy < this.n && this.px[yy * this.n + xx] && this.px[yy * this.n + xx] !== c;
        });
        if (near) out.push([x, y]);
      }
    for (const [x, y] of out) this.px[y * this.n + x] = c;
  }
  url() {
    const c = document.createElement('canvas');
    c.width = c.height = this.n;
    const g = c.getContext('2d')!;
    for (let i = 0; i < this.px.length; i++) {
      const col = this.px[i];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(i % this.n, Math.floor(i / this.n), 1, 1);
    }
    return c.toDataURL();
  }
}

const P: Record<string, Painter> = {
  // ---- food and drink
  brot: (p) => { p.disc(12, 13, 8, '#b5793a', 0.65); p.disc(12, 11, 7, '#d69a52', 0.55); for (const x of [8, 12, 16]) p.line(x - 1, 9, x + 1, 13, '#8a5626'); p.rect(6, 15, 12, 2, '#8a5626'); },
  konserve: (p) => { p.rect(7, 6, 10, 13, '#a8aeb4'); p.rect(7, 9, 10, 7, '#c0392b'); p.rect(9, 11, 6, 3, '#f2e0b0'); p.disc(12, 6, 5, '#cfd4d8', 0.35); p.rect(7, 18, 10, 1, '#7a8086'); },
  apfel: (p) => { p.disc(12, 14, 7, '#c0302a'); p.disc(10, 12, 3, '#e05a4a'); p.line(12, 7, 13, 4, '#5a3a1a', 1); p.disc(15, 5, 2, '#4a9a3a', 0.6); },
  chips: (p) => { p.poly([[6, 5], [18, 5], [19, 20], [5, 20]], '#e8c030'); p.rect(5, 9, 15, 4, '#c0392b'); p.disc(12, 16, 2, '#f8e8a0'); p.rect(6, 4, 12, 2, '#b8961c'); },
  wurst: (p) => { p.line(5, 16, 18, 7, '#8a3a2a', 5); p.line(6, 15, 17, 8, '#b05040', 2); p.set(4, 18, '#d8c090'); p.set(20, 5, '#d8c090'); },
  piroggen: (p) => { p.disc(12, 14, 8, '#ecd8a8', 0.6); p.rect(4, 14, 17, 3, '#ecd8a8'); for (let x = 5; x < 20; x += 2) p.set(x, 11 - Math.round(Math.sin((x - 4) / 5) * 0), '#c8a870'); p.line(5, 12, 19, 12, '#c8a870'); },
  gurken: (p) => { p.rect(7, 6, 10, 14, '#b8d8c8'); p.rect(7, 4, 10, 3, '#c0a040'); p.disc(10, 12, 2, '#4a8a2a', 2); p.disc(14, 13, 2, '#3a7a20', 2); p.rect(7, 19, 10, 1, '#88a898'); },
  schokolade: (p) => { p.rect(5, 6, 14, 13, '#5a3418'); for (let y = 6; y < 19; y += 4) p.line(5, y, 18, y, '#3a200c'); p.line(12, 6, 12, 18, '#3a200c'); p.poly([[5, 13], [19, 9], [19, 19], [5, 19]], '#c0392b'); p.rect(8, 15, 7, 2, '#f2e0b0'); },
  wasser: (p) => { p.rect(9, 3, 6, 3, '#2a5a9a'); p.rect(10, 6, 4, 2, '#a8d8f0'); p.poly([[7, 8], [17, 8], [17, 20], [7, 20]], '#7ac0e8'); p.rect(7, 12, 10, 4, '#2a7ac0'); p.rect(8, 9, 2, 10, '#d8f0ff'); },
  saft: (p) => { p.rect(6, 7, 12, 13, '#e88a2a'); p.rect(6, 7, 12, 3, '#f8c060'); p.disc(12, 14, 3, '#c0302a'); p.line(14, 7, 17, 2, '#f0f0f0', 1); },
  kwas: (p) => { p.rect(10, 3, 4, 5, '#3a2a1a'); p.poly([[8, 8], [16, 8], [17, 20], [7, 20]], '#6a3a1a'); p.rect(8, 12, 8, 4, '#e8d8a0'); p.rect(9, 9, 1, 10, '#9a6a3a'); },
  // ---- medicine
  verband: (p) => { p.disc(11, 12, 7, '#f2f2ee'); p.disc(11, 12, 3, '#c8c8c0'); p.disc(11, 12, 1, '#8a8a80'); p.rect(15, 15, 6, 4, '#f2f2ee'); p.line(6, 9, 16, 9, '#dcdcd4'); },
  schmerzmittel: (p) => { p.rect(7, 4, 10, 4, '#f4f4f4'); p.rect(7, 8, 10, 12, '#e88a2a'); p.rect(9, 11, 6, 5, '#f4f4f4'); p.rect(11, 12, 2, 3, '#c0392b'); p.rect(10, 13, 4, 1, '#c0392b'); },
  erstehilfe: (p) => { p.rect(4, 7, 16, 12, '#c0302a'); p.rect(9, 4, 6, 3, '#7a1a1a'); p.rect(10, 9, 4, 8, '#f4f4f4'); p.rect(8, 11, 8, 4, '#f4f4f4'); },
  // ---- weapons
  messer: (p) => { p.poly([[4, 20], [14, 10], [17, 9], [16, 12], [6, 21]], '#c8ccd0'); p.line(5, 19, 14, 10, '#f0f2f4'); p.line(15, 9, 20, 4, '#5a3a1a', 3); },
  schlaeger: (p) => { p.line(4, 20, 18, 6, '#a06a38', 3); p.line(13, 11, 19, 5, '#b87a40', 5); p.line(4, 20, 7, 17, '#2a2a2a', 3); for (const [x, y] of [[15, 6], [19, 9], [17, 4], [20, 7]]) p.set(x, y, '#d8dce0'); },
  brechstange: (p) => { p.line(5, 20, 17, 5, '#c0302a', 2); p.line(17, 5, 20, 5, '#c0302a', 2); p.line(20, 5, 20, 8, '#c0302a', 2); p.line(5, 20, 3, 20, '#c0302a', 2); },
  axt: (p) => { p.line(5, 20, 16, 6, '#8a5a2a', 2); p.poly([[13, 4], [20, 6], [21, 12], [16, 10]], '#b8bec4'); p.line(20, 6, 21, 12, '#eef0f2'); },
  schaufel: (p) => { p.line(5, 19, 15, 9, '#8a5a2a', 2); p.poly([[14, 6], [19, 4], [21, 9], [17, 13]], '#9aa0a6'); p.rect(3, 19, 4, 2, '#2a2a2a'); },
  hammer: (p) => { p.line(6, 20, 14, 9, '#8a5a2a', 2); p.rect(10, 4, 10, 5, '#6a6e72'); p.rect(19, 5, 2, 3, '#8a8e92'); },
  pistole: (p) => { p.rect(4, 7, 16, 5, '#3a3e44'); p.rect(4, 7, 16, 1, '#6a6e74'); p.poly([[11, 11], [17, 11], [15, 20], [10, 20]], '#2a2c30'); p.rect(9, 12, 3, 3, '#2a2c30'); p.set(19, 8, '#1a1a1a'); },
  flinte: (p) => { p.line(2, 14, 18, 6, '#4a4e54', 2); p.line(14, 9, 22, 13, '#8a5a2a', 3); p.line(11, 10, 13, 13, '#2a2c30', 2); },
  mun9: (p) => { for (const x of [6, 11, 16]) { p.rect(x, 9, 3, 10, '#c9a227'); p.disc(x + 1, 8, 1, '#a87a3a'); p.rect(x, 17, 3, 2, '#8a6a1a'); } },
  schrot: (p) => { for (const x of [6, 13]) { p.rect(x, 6, 5, 11, '#c0302a'); p.rect(x, 17, 5, 3, '#c9a227'); p.rect(x + 1, 7, 1, 9, '#e05a4a'); } },
  // ---- materials and gear
  bretter: (p) => { for (const [y, c] of [[7, '#c8945a'], [12, '#b5824a'], [17, '#c8945a']] as const) { p.rect(3, y, 18, 4, c); p.set(5, y + 1, '#6a4a2a'); p.set(18, y + 2, '#6a4a2a'); } },
  naegel: (p) => { for (const [x, y] of [[6, 5], [12, 7], [17, 4]]) { p.rect(x - 1, y, 4, 2, '#9aa0a6'); p.line(x + 1, y + 2, x + 1, y + 13, '#b8bec4'); } },
  rucksack: (p) => { p.disc(12, 13, 8, '#4a6a3a', 1.1); p.rect(7, 13, 10, 6, '#3a5a2a'); p.rect(9, 15, 6, 3, '#5a7a4a'); p.line(9, 4, 15, 4, '#2a3a1a', 2); },
  sporttasche: (p) => { p.disc(12, 14, 9, '#2a4a8a', 0.55); p.rect(4, 13, 17, 5, '#2a4a8a'); p.line(7, 9, 17, 9, '#1a2a4a', 2); p.line(4, 15, 20, 15, '#e8e8e8'); },
  plastiktuete: (p) => { p.poly([[5, 9], [19, 9], [18, 21], [6, 21]], '#e8e8e0'); p.line(8, 9, 9, 4, '#d0d0c8', 2); p.line(16, 9, 15, 4, '#d0d0c8', 2); p.rect(9, 13, 6, 4, '#c0392b'); p.line(7, 11, 7, 19, '#ffffff'); },
  wanderrucksack: (p) => { p.disc(12, 12, 8, '#b8561e', 1.3); p.rect(6, 14, 12, 7, '#9a4414'); p.rect(8, 16, 8, 4, '#d87a3a'); p.rect(7, 2, 10, 4, '#3a5a8a'); p.line(6, 10, 18, 10, '#5a2a0a'); },
  machete: (p) => { p.poly([[4, 19], [16, 5], [20, 3], [19, 7], [7, 21]], '#c8ccd0'); p.line(5, 19, 17, 5, '#eef0f4'); p.line(3, 21, 6, 18, '#222222', 3); },
  pfanne: (p) => { p.disc(10, 12, 7, '#3a3a40'); p.disc(10, 12, 5, '#56565e'); p.disc(8, 10, 1, '#8a8a92'); p.line(16, 15, 22, 21, '#2a2a2e', 2); },
  energieriegel: (p) => { p.poly([[3, 14], [17, 6], [21, 10], [7, 18]], '#e8b84a'); p.line(6, 15, 18, 8, '#c08a2a'); p.rect(9, 11, 4, 3, '#7a4a20'); },
  antibiotika: (p) => { p.rect(6, 4, 12, 4, '#f4f4f4'); p.rect(6, 8, 12, 12, '#3a7ac0'); p.rect(8, 11, 8, 5, '#f4f4f4'); p.rect(9, 12, 3, 3, '#c03030'); p.rect(12, 12, 3, 3, '#f0d040'); },
  naehzeug: (p) => { p.disc(10, 13, 6, '#c0392b', 0.8); p.line(5, 12, 15, 12, '#8a2018'); p.line(15, 19, 21, 4, '#d0d4d8'); p.set(21, 4, '#14100c'); p.line(14, 10, 18, 16, '#f0e0b0'); },
  stoff: (p) => { p.poly([[4, 8], [18, 5], [20, 17], [6, 20]], '#c8b890'); p.line(6, 11, 18, 9, '#a89870'); p.line(7, 15, 19, 13, '#a89870'); p.poly([[14, 16], [20, 17], [17, 21]], '#b8a880'); },
  wodka: (p) => { p.rect(9, 2, 6, 4, '#c8c8c0'); p.rect(10, 6, 4, 3, '#e8f0f4'); p.rect(7, 9, 10, 13, '#e8f0f4'); p.rect(8, 13, 8, 5, '#c0392b'); p.line(8, 10, 8, 20, '#ffffff'); },
  molotow: (p) => { p.rect(7, 10, 10, 12, '#7a9a5a'); p.rect(9, 6, 6, 4, '#7a9a5a'); p.rect(10, 3, 4, 4, '#e8dcc0'); p.disc(12, 2, 2, '#ff8a20'); p.set(12, 0, '#ffd040'); p.rect(8, 12, 8, 4, '#c87a2a'); },
  wecker: (p) => { p.disc(12, 13, 8, '#c0392b'); p.disc(12, 13, 6, '#f4f0e8'); p.line(12, 13, 12, 9, '#14100c'); p.line(12, 13, 15, 14, '#14100c'); p.disc(6, 5, 3, '#d8b040'); p.disc(18, 5, 3, '#d8b040'); p.line(7, 20, 5, 22, '#14100c'); p.line(17, 20, 19, 22, '#14100c'); },
  nagelschlaeger: (p) => { p.line(5, 20, 17, 6, '#a8743a', 3); p.line(4, 21, 8, 17, '#3a2a1a', 3); for (const [x, y] of [[13, 7], [16, 10], [14, 4], [18, 8], [11, 10]]) { p.line(x, y, x + 2, y - 2, '#c8ccd0'); } },
  speer: (p) => { p.line(4, 21, 17, 8, '#9a6a3a', 2); p.poly([[16, 7], [21, 2], [19, 9]], '#d0d4d8'); p.line(15, 9, 17, 11, '#c8b890', 2); },
  fleisch_roh: (p) => { p.disc(11, 12, 8, '#c84a4a', 0.75); p.disc(9, 11, 4, '#e07a7a', 0.7); p.line(5, 14, 17, 9, '#f0d0c8'); p.disc(18, 15, 2, '#f0ece0'); },
  fleisch: (p) => { p.disc(10, 12, 7, '#8a4a1a', 0.8); p.disc(8, 10, 3, '#b86a2a', 0.7); p.line(15, 15, 21, 20, '#f0ece0', 2); p.disc(21, 20, 2, '#f0ece0'); },
  saatgut: (p) => { p.poly([[6, 10], [18, 10], [17, 21], [7, 21]], '#a8865a'); p.rect(6, 9, 12, 2, '#8a6a42'); p.disc(12, 7, 3, '#3a9a3a'); p.line(12, 9, 12, 4, '#2a7a2a'); p.disc(9, 15, 1, '#c8a060'); p.disc(14, 17, 1, '#c8a060'); },
  kartoffel: (p) => { p.disc(9, 13, 5, '#b8945a', 0.8); p.disc(15, 12, 5, '#c8a468', 0.8); p.set(8, 12, '#8a6a3a'); p.set(15, 11, '#8a6a3a'); p.set(16, 14, '#8a6a3a'); },
  bratkartoffeln: (p) => { p.disc(12, 15, 9, '#e8e4dc', 0.45); for (const [x, y] of [[8, 13], [12, 12], [16, 13], [10, 15], [14, 15]]) p.disc(x, y, 2, '#d89a3a'); },
  lagerfeuer: (p) => { p.line(4, 20, 20, 15, '#6a4020', 3); p.line(4, 15, 20, 20, '#7a4a28', 3); p.poly([[12, 3], [17, 14], [12, 17], [7, 14]], '#ff8a20'); p.poly([[12, 8], [15, 14], [12, 16], [9, 14]], '#ffd040'); },
  hirsch: (p) => { p.rect(6, 10, 12, 6, '#8a5a32'); p.rect(16, 6, 4, 6, '#8a5a32'); p.line(17, 6, 15, 2, '#5a3a1a'); p.line(19, 6, 21, 2, '#5a3a1a'); for (const x of [7, 9, 15, 17]) p.line(x, 16, x, 21, '#6a4020'); },
  bogen: (p) => { for (let k = 0; k <= 16; k++) { const a = -1.2 + (k / 16) * 2.4; p.set(6 + Math.cos(a) * 9, 12 + Math.sin(a) * 9, '#8a5a2a'); p.set(7 + Math.cos(a) * 9, 12 + Math.sin(a) * 9, '#6a4020'); } p.line(9, 3, 9, 21, '#e8e4d8'); p.line(9, 12, 21, 12, '#c8b890'); p.poly([[20, 10], [23, 12], [20, 14]], '#c8ccd0'); },
  pfeil: (p) => { p.line(3, 21, 18, 6, '#a8743a', 2); p.poly([[17, 4], [21, 3], [20, 7]], '#c8ccd0'); p.line(3, 21, 6, 21, '#e8e4d8'); p.line(3, 21, 3, 18, '#e8e4d8'); },
  hund: (p) => { p.rect(6, 10, 11, 6, '#8a6a42'); p.rect(15, 6, 6, 6, '#8a6a42'); p.rect(19, 9, 3, 2, '#3a2a1a'); p.rect(15, 4, 2, 3, '#6a4a2a'); p.line(6, 11, 3, 7, '#8a6a42', 2); for (const x of [7, 9, 14, 16]) p.line(x, 16, x, 21, '#6a4a2a'); },
  granate: (p) => { p.disc(12, 14, 7, '#4a5a2a'); for (let y = 10; y < 20; y += 3) p.line(6, y, 18, y, '#3a4820'); p.rect(10, 4, 5, 4, '#7a7a72'); p.line(14, 5, 19, 3, '#9a9a92'); p.disc(19, 4, 2, '#c8c8c0'); },
  zapfsaeule: (p) => { p.rect(6, 4, 10, 18, '#c0392b'); p.rect(8, 6, 6, 4, '#e8f0e0'); p.rect(16, 8, 2, 8, '#2a2a2a'); p.line(17, 16, 20, 19, '#2a2a2a', 2); },
  motorradhelm: (p) => { p.disc(12, 12, 9, '#1a1a1e'); p.rect(5, 11, 14, 5, '#5a7a9a'); p.rect(5, 11, 14, 1, '#8ab0d0'); p.line(4, 19, 20, 19, '#0a0a0e', 2); },
  bauhelm: (p) => { p.disc(12, 13, 8, '#e8c020'); p.rect(3, 15, 18, 3, '#d0a818'); p.rect(11, 5, 2, 9, '#f8e060'); },
  militaerhelm: (p) => { p.disc(12, 13, 9, '#4a5034'); p.rect(2, 15, 20, 3, '#3a4028'); for (const [x, y] of [[8, 9], [14, 8], [11, 12], [16, 12]]) p.set(x, y, '#2a3020'); },
  lederjacke: (p) => { p.poly([[6, 4], [18, 4], [22, 9], [20, 22], [4, 22], [2, 9]], '#2a1e18'); p.line(12, 4, 12, 22, '#4a3a2e'); p.poly([[9, 4], [12, 10], [15, 4]], '#14100c'); p.rect(6, 15, 4, 2, '#4a3a2e'); p.rect(14, 15, 4, 2, '#4a3a2e'); },
  armeejacke: (p) => { p.poly([[6, 4], [18, 4], [22, 9], [20, 22], [4, 22], [2, 9]], '#5a6040'); p.line(12, 4, 12, 22, '#3a4028'); p.rect(5, 9, 5, 4, '#4a5034'); p.rect(14, 9, 5, 4, '#4a5034'); p.rect(5, 16, 5, 4, '#4a5034'); p.rect(14, 16, 5, 4, '#4a5034'); },
  regenjacke: (p) => { p.poly([[6, 4], [18, 4], [22, 9], [20, 22], [4, 22], [2, 9]], '#c8402a'); p.line(12, 4, 12, 22, '#e8e8e0'); p.disc(12, 4, 3, '#a8301e'); },
  cargohose: (p) => { p.poly([[6, 2], [18, 2], [20, 22], [14, 22], [12, 10], [10, 22], [4, 22]], '#5a5a40'); p.rect(4, 12, 4, 5, '#4a4a32'); p.rect(16, 12, 4, 5, '#4a4a32'); p.rect(6, 2, 12, 2, '#2a2a20'); },
  schutzweste: (p) => { p.poly([[5, 3], [9, 3], [12, 7], [15, 3], [19, 3], [20, 21], [4, 21]], '#1e2838'); p.rect(7, 11, 10, 4, '#e8e8e0'); p.rect(8, 12, 8, 2, '#1e2838'); },
  plattentraeger: (p) => { p.poly([[5, 3], [9, 3], [12, 6], [15, 3], [19, 3], [20, 21], [4, 21]], '#3a3e30'); for (const x of [6, 10, 14]) p.rect(x, 14, 3, 6, '#4a4e3a'); p.line(5, 10, 19, 10, '#2a2e22', 2); },
  panzerplatte: (p) => { p.poly([[6, 4], [18, 4], [20, 7], [20, 20], [4, 20], [4, 7]], '#6a6e72'); p.poly([[7, 6], [17, 6], [18, 8], [18, 18], [6, 18], [6, 8]], '#8a8e94'); p.line(7, 7, 12, 7, '#b8bcc2'); },
  feuerzeug: (p) => { p.rect(8, 9, 8, 13, '#c0392b'); p.rect(8, 6, 8, 3, '#b8bcc2'); p.rect(14, 4, 2, 3, '#8a8e94'); p.poly([[11, 0], [13, 4], [11, 6], [9, 4]], '#ff9a20'); p.line(9, 11, 9, 20, '#e8654a'); },
  klebeband: (p) => { p.disc(11, 12, 8, '#9aa0a8'); p.disc(11, 12, 4, '#1a1a1e'); p.disc(11, 12, 3, '#c8c4bc'); p.rect(17, 14, 6, 5, '#9aa0a8'); p.line(9, 6, 13, 6, '#c8ccd2'); },
  haus: (p) => { p.poly([[3, 12], [12, 4], [21, 12]], '#c0392b'); p.rect(5, 12, 14, 9, '#e8dcc0'); p.rect(10, 15, 4, 6, '#7a4a22'); p.rect(15, 14, 3, 3, '#a8d0e8'); },
  kraehe: (p) => { p.disc(12, 13, 5, '#1a1a22', 0.7); p.disc(17, 10, 3, '#1a1a22'); p.poly([[19, 10], [23, 11], [19, 12]], '#c8a040'); p.poly([[8, 12], [2, 8], [7, 15]], '#2a2a32'); },
  motorteile: (p) => { p.disc(10, 12, 7, '#8a9098'); p.disc(10, 12, 3, '#3a3e44'); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; p.rect(10 + Math.cos(a) * 7 - 1, 12 + Math.sin(a) * 7 - 1, 2, 2, '#8a9098'); } p.rect(15, 15, 7, 3, '#c0392b'); p.rect(19, 13, 2, 7, '#5a5e64'); },
  boot: (p) => { p.poly([[2, 13], [22, 13], [18, 19], [5, 19]], '#2a5a8a'); p.rect(5, 12, 14, 2, '#e8e4d8'); p.rect(11, 6, 2, 7, '#7a5a3a'); p.poly([[13, 6], [19, 11], [13, 11]], '#e8e4d8'); },
  notiz: (p) => { p.poly([[5, 3], [17, 3], [20, 6], [20, 21], [5, 21]], '#ece4cc'); p.poly([[17, 3], [20, 6], [17, 6]], '#c8bea0'); for (let y = 8; y < 19; y += 3) p.line(7, y, 17, y, '#5a5a6a'); p.line(7, 19, 12, 19, '#5a5a6a'); },
  schnee: (p) => { for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; p.line(12 - Math.cos(a) * 8, 12 - Math.sin(a) * 8, 12 + Math.cos(a) * 8, 12 + Math.sin(a) * 8, '#e8f0ff', 2); } p.disc(12, 12, 2, '#ffffff'); },
  benzin: (p) => { p.rect(5, 6, 14, 16, '#c0392b'); p.rect(7, 3, 6, 4, '#c0392b'); p.rect(15, 3, 3, 4, '#2a2a2a'); p.line(7, 10, 17, 19, '#8a2018', 2); p.line(17, 10, 7, 19, '#8a2018', 2); p.line(6, 7, 6, 20, '#e85a4a'); },
  auto: (p) => { p.rect(3, 11, 18, 6, '#c0392b'); p.poly([[7, 11], [9, 6], [16, 6], [18, 11]], '#c0392b'); p.rect(9, 7, 3, 3, '#a8d0e8'); p.rect(13, 7, 3, 3, '#a8d0e8'); p.disc(7, 17, 2, '#1a1a1a'); p.disc(17, 17, 2, '#1a1a1a'); p.rect(19, 12, 2, 2, '#ffe080'); },
  funkgeraet: (p) => { p.rect(3, 8, 18, 12, '#3a3a40'); p.rect(5, 10, 8, 8, '#1a1a1e'); for (let y = 11; y < 18; y += 2) p.line(6, y, 12, y, '#5a5a62'); p.disc(17, 12, 2, '#d8b040'); p.rect(15, 16, 4, 2, '#c0392b'); p.line(18, 8, 21, 2, '#9a9aa2'); },
  pokal: (p) => { p.poly([[6, 3], [18, 3], [16, 12], [8, 12]], '#e0b020'); p.rect(11, 12, 2, 5, '#c89a18'); p.rect(7, 17, 10, 3, '#8a6a1a'); p.line(6, 4, 3, 7, '#e0b020'); p.line(3, 7, 7, 10, '#e0b020'); p.line(18, 4, 21, 7, '#e0b020'); p.line(21, 7, 17, 10, '#e0b020'); p.line(9, 5, 9, 10, '#fff0a0'); },
  ziel: (p) => { p.disc(12, 12, 9, '#c0392b'); p.disc(12, 12, 6, '#f4f0e8'); p.disc(12, 12, 3, '#c0392b'); },
  lebkuchen: (p) => { p.disc(12, 12, 9, '#9a5a2a'); p.disc(12, 12, 7, '#b87038'); p.line(7, 12, 17, 12, '#f4f0e8'); p.line(12, 7, 12, 17, '#f4f0e8'); p.set(9, 9, '#c0392b'); p.set(15, 15, '#2e8a3a'); p.set(15, 9, '#f0d040'); },
  gluehwein: (p) => { p.rect(7, 8, 10, 12, '#e8e4dc'); p.rect(8, 10, 8, 9, '#7a1020'); p.rect(17, 11, 3, 5, '#e8e4dc'); p.rect(18, 12, 1, 3, '#14100c'); p.line(9, 4, 10, 7, '#cfcfcf'); p.line(14, 3, 13, 7, '#cfcfcf'); },
  geschenk: (p) => { p.rect(4, 9, 16, 12, '#c0392b'); p.rect(3, 7, 18, 4, '#d84a3a'); p.rect(11, 7, 3, 14, '#f0d040'); p.rect(3, 9, 18, 2, '#f0d040'); p.disc(9, 5, 2, '#f0d040'); p.disc(15, 5, 2, '#f0d040'); },
  taschenlampe: (p) => { p.poly([[14, 6], [22, 2], [22, 14]], '#fff6b0'); p.rect(4, 8, 9, 5, '#3a3e44'); p.rect(12, 7, 3, 7, '#6a6e74'); p.set(7, 10, '#c0302a'); },
  faust: (p) => { p.disc(12, 13, 7, '#e0a880', 0.9); for (const x of [8, 11, 14]) p.line(x, 8, x, 12, '#b07850'); p.rect(15, 13, 4, 3, '#e0a880'); },
  // ---- HUD and buttons
  herz: (p) => { p.disc(8, 9, 5, '#e0403a'); p.disc(16, 9, 5, '#e0403a'); p.poly([[3, 10], [21, 10], [12, 21]], '#e0403a'); p.disc(7, 7, 1, '#ff9a90'); },
  hunger: (p) => P.brot(p),
  durst: (p) => { p.poly([[12, 2], [19, 13], [5, 13]], '#3aa7e0'); p.disc(12, 14, 7, '#3aa7e0'); p.disc(9, 13, 2, '#a8e0ff'); },
  energie: (p) => { p.poly([[13, 2], [5, 13], [11, 13], [9, 22], [19, 9], [13, 9], [16, 2]], '#e8d030'); },
  sonne: (p) => { p.disc(12, 12, 5, '#f8c030'); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; p.line(12 + Math.cos(a) * 7, 12 + Math.sin(a) * 7, 12 + Math.cos(a) * 10, 12 + Math.sin(a) * 10, '#f8a020'); } },
  wolke: (p) => { p.disc(9, 13, 5, '#c8ccd0'); p.disc(15, 12, 6, '#d8dce0'); p.rect(4, 13, 17, 5, '#d8dce0'); },
  regen: (p) => { P.wolke(p); for (const x of [7, 12, 17]) p.line(x, 19, x - 2, 23, '#3aa7e0'); },
  nebel: (p) => { for (const y of [7, 12, 17]) p.rect(3 + (y % 2) * 2, y, 16, 3, '#b8c0c8'); },
  pause: (p) => { p.rect(6, 5, 4, 14, '#f0ece2'); p.rect(14, 5, 4, 14, '#f0ece2'); },
  karte: (p) => { p.poly([[3, 6], [9, 4], [15, 6], [21, 4], [21, 18], [15, 20], [9, 18], [3, 20]], '#d8c890'); p.line(9, 4, 9, 18, '#a8986a'); p.line(15, 6, 15, 20, '#a8986a'); p.disc(12, 12, 2, '#c0302a'); p.line(5, 15, 13, 9, '#5a8a3a'); },
  rennen: (p) => { p.disc(14, 4, 2, '#f0ece2'); p.line(13, 7, 11, 13, '#f0ece2', 3); p.line(11, 13, 16, 18, '#f0ece2', 2); p.line(11, 13, 7, 19, '#f0ece2', 2); p.line(12, 9, 17, 11, '#f0ece2', 2); p.line(12, 9, 7, 9, '#f0ece2', 2); },
  hand: (p) => { p.rect(7, 11, 11, 9, '#e0a880'); for (const x of [7, 10, 13, 16]) p.rect(x, 4 + (x === 7 ? 3 : x === 16 ? 2 : 0), 2, 8, '#e0a880'); p.line(18, 14, 21, 10, '#e0a880', 2); },
  angriff: (p) => { p.line(4, 4, 18, 18, '#c8ccd0', 2); p.line(20, 4, 6, 18, '#c8ccd0', 2); p.line(3, 19, 7, 15, '#8a5a2a', 2); p.line(21, 19, 17, 15, '#8a5a2a', 2); },
  schuss: (p) => P.pistole(p),
  laden: (p) => { for (let k = 0; k < 20; k++) { const a = -0.4 + (k / 20) * 5; p.set(12 + Math.cos(a) * 7, 12 + Math.sin(a) * 7, '#f0ece2'); p.set(12 + Math.cos(a) * 6, 12 + Math.sin(a) * 6, '#f0ece2'); } p.poly([[17, 3], [21, 9], [14, 9]], '#f0ece2'); },
  bretter_btn: (p) => P.hammer(p),
  schaedel: (p) => { p.disc(12, 10, 7, '#e8e4d8'); p.rect(8, 15, 8, 5, '#e8e4d8'); p.disc(9, 10, 2, '#14100c'); p.disc(15, 10, 2, '#14100c'); for (const x of [9, 12, 15]) p.line(x, 17, x, 19, '#8a8478'); },
  blut: (p) => { p.poly([[12, 3], [18, 13], [6, 13]], '#b01818'); p.disc(12, 15, 6, '#b01818'); p.disc(10, 14, 2, '#e05050'); },
  fieber: (p) => { p.rect(10, 3, 4, 14, '#f0f0f0'); p.rect(11, 6, 2, 11, '#c0302a'); p.disc(12, 18, 4, '#c0302a'); },
  schlaf: (p) => { p.rect(4, 4, 7, 2, '#a8c8f0'); p.line(10, 6, 4, 11, '#a8c8f0', 2); p.rect(4, 11, 7, 2, '#a8c8f0'); p.rect(13, 12, 6, 2, '#a8c8f0'); p.line(18, 14, 13, 18, '#a8c8f0', 2); p.rect(13, 18, 6, 2, '#a8c8f0'); },
  gewicht: (p) => { p.poly([[6, 9], [18, 9], [21, 20], [3, 20]], '#5a5e64'); p.disc(12, 7, 3, '#5a5e64'); p.disc(12, 7, 1, '#14100c'); p.rect(9, 13, 6, 3, '#8a8e92'); },
  verletzt: (p) => { P.herz(p); p.line(11, 6, 13, 11, '#14100c', 1); p.line(13, 11, 10, 15, '#14100c', 1); },
  info: (p) => { p.disc(12, 12, 9, '#3a7ac0'); p.rect(11, 10, 3, 8, '#f4f4f4'); p.rect(11, 6, 3, 3, '#f4f4f4'); },
  ok: (p) => { p.disc(12, 12, 9, '#3a9a3a'); p.line(7, 12, 10, 16, '#f4f4f4', 2); p.line(10, 16, 17, 7, '#f4f4f4', 2); },
  warnung: (p) => { p.poly([[12, 2], [22, 21], [2, 21]], '#e8a020'); p.rect(11, 8, 3, 7, '#14100c'); p.rect(11, 17, 3, 2, '#14100c'); },
  tuer: (p) => { p.rect(6, 3, 12, 18, '#7a4a22'); p.rect(8, 5, 8, 6, '#9a6a3a'); p.rect(8, 13, 8, 6, '#9a6a3a'); p.disc(15, 12, 1, '#d8b35a'); },
};

const cache = new Map<string, string>();

/** image URL of an icon (items use their id) */
export function iconUrl(id: string): string {
  let u = cache.get(id);
  if (u) return u;
  const paint = P[id] ?? P.info;
  const p = new Pix();
  paint(p);
  p.outline();
  u = p.url();
  cache.set(id, u);
  return u;
}

/** an <img> tag for HTML strings */
export function icon(id: string, cls = 'ico') {
  return `<img class="${cls}" src="${iconUrl(id)}" alt="" draggable="false">`;
}
