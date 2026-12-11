// DOM user interface: HUD, touch buttons, inventory, loot window, map and menus.

import { Game, MsgKind, Target, WEATHER_ICON } from './game';
import { ITEMS, Item, CONTAINER_NAMES } from './items';
import type { Input } from './input';
/** what the UI needs from a view, 2D or 3D */
export interface View { minimap: HTMLCanvasElement }
import { buildSettings, buildHelp } from './menu';
import { BIOME_NAMES } from './world';
import { DIFFICULTY, settings } from './settings';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

function el(tag: string, cls = '', html = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function fmtKg(v: number) {
  return v.toFixed(1).replace('.', ',');
}

export class UI {
  panel: 'none' | 'inv' | 'loot' | 'map' | 'pause' = 'none';
  private loot: { items: Item[]; i: number; x: number; y: number; name: string } | null = null;
  private target: Target | null = null;
  private miniT = 0;
  private lastInvKey = '';
  onQuit: () => void = () => {};

  constructor(private game: Game, private input: Input, private renderer: View) {
    game.onMsg = (t, k) => this.toast(t, k);
    game.onInvChange = () => this.refreshPanels();
    this.bindButtons();
    $('#hud').hidden = false;
    $('#touch').hidden = false;
    this.toast(game.opts.start === 'nacht' ? 'Du wachst auf. Es ist stockdunkel …' : 'Du wachst auf. Draußen ist es still … zu still.', 'info');
    if (settings.hints)
      setTimeout(() => this.toast(input.touchMode || 'ontouchstart' in window
        ? 'Ziehen = laufen · ⚔️ = angreifen · ✋ = benutzen'
        : 'WASD laufen · Maus zielen · Klick angreifen · E benutzen · I Rucksack', 'info'), 2500);
  }

  destroy() {
    $('#hud').hidden = true;
    $('#touch').hidden = true;
    this.closePanel();
  }

  private bindButtons() {
    const hold = (id: string, on: () => void, off: () => void) => {
      const b = $(id);
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); on(); b.classList.add('down'); };
      const up = (e: PointerEvent) => { e.preventDefault(); off(); b.classList.remove('down'); };
      b.onpointerup = up;
      b.onpointercancel = up;
      b.onpointerleave = up;
    };
    const tap = (id: string, fn: () => void) => {
      const b = $(id);
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
    };
    hold('#b-attack', () => (this.input.attackHeld = true), () => (this.input.attackHeld = false));
    tap('#b-action', () => this.input.press('action'));
    tap('#b-barricade', () => this.input.press('barricade'));
    tap('#b-inv', () => this.input.press('inventory'));
    tap('#b-map', () => this.input.press('map'));
    tap('#b-reload', () => this.input.press('reload'));
    tap('#b-pause', () => this.input.press('escape'));
    tap('#b-run', () => {
      this.input.runToggle = !this.input.runToggle;
      $('#b-run').classList.toggle('on', this.input.runToggle);
    });
    tap('#weapon', () => this.input.press('weapon'));
    $('#minimap').onclick = () => this.input.press('map');
    $('#panel-close').onclick = () => this.closePanel();
  }

  toast(text: string, kind: MsgKind = 'info') {
    const box = $('#toasts');
    // the same message again: count it instead of stacking it
    const same = [...box.children].find((c) => (c as HTMLElement).dataset.text === text) as HTMLElement | undefined;
    if (same) {
      const n = Number(same.dataset.n || 1) + 1;
      same.dataset.n = String(n);
      same.textContent = `${text} ×${n}`;
      same.classList.remove('fade');
      return;
    }
    const t = el('div', `toast ${kind}`, '');
    t.textContent = text;
    t.dataset.text = text;
    box.prepend(t);
    while (box.children.length > 4) box.lastChild!.remove();
    setTimeout(() => t.classList.add('fade'), 3200);
    setTimeout(() => t.remove(), 4000);
  }

  // ------------------------------------------------------------------ per frame

  handleInput() {
    const g = this.game;
    const inp = this.input;
    if (inp.consume('escape')) {
      if (this.panel !== 'none') this.closePanel();
      else this.openPause();
    }
    if (this.panel === 'pause') { inp.clearEdges(); return; }
    if (inp.consume('inventory')) this.panel === 'inv' ? this.closePanel() : this.openInv();
    if (inp.consume('map')) this.panel === 'map' ? this.closePanel() : this.openMap();
    if (inp.consume('weapon')) this.cycleWeapon();
    this.target = g.findTarget();
    if (inp.consume('action')) {
      if (this.panel === 'loot') this.closePanel();
      else if (this.target) {
        const items = g.interact(this.target);
        if (items) this.openLoot(this.target, items);
      } else if (g.player.weapon && ITEMS[g.player.weapon.id].kind === 'gun') {
        inp.press('reload');
      }
    }
    if (inp.consume('barricade') && this.target?.barricade) g.barricade(this.target);
    // the loot window closes when you walk away
    if (this.panel === 'loot' && this.loot) {
      const p = g.player;
      const d = Math.hypot(this.loot.x + 0.5 - p.x, this.loot.y + 0.5 - p.y);
      if (d > 1.9) this.closePanel();
    }
  }

  isPaused() {
    return this.panel === 'pause' || this.panel === 'map';
  }

  update(dt: number) {
    const g = this.game;
    const p = g.player;
    const bar = (id: string, v: number, invert = false) => {
      const e = $(id);
      const f = invert ? 1 - v / 100 : v / 100;
      e.style.width = Math.max(0, Math.min(100, f * 100)) + '%';
      e.classList.toggle('low', f < 0.3);
    };
    bar('#bar-hp', p.hp);
    bar('#bar-hunger', p.hunger, true);
    bar('#bar-thirst', p.thirst, true);
    bar('#bar-energy', p.fatigue, true);
    $('#clock').textContent = `${WEATHER_ICON[g.weather]} Tag ${g.day} · ${g.clock()}`;
    $('#place').textContent = this.placeName();
    $('#kills').textContent = `☠ ${p.kills}`;

    const moods = g.moodles();
    const mkey = moods.map((m) => m.text).join('|');
    const mbox = $('#moodles');
    if (mbox.dataset.key !== mkey) {
      mbox.dataset.key = mkey;
      mbox.innerHTML = '';
      for (const m of moods) {
        const e = el('div', `moodle l${m.level}`);
        e.textContent = `${m.icon} ${m.text}`;
        mbox.append(e);
      }
    }

    // weapon slot
    const w = p.weapon;
    const ws = $('#weapon');
    if (w) {
      const d = ITEMS[w.id];
      const extra = d.kind === 'gun'
        ? `${w.loaded}/${d.magazine} · ${g.count(d.ammo!)}${p.reloadT > 0 ? ' ⟳' : ''}`
        : `${Math.round(((w.dur ?? 1) / (d.durability ?? 1)) * 100)}%`;
      ws.innerHTML = `<span class="wi">${d.icon}</span><span><b>${d.name}</b><small>${extra}</small></span>`;
    } else {
      ws.innerHTML = `<span class="wi">✊</span><span><b>Fäuste</b><small>Tippen zum Wechseln</small></span>`;
    }
    $('#b-attack').textContent = w && ITEMS[w.id].kind === 'gun' ? '🔫' : '⚔️';
    $('#b-reload').hidden = !(w && ITEMS[w.id].kind === 'gun');

    // interaction hints
    const t = this.target;
    const touch = this.input.touchMode;
    const hint = $('#hint');
    if (t && t.label && !g.busy) {
      hint.hidden = false;
      hint.innerHTML = touch
        ? `✋ ${t.label}${t.barricade ? ' · 🔨 ' + t.barricade : ''}`
        : `<kbd>E</kbd> ${t.label}${t.barricade ? ` &nbsp; <kbd>B</kbd> ${t.barricade}` : ''}`;
    } else if (g.busy) {
      hint.hidden = false;
      hint.textContent = g.busy.label;
    } else hint.hidden = true;
    $('#b-action').classList.toggle('ready', !!t);
    $('#b-barricade').hidden = !t?.barricade;
    $('#touch').classList.toggle('show', touch);

    // minimap ~5x per second
    this.miniT -= dt;
    if (this.miniT <= 0) {
      this.miniT = 0.2;
      this.drawMinimap();
    }
    // keep the inventory/loot list fresh (stats, ammo)
    if (this.panel === 'inv' || this.panel === 'loot') {
      const key = JSON.stringify(p.inv) + (this.loot ? JSON.stringify(this.loot.items) : '') + (p.weapon ? p.inv.indexOf(p.weapon) : -1);
      if (key !== this.lastInvKey) this.refreshPanels();
    }
    if (this.panel === 'map') this.drawMap();
  }

  private placeName() {
    const g = this.game;
    const p = g.player;
    let best = '', bd = Infinity;
    for (const s of g.world.settlements) {
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      const r = s.kind === 'stadt' ? 34 : 20;
      if (d < r && d < bd) { bd = d; best = s.name; }
    }
    if (best) return best;
    const w = g.world;
    const i = w.idx(Math.floor(p.x), Math.floor(p.y));
    return BIOME_NAMES[w.biome[i]] ?? 'Insel Nadeschda';
  }

  private cycleWeapon() {
    const g = this.game;
    const p = g.player;
    const weapons = p.inv.filter((i) => ['melee', 'gun'].includes(ITEMS[i.id].kind));
    if (!weapons.length) { this.toast('Du hast keine Waffe.', 'warn'); return; }
    const k = p.weapon ? weapons.indexOf(p.weapon) : -1;
    p.weapon = k + 1 < weapons.length ? weapons[k + 1] : null;
    this.toast(p.weapon ? `${ITEMS[p.weapon.id].name} ausgerüstet.` : 'Fäuste.', 'info');
  }

  // ------------------------------------------------------------------ minimap / map

  private drawMinimap() {
    const c = $<HTMLCanvasElement>('#minimap');
    const g = c.getContext('2d')!;
    const p = this.game.player;
    const span = 56; // tiles shown
    const s = c.width / span;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#1d5272';
    g.fillRect(0, 0, c.width, c.height);
    // turned by 45° so that up on the minimap is up on the screen
    g.translate(c.width / 2, c.height / 2);
    g.rotate(Math.PI / 4);
    g.scale(s, s);
    g.drawImage(this.renderer.minimap, -p.x, -p.y);
    g.rotate(p.angle);
    g.scale(1 / s, 1 / s);
    g.fillStyle = '#ffdd55';
    g.strokeStyle = '#000';
    g.beginPath(); g.moveTo(7, 0); g.lineTo(-4, -4.5); g.lineTo(-4, 4.5); g.closePath(); g.fill(); g.stroke();
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  private drawMap() {
    const c = $<HTMLCanvasElement>('#map-canvas');
    const w = this.game.world;
    const box = c.parentElement!.getBoundingClientRect();
    const size = Math.floor(Math.min(box.width, box.height));
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== size * dpr) {
      c.width = size * dpr;
      c.height = size * dpr;
      c.style.width = size + 'px';
      c.style.height = size + 'px';
    }
    const g = c.getContext('2d')!;
    const s = (size * dpr) / w.W;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.renderer.minimap, 0, 0, c.width, c.height);
    g.font = `bold ${Math.round(12 * dpr)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    for (const st of w.settlements) {
      const x = st.x * s, y = st.y * s;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      const label = st.kind === 'stadt' ? `${st.name} (Stadt)` : st.name;
      const tw = g.measureText(label).width;
      g.fillRect(x - tw / 2 - 4 * dpr, y - 9 * dpr, tw + 8 * dpr, 17 * dpr);
      g.fillStyle = st.kind === 'stadt' ? '#ffe9a8' : '#fff';
      g.fillText(label, x, y + 4 * dpr);
    }
    const p = this.game.player;
    const blink = Math.floor(performance.now() / 400) % 2;
    g.fillStyle = blink ? '#ff4040' : '#ffdd55';
    g.beginPath(); g.arc(p.x * s, p.y * s, 5 * dpr, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = 2 * dpr; g.stroke();
  }

  // ------------------------------------------------------------------ panels

  private showPanel(title: string, body: HTMLElement) {
    $('#panel-title').textContent = title;
    const b = $('#panel-body');
    b.innerHTML = '';
    b.append(body);
    $('#panel').hidden = false;
  }

  closePanel() {
    if (this.loot) this.game.cleanPile(this.loot.i);
    this.panel = 'none';
    this.loot = null;
    $('#panel').hidden = true;
    $('#panel').className = 'panel';
  }

  private openInv() {
    this.panel = 'inv';
    this.loot = null;
    $('#panel').className = 'panel';
    this.refreshPanels();
  }

  private openLoot(t: Target, items: Item[]) {
    const c = this.game.world.containers.get(t.i);
    const name = this.game.piles.has(t.i) ? 'Boden' : c ? CONTAINER_NAMES[c.type] : 'Behälter';
    this.panel = 'loot';
    this.loot = { items, i: t.i, x: t.x, y: t.y, name };
    $('#panel').className = 'panel wide';
    this.refreshPanels();
    if (!items.length) this.toast(`${name}: leer.`, 'info');
  }

  private openMap() {
    this.panel = 'map';
    this.input.releaseAll();
    const wrap = el('div', 'map-wrap');
    const c = document.createElement('canvas');
    c.id = 'map-canvas';
    wrap.append(c);
    const legend = el('div', 'legend', '<span class="dot me"></span> Du &nbsp; <span class="dot town"></span> Stadt &nbsp; <span class="dot vil"></span> Dorf &nbsp; · Spiel pausiert');
    const body = el('div');
    body.append(wrap, legend);
    $('#panel').className = 'panel big';
    this.showPanel('Karte – Insel Nadeschda', body);
    requestAnimationFrame(() => this.drawMap());
  }

  private openPause(tab: 'menu' | 'settings' | 'help' = 'menu') {
    this.panel = 'pause';
    this.input.releaseAll();
    const g = this.game;
    const body = el('div', 'pause');
    const tabs = el('div', 'tabs');
    const content = el('div');
    const show = (t: typeof tab) => {
      for (const b of tabs.children) b.classList.toggle('on', (b as HTMLElement).dataset.t === t);
      content.innerHTML = '';
      if (t === 'settings') content.append(buildSettings());
      else if (t === 'help') content.append(buildHelp());
      else {
        const d = DIFFICULTY[g.opts.difficulty];
        const info = el('div', 'island-info');
        info.innerHTML = `
          <div><span>Insel-Nummer</span><b>${g.world.seed}</b></div>
          <div><span>Schwierigkeit</span><b>${d.label}</b></div>
          <div><span>Uhrzeit</span><b>Tag ${g.day}, ${g.clock()}</b></div>
          <div><span>Zombies getötet</span><b>${g.player.kills}</b></div>`;
        const list = el('div', 'menu-list');
        const btn = (text: string, sub: string, fn: () => void, primary = false) => {
          const b = el('button', 'menu-btn' + (primary ? ' primary' : ''));
          b.append(el('b', '', text), el('small', '', sub));
          b.onclick = fn;
          list.append(b);
        };
        btn('Weiterspielen', 'Zurück auf die Insel', () => this.closePanel(), true);
        btn('Einstellungen', 'Bild, Nächte, Handy-Steuerung', () => show('settings'));
        btn('Anleitung', 'Steuerung und Tipps', () => show('help'));
        btn('Speichern & Hauptmenü', 'Dein Spiel wird gespeichert', () => { g.save(); this.closePanel(); this.onQuit(); });
        content.append(info, list, el('p', 'help', 'Dein Spiel wird alle 30 Sekunden automatisch gespeichert.'));
      }
    };
    for (const [t, label] of [['menu', 'Pause'], ['settings', 'Einstellungen'], ['help', 'Anleitung']] as const) {
      const b = el('button', 'tab', label);
      b.dataset.t = t;
      b.onclick = () => show(t);
      tabs.append(b);
    }
    body.append(tabs, content);
    show(tab);
    $('#panel').className = 'panel';
    this.showPanel('⏸ Pause', body);
  }

  private itemRow(it: Item, buttons: [string, () => void, string?][]) {
    const d = ITEMS[it.id];
    const p = this.game.player;
    const row = el('div', 'item' + (p.weapon === it ? ' equipped' : ''));
    let info = `${fmtKg(d.weight * it.qty)} kg`;
    if (d.kind === 'gun') info = `${it.loaded}/${d.magazine} geladen · ` + info;
    else if (it.dur !== undefined) info = `${Math.round((it.dur / (d.durability ?? 1)) * 100)}% · ` + info;
    if (d.hunger && d.hunger > 0) info = `Hunger −${d.hunger} · ` + info;
    if (d.thirst && d.thirst > 0) info = `Durst −${d.thirst} · ` + info;
    if (d.desc) info = d.desc + ' · ' + info;
    row.innerHTML = `<span class="ii">${d.icon}</span><span class="in"><b>${d.name}${it.qty > 1 ? ` ×${it.qty}` : ''}</b><small>${info}</small></span>`;
    const bb = el('span', 'ib');
    for (const [label, fn, cls] of buttons) {
      const b = el('button', 'btn small ' + (cls ?? ''), label);
      b.onclick = (e) => { e.stopPropagation(); fn(); };
      bb.append(b);
    }
    row.append(bb);
    return row;
  }

  private useLabel(it: Item) {
    const d = ITEMS[it.id];
    const p = this.game.player;
    switch (d.kind) {
      case 'food': return 'Essen';
      case 'drink': return 'Trinken';
      case 'med': return 'Benutzen';
      case 'melee': case 'gun': return p.weapon === it ? 'Wegstecken' : 'Ausrüsten';
      case 'ammo': return 'Nachladen';
      default: return '';
    }
  }

  private invList(withPut: boolean) {
    const g = this.game;
    const list = el('div', 'list');
    if (!g.player.inv.length) list.append(el('div', 'empty', 'Dein Rucksack ist leer.'));
    for (const it of [...g.player.inv]) {
      const btns: [string, () => void, string?][] = [];
      const u = this.useLabel(it);
      if (u) btns.push([u, () => g.useItem(it), 'primary']);
      if (withPut && this.loot) btns.push(['Hineinlegen ➜', () => g.put(this.loot!.items, it)]);
      else btns.push(['Ablegen', () => g.drop(it)]);
      list.append(this.itemRow(it, btns));
    }
    return list;
  }

  refreshPanels() {
    const g = this.game;
    const p = g.player;
    this.lastInvKey = JSON.stringify(p.inv) + (this.loot ? JSON.stringify(this.loot.items) : '') + (p.weapon ? p.inv.indexOf(p.weapon) : -1);
    const weight = `${fmtKg(g.weight())} / ${fmtKg(g.capacity())} kg`;
    if (this.panel === 'inv') {
      const body = el('div');
      body.append(this.invList(false));
      this.showPanel(`🎒 Rucksack · ${weight}`, body);
    } else if (this.panel === 'loot' && this.loot) {
      const lt = this.loot;
      const body = el('div', 'cols');
      const left = el('div', 'col');
      const head = el('div', 'col-head', `<b>${lt.name}</b>`);
      if (lt.items.length) {
        const all = el('button', 'btn small primary', 'Alles nehmen');
        all.onclick = () => { for (const it of [...lt.items]) g.take(lt.items, it, lt.i); };
        head.append(all);
      }
      left.append(head);
      const ll = el('div', 'list');
      if (!lt.items.length) ll.append(el('div', 'empty', 'Leer.'));
      for (const it of [...lt.items]) ll.append(this.itemRow(it, [['Nehmen', () => g.take(lt.items, it, lt.i), 'primary']]));
      left.append(ll);
      const right = el('div', 'col');
      right.append(el('div', 'col-head', `<b>Dein Rucksack</b> <small>${weight}</small>`));
      right.append(this.invList(true));
      body.append(left, right);
      this.showPanel(`Durchsuchen: ${lt.name}`, body);
    }
  }
}
