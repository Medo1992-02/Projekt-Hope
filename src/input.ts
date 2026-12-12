// Keyboard + mouse on desktop, virtual joystick + buttons on phones and tablets.

import { settings } from './settings';

export type Action = 'action' | 'barricade' | 'inventory' | 'map' | 'reload' | 'weapon' | 'escape' | 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'slot5' | 'radio' | 'craft';

export class Input {
  moveX = 0;
  moveY = 0;
  aimAngle: number | null = null;
  attack = false;
  run = false;
  autoAim = false;
  // phones and tablets start with the touch buttons visible
  touchMode = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  runToggle = false;
  attackHeld = false; // on-screen button
  joy: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  readonly joyRadius = 60;

  private keys = new Set<string>();
  private edges = new Set<Action>();
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private mouseUsed = false;

  constructor(readonly canvas: HTMLCanvasElement, private aimAt: (sx: number, sy: number) => number) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      const map: Record<string, Action> = {
        e: 'action', f: 'action', b: 'barricade', i: 'inventory', tab: 'inventory', m: 'map',
        r: 'reload', q: 'weapon', escape: 'escape', n: 'radio', c: 'craft', 1: 'slot1', 2: 'slot2', 3: 'slot3', 4: 'slot4', 5: 'slot5',
      };
      if (map[k] && !e.repeat) this.edges.add(map[k]);
      if (k === 'tab' || k === ' ' || k.startsWith('arrow')) e.preventDefault();
      this.touchMode = false;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        this.touchMode = true;
        const wid = canvas.getBoundingClientRect().width;
        // the joystick lives on the left half, or on the right half for left-handed players
        const onStickSide = settings.leftHanded ? e.clientX > wid * 0.45 : e.clientX < wid * 0.55;
        if (!this.joy && onStickSide) {
          this.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        }
      } else {
        this.touchMode = false;
        this.mouseUsed = true;
        if (e.button === 0) this.mouseDown = true;
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
      }
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.joy && e.pointerId === this.joy.id) {
        this.joy.x = e.clientX;
        this.joy.y = e.clientY;
        // drag the base along when the thumb goes too far
        const dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy;
        const d = Math.hypot(dx, dy);
        const max = this.joyRadius * 1.4;
        if (d > max) {
          this.joy.ox = this.joy.x - (dx / d) * max;
          this.joy.oy = this.joy.y - (dy / d) * max;
        }
      } else if (e.pointerType === 'mouse') {
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        this.mouseUsed = true;
      }
    });
    const end = (e: PointerEvent) => {
      if (this.joy && e.pointerId === this.joy.id) this.joy = null;
      if (e.pointerType === 'mouse' && e.button === 0) this.mouseDown = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  press(a: Action) {
    this.edges.add(a);
  }

  consume(a: Action): boolean {
    if (this.edges.has(a)) {
      this.edges.delete(a);
      return true;
    }
    return false;
  }
  consumeReload() {
    return this.consume('reload');
  }
  clearEdges() {
    this.edges.clear();
  }
  releaseAll() {
    this.joy = null;
    this.mouseDown = false;
    this.attackHeld = false;
    this.keys.clear();
  }

  update() {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) x -= 1;
    if (k.has('d') || k.has('arrowright')) x += 1;
    if (k.has('w') || k.has('arrowup')) y -= 1;
    if (k.has('s') || k.has('arrowdown')) y += 1;
    if (x || y) {
      const l = Math.hypot(x, y);
      x /= l; y /= l;
    }
    if (this.joy) {
      const dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy;
      const d = Math.hypot(dx, dy);
      if (d > 8) {
        const m = Math.min(1, d / this.joyRadius);
        x = (dx / d) * m;
        y = (dy / d) * m;
      }
    }
    // the camera looks at the island from an angle: turn screen directions into world directions
    // (screen up = world north-west, screen right = world north-east)
    const m = Math.hypot(x, y);
    if (m > 0) {
      const wx = x + 2 * y, wy = 2 * y - x;
      const wl = Math.hypot(wx, wy);
      x = (wx / wl) * m;
      y = (wy / wl) * m;
    }
    this.moveX = x;
    this.moveY = y;
    const joyFull = this.joy ? m > 0.92 : false;
    this.run = k.has('shift') || this.runToggle || (this.touchMode && joyFull && this.runToggle);
    this.attack = this.mouseDown || k.has(' ') || this.attackHeld;
    if (!this.touchMode && this.mouseUsed) {
      this.aimAngle = this.aimAt(this.mouseX, this.mouseY);
      this.autoAim = false;
    } else {
      this.aimAngle = null;
      this.autoAim = true;
    }
  }
}
