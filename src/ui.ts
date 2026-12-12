// DOM user interface: HUD, touch buttons, inventory, loot window, map and menus.

import { Game, MsgKind, Target, WEATHER_ICON, DAY_EVENTS } from './game';
import { icon } from './icons';
import { RECIPES } from './crafting';
import { noteFor } from './notes';
import { SKILLS, SKILL_IDS, levelOf, levelProgress } from './progress';
import { play } from './audio';
import { ITEMS, Item, CONTAINER_NAMES, makeItem, addItem, itemWeight, SLOT_NAMES, WearSlot } from './items';
import type { Input } from './input';
/** what the UI needs from a view, 2D or 3D */
export interface View { minimap: HTMLCanvasElement }
import { buildSettings, buildHelp, VERSION } from './menu';
import { BIOME_NAMES } from './world';
import { DIFFICULTY, settings, modsUnlocked } from './settings';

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

const TOAST_IC: Record<MsgKind, string> = { info: 'info', good: 'ok', warn: 'warnung', bad: 'blut' };

export class UI {
  panel: 'none' | 'inv' | 'loot' | 'map' | 'pause' = 'none';
  private loot: { items: Item[]; i: number; x: number; y: number; name: string } | null = null;
  private target: Target | null = null;
  private miniT = 0;
  private lastInvKey = '';
  private mapTeleport = false;
  /** dark over the parts of the map you have not seen yet */
  private fog = document.createElement('canvas');
  private tipT = 2;
  private tipsSeen: Set<string> = (() => { try { return new Set<string>(JSON.parse(localStorage.getItem('projekt-hope-tips') || '[]')); } catch { return new Set<string>(); } })();

  /** a hint the first time something comes up */
  private lastTip = -99;
  private tip(id: string, text: string) {
    if (this.tipsSeen.has(id) || !settings.hints) return;
    const now = performance.now() / 1000;
    if (now - this.lastTip < 20) return;
    this.lastTip = now;
    this.tipsSeen.add(id);
    try { localStorage.setItem('projekt-hope-tips', JSON.stringify([...this.tipsSeen])); } catch { /* storage blocked */ }
    this.toast(`Tipp: ${text}`, 'info');
  }

  private checkTips() {
    const g = this.game, p = g.player, t = this.target, touch = this.input.touchMode;
    const k = (key: string, btn: string) => (touch ? btn : key);
    if (t?.kind === 'window' && g.world.obj[t.i] === 4) this.tip('fenster', `Mit ${k('E', 'der Hand')} öffnest du das Fenster – danach kletterst du hindurch.`);
    if (t?.alt === 'force') this.tip('aufbrechen', `Abgeschlossen! Mit ${k('B', 'dem Knopf daneben')} brichst du die Tür auf. Eine Brechstange ist am leisesten.`);
    if (t?.alt === 'push') this.tip('schieben', `Mit ${k('B', '„Schieben“')} kannst du Möbel verrücken – zum Beispiel vor eine Tür.`);
    if (t?.alt === 'drive') this.tip('auto', `Dieses Auto springt noch an! Mit ${k('B', '„Einsteigen“')} fährst du los.`);
    if (t?.kind === 'tree') this.tip('baum', 'Mit der Axt kannst du Bäume fällen und bekommst Bretter.');
    if (g.zombies.some((z) => !z.dead && z.state === 'chase' && Math.hypot(z.x - p.x, z.y - p.y) < 12)) this.tip('verfolgt', 'Ein Zombie ist hinter dir her. Rennen macht Lärm und lockt weitere an – kämpfe oder versteck dich.');
    if (p.hunger > 55) this.tip('hunger', 'Du hast Hunger. Iss etwas über die Schnellleiste unten oder im Rucksack.');
    if (p.bleeding) this.tip('blutung', 'Du blutest! Benutze schnell einen Verband – aus Stoffresten kannst du welche bauen.');
    if (g.darkness() > 0.6) this.tip('nacht', 'Es ist Nacht. Die Toten sehen schlechter, aber du auch. Bleib leise.');
    if (g.hasItem('wodka') && g.hasItem('stoff')) this.tip('molotow', `Wodka + Stoffreste ergeben einen Molotow-Cocktail. Öffne „Bauen“ ${touch ? 'im Rucksack' : 'mit C'}.`);
    if (g.story.heard > g.story.read) this.tip('funk', `Neue Funkmeldung! ${touch ? 'Tippe auf das Radio oben rechts' : 'Drücke N oder klicke auf die Ziel-Anzeige'}.`);
    if (g.animals.some((a) => !a.dead && Math.hypot(a.x - p.x, a.y - p.y) < 10)) this.tip('tier', 'Ein Tier! Erlegst du es, kannst du es mit einer Klinge zerlegen und das Fleisch am Lagerfeuer braten.');
    if (g.story.bloodMoon) this.tip('blutmond', 'Blutmond: Heute Nacht zieht eine Horde umher. Verbarrikadiere dich oder schieb Möbel vor die Türen.');
  }
  private invCat: 'alle' | 'essen' | 'medizin' | 'waffen' | 'sonst' = 'alle';
  private invTab: 'rucksack' | 'bauen' | 'faehigkeiten' = 'rucksack';
  private selected: Item | null = null;
  private hotKey = '';
  private hot: (Item | null)[] = [];
  onQuit: () => void = () => {};

  constructor(private game: Game, private input: Input, private renderer: View) {
    game.onMsg = (t, k) => this.toast(t, k);
    this.fog.width = game.world.W; this.fog.height = game.world.H;
    {
      const fg = this.fog.getContext('2d')!;
      fg.fillStyle = 'rgba(8,10,14,0.88)';
      fg.fillRect(0, 0, this.fog.width, this.fog.height);
      for (let i = 0; i < game.explored.length; i++) if (game.explored[i]) fg.clearRect(i % game.world.W, Math.floor(i / game.world.W), 1, 1);
      game.newlyExplored.length = 0;
    }
    game.onAchievement = (name) => this.achievement(name);
    game.onRadio = () => this.openRadio();
    game.onNote = (n) => this.openNote(n);
    game.onTrade = () => this.openTrade();
    game.onTalk = (id) => this.openTalk(id);
    game.onNewDay = (d) => this.dayCard(d);
    setTimeout(() => this.dayCard(game.day), 400);
    game.onInvChange = () => this.refreshPanels();
    this.bindButtons();
    $('#hud').hidden = false;
    $('#touch').hidden = false;
    this.toast(game.opts.start === 'nacht' ? 'Du wachst auf. Es ist stockdunkel …' : 'Du wachst auf. Draußen ist es still … zu still.', 'info');
    if (settings.hints)
      setTimeout(() => this.toast(input.touchMode || 'ontouchstart' in window
        ? 'Joystick: laufen · Rot: angreifen · Hand: benutzen'
        : 'WASD laufen · Maus zielen · Klick angreifen · E benutzen · I Rucksack', 'info'), 2500);
  }

  destroy() {
    $('#hud').hidden = true;
    $('#touch').hidden = true;
    this.closePanel();
  }

  private bindButtons() {
    // a short buzz and a ring that spreads from where the thumb landed
    const feel = (b: HTMLElement, e: PointerEvent, strong = false) => {
      try { navigator.vibrate?.(strong ? 18 : 9); } catch { /* not on every phone */ }
      const r = b.getBoundingClientRect();
      const ring = el('span', 'ripple');
      ring.style.left = `${e.clientX - r.left}px`; ring.style.top = `${e.clientY - r.top}px`;
      b.append(ring);
      setTimeout(() => ring.remove(), 450);
    };
    const hold = (id: string, on: () => void, off: () => void) => {
      const b = $(id);
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); on(); b.classList.add('down'); feel(b, e, id === '#b-attack'); };
      const up = (e: PointerEvent) => { e.preventDefault(); off(); b.classList.remove('down'); };
      b.onpointerup = up;
      b.onpointercancel = up;
      b.onpointerleave = up;
    };
    const tap = (id: string, fn: () => void) => {
      const b = $(id);
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); fn(); b.classList.add('down'); feel(b, e); setTimeout(() => b.classList.remove('down'), 120); };
    };
    hold('#b-attack', () => (this.input.attackHeld = true), () => (this.input.attackHeld = false));
    tap('#b-action', () => this.input.press('action'));
    tap('#b-barricade', () => this.input.press('barricade'));
    tap('#b-inv', () => this.input.press('inventory'));
    tap('#b-radio', () => this.input.press('radio'));
    $('#objective').onclick = () => this.openRadio();
    tap('#b-map', () => this.input.press('map'));
    tap('#b-reload', () => this.input.press('reload'));
    tap('#b-pause', () => this.input.press('escape'));
    tap('#b-run', () => {
      this.input.runToggle = !this.input.runToggle;
      $('#b-run').classList.toggle('on', this.input.runToggle);
    });
    tap('#weapon', () => this.input.press('weapon'));
    $('.mini-wrap').onclick = () => this.input.press('map');
    $('#panel-close').onclick = () => this.closePanel();
  }

  /** a title for each new day, like a chapter */
  dayCard(day: number) {
    const lines = ['Die Insel schweigt.', 'Das Radio rauscht.', 'Die Toten werden mehr.', 'Hoffnung ist ein Wort.', 'Noch atmest du.', 'Der Nebel kommt vom Meer.', 'Niemand kommt zurück.'];
    const c = el('div', 'day-card');
    const ev = this.game.dayEvent;
    const special = ev !== 'normal' ? DAY_EVENTS[ev] : null;
    if (special) c.classList.add(ev === 'glueck' ? 'luck' : 'danger');
    c.innerHTML = `<b>Tag ${day}</b>${special ? '<em></em>' : ''}<small></small>`;
    if (special) c.querySelector('em')!.textContent = special.name;
    c.querySelector('small')!.textContent = special ? special.text : lines[(day - 1) % lines.length];
    document.body.append(c);
    setTimeout(() => c.classList.add('out'), special ? 4200 : 2600);
    setTimeout(() => c.remove(), special ? 5400 : 3800);
  }

  /** a big golden banner for an achievement */
  achievement(name: string) {
    const b = el('div', 'ach-banner');
    b.innerHTML = `${icon('pokal')}<span><small>Erfolg freigeschaltet</small><b></b></span>`;
    b.querySelector('b')!.textContent = name;
    document.body.append(b);
    setTimeout(() => b.classList.add('out'), 3600);
    setTimeout(() => b.remove(), 4500);
  }

  /** a scrap of paper someone left behind */
  openNote(n: number) {
    const note = noteFor(n);
    this.panel = 'pause';
    this.input.releaseAll();
    const body = el('div', 'note-paper');
    body.innerHTML = '<h3></h3><p></p><em></em>';
    body.querySelector('h3')!.textContent = note.title;
    body.querySelector('p')!.textContent = note.text;
    body.querySelector('em')!.textContent = note.sign;
    $('#panel').className = 'panel';
    this.showPanel('Notiz', body);
  }

  /** trading with Mirek */
  openTrade() {
    const g = this.game, tr = g.trader;
    this.panel = 'pause';
    this.input.releaseAll();
    const body = el('div', 'trade');
    body.append(el('p', 'trade-intro', tr.questDone ? 'Mirek: „Meiner Enkelin geht es besser. Was brauchst du?“' : 'Mirek: „Komm nicht zu nah. Was hast du anzubieten?“'));
    if (!tr.questDone) {
      const q = el('div', 'trade-row quest');
      q.innerHTML = `<span class="tr-side">${icon('antibiotika')}</span><span class="txt"><b>Antibiotika für seine Enkelin</b><small>Belohnung: Schrotflinte + 10 Schrotpatronen</small></span>`;
      const b = el('button', 'btn small' + (g.hasItem('antibiotika') ? ' primary' : ''), g.hasItem('antibiotika') ? 'Geben' : 'Fehlt') as HTMLButtonElement;
      b.disabled = !g.hasItem('antibiotika');
      b.onclick = () => { tr.giveMedicine(); this.openTrade(); };
      q.append(b);
      body.append(q);
    }
    for (const o of tr.offers) {
      const row = el('div', 'trade-row' + (o.left <= 0 ? ' gone' : ''));
      const side = (list: [string, number][], cls: string) => list.map(([id, n]) => `<span class="${cls} ${cls === 'give' ? (g.hasItem(id, n) ? 'have' : 'miss') : ''}" title="${ITEMS[id].name}">${icon(id)}${n > 1 ? `×${n}` : ''}</span>`).join('');
      row.innerHTML = `<span class="tr-side">${side(o.give, 'give')}</span><span class="arrow">→</span><span class="tr-side">${side(o.get, 'get')}</span><span class="left">${o.left > 0 ? `noch ${o.left}×` : 'vergriffen'}</span>`;
      const b = el('button', 'btn small' + (tr.canTrade(o) ? ' primary' : ''), 'Tauschen') as HTMLButtonElement;
      b.disabled = !tr.canTrade(o);
      b.onclick = () => { tr.trade(o); this.openTrade(); };
      row.append(b);
      body.append(row);
    }
    $('#panel').className = 'panel wide';
    this.showPanel('Mirek – Tauschhandel', body);
  }

  /** a stranger who is still alive: a word, a tip, maybe a swap */
  openTalk(id: number, said?: string) {
    const g = this.game, sv = g.survivors.list.find((s) => s.id === id);
    if (!sv || sv.dead) return;
    this.panel = 'pause';
    this.input.releaseAll();
    const body = el('div', 'trade');
    body.append(el('p', 'trade-intro', said ?? `${sv.name}: „${g.survivors.line(sv)}“`));
    const o = sv.offer;
    if (o) {
      const row = el('div', 'trade-row' + (o.left <= 0 ? ' gone' : ''));
      const side = (list: [string, number][], cls: string) => list.map(([iid, n]) => `<span class="${cls} ${cls === 'give' ? (g.hasItem(iid, n) ? 'have' : 'miss') : ''}" title="${ITEMS[iid].name}">${icon(iid)}${n > 1 ? `×${n}` : ''}</span>`).join('');
      row.innerHTML = `<span class="tr-side">${side(o.give, 'give')}</span><span class="arrow">→</span><span class="tr-side">${side(o.get, 'get')}</span><span class="left">${o.left > 0 ? 'einmal' : 'getauscht'}</span>`;
      const b = el('button', 'btn small' + (g.survivors.canTrade(o) ? ' primary' : ''), 'Tauschen') as HTMLButtonElement;
      b.disabled = !g.survivors.canTrade(o);
      b.onclick = () => { g.survivors.trade(sv); this.openTalk(id); };
      row.append(b);
      body.append(row);
    }
    const acts = el('div', 'talk-acts');
    const ask = el('button', 'btn small', 'Nach Orten fragen');
    ask.onclick = () => this.openTalk(id, g.survivors.rumor(sv));
    const bye = el('button', 'btn small', 'Tschüss');
    bye.onclick = () => this.closePanel();
    acts.append(ask, bye);
    body.append(acts);
    $('#panel').className = 'panel wide';
    this.showPanel(`${sv.name} – Überlebende${['Ewa', 'Katrin', 'Lena', 'Greta', 'Anja', 'Zofia', 'Marta'].includes(sv.name) ? '' : 'r'}`, body);
  }

  private radioOpen = false;

  /** the radio: every broadcast you heard, newest first, and what to do next */
  openRadio() {
    const g = this.game, st = g.story;
    this.panel = 'pause';
    this.input.releaseAll();
    const body = el('div', 'radio');
    const obj = st.objective();
    if (obj) {
      const o = el('div', 'radio-goal');
      o.innerHTML = `${icon('ziel')}<span><small>Dein Ziel</small><b></b></span>`;
      o.querySelector('b')!.textContent = obj.text;
      body.append(o);
    }
    if (!g.hasItem('funkgeraet')) body.append(el('p', 'tip', 'Du hast kein Radio. Ohne Radio verpasst du die Funkmeldungen – Kurbelradios findest du manchmal bei Leichen.'));
    const list = el('div', 'radio-list');
    const heard = st.broadcasts.slice(0, st.heard);
    if (!heard.length) list.append(el('p', 'tip', 'Nur Rauschen … Der Notfunk sendet heute Morgen um halb neun.'));
    heard.slice().reverse().forEach((b, k) => {
      const idx = heard.length - 1 - k;
      const m = el('div', 'radio-msg' + (idx >= st.read ? ' new' : ''));
      const hh = Math.floor(b.hour), mm = Math.round((b.hour - hh) * 60);
      m.innerHTML = `<small>Tag ${b.day}, ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} Uhr</small><b></b><p></p>`;
      m.querySelector('b')!.textContent = b.title;
      m.querySelector('p')!.textContent = b.text;
      list.append(m);
    });
    body.append(list);
    if (st.heard > st.read) { g.stats.radio += st.heard - st.read; st.read = st.heard; }
    $('#panel').className = 'panel wide';
    this.showPanel('Notfunk – Kurbelradio', body);
    this.radioOpen = true;
    g.onSound('radio', g.player.x, g.player.y);
  }

  toast(text: string, kind: MsgKind = 'info') {
    const box = $('#toasts');
    // the same message again: count it instead of stacking it
    const same = [...box.children].find((c) => (c as HTMLElement).dataset.text === text) as HTMLElement | undefined;
    if (same) {
      const n = Number(same.dataset.n || 1) + 1;
      same.dataset.n = String(n);
      same.innerHTML = `${icon(TOAST_IC[same.dataset.kind as MsgKind])}<span>${text} ×${n}</span>`;
      same.classList.remove('fade');
      return;
    }
    const t = el('div', `toast ${kind}`, '');
    t.innerHTML = `${icon(TOAST_IC[kind])}<span></span>`;
    t.lastElementChild!.textContent = text;
    t.dataset.text = text;
    t.dataset.kind = kind;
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
    if (inp.consume('radio')) this.radioOpen ? this.closePanel() : this.openRadio();
    if (inp.consume('craft')) { if (this.panel === 'inv' && this.invTab === 'bauen') this.closePanel(); else { this.invTab = 'bauen'; this.openInv(); } }
    if (inp.consume('weapon')) this.cycleWeapon();
    for (let k = 0; k < 5; k++) if (inp.consume(`slot${k + 1}` as 'slot1')) this.useHot(k);
    this.target = g.findTarget();
    if (inp.consume('action')) {
      if (g.driving) g.exitVehicle();
      else if (this.panel === 'loot') this.closePanel();
      else if (this.target) {
        const items = g.interact(this.target);
        if (items) this.openLoot(this.target, items);
      } else if (g.player.weapon && ITEMS[g.player.weapon.id].kind === 'gun') {
        inp.press('reload');
      }
    }
    if (inp.consume('barricade') && this.target?.alt) g.altAction(this.target);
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
    this.tipT -= dt;
    if (this.tipT <= 0) { this.tipT = 1; this.checkTips(); }
    if (g.newlyExplored.length) {
      const fg = this.fog.getContext('2d')!;
      const W = g.world.W;
      for (const i of g.newlyExplored) fg.clearRect(i % W, Math.floor(i / W), 1, 1);
      g.newlyExplored.length = 0;
    }
    // vitals as rings: full is good
    const ring = (id: string, f: number) => {
      const e = $(id);
      const v = Math.max(0, Math.min(1, f));
      e.style.setProperty('--v', v.toFixed(3));
      e.classList.toggle('low', v < 0.3);
    };
    ring('#r-hp', p.hp / 100);
    ring('#r-food', 1 - p.hunger / 100);
    ring('#r-water', 1 - p.thirst / 100);
    ring('#r-energy', 1 - p.fatigue / 100);
    { const wi = $('#weather-ic'); if (wi.dataset.k !== g.weather) { wi.dataset.k = g.weather; wi.innerHTML = icon(WEATHER_ICON[g.weather]); } }
    $('#clock-time').textContent = g.clock();
    $('#clock-day').textContent = `Tag ${g.day}`;
    $('#place').textContent = this.placeName();
    { const kb = $('#kills'); if (kb.dataset.k !== String(p.kills)) { kb.dataset.k = String(p.kills); kb.innerHTML = `${icon('schaedel')}${p.kills}`; } }

    // what to do next
    const obj = g.story.objective();
    const ob = $('#objective');
    ob.hidden = !obj;
    if (obj) {
      let dir = '';
      if (!isNaN(obj.x)) {
        const dx = obj.x - p.x, dy = obj.y - p.y;
        const d = Math.hypot(dx, dy);
        // screen directions: up on the screen is world (-1, -1)
        const sa = Math.atan2(dx + dy, dx - dy);
        const names = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
        dir = ` · ${d < 1000 ? Math.round(d) : '>999'} m ${names[((Math.round(sa / (Math.PI / 4)) % 8) + 8) % 8]}`;
      }
      const txt = obj.text + dir;
      const ot = ob.querySelector('.obj-txt') as HTMLElement;
      if (ot.textContent !== txt) ot.textContent = txt;
      const urgent = g.story.shipActive || g.story.heliActive;
      ob.classList.toggle('urgent', urgent);
      if (!ob.querySelector('.obj-ic img')) (ob.querySelector('.obj-ic') as HTMLElement).innerHTML = icon('ziel');
    }
    $('#radio-badge').hidden = g.story.heard <= g.story.read;
    $('#b-radio').classList.toggle('ping', g.story.heard > g.story.read);

    const moods = g.moodles();
    const mkey = moods.map((m) => m.text).join('|');
    const mbox = $('#moodles');
    if (mbox.dataset.key !== mkey) {
      mbox.dataset.key = mkey;
      mbox.innerHTML = '';
      for (const m of moods) {
        const e = el('div', `moodle l${m.level}`);
        e.innerHTML = `${icon(m.icon)}<span>${m.text}</span>`;
        mbox.append(e);
      }
    }

    // weapon card: durability bar or bullets, or the car you drive
    const w = p.weapon;
    const ws = $('#weapon');
    let wkey = 'none';
    const car = g.driving;
    if (car) {
      wkey = `car|${Math.round(car.fuel * 100)}|${Math.round(car.hp)}|${Math.round(Math.abs(car.speed) * 3.6 * 2)}`;
      if (ws.dataset.key !== wkey) ws.innerHTML = `<span class="wi">${icon('auto')}</span><span class="wn"><b>${Math.round(Math.abs(car.speed) * 7.2)} km/h</b><small>Benzin ${Math.round(car.fuel * 100)} % · Zustand ${Math.round(car.hp)} %</small><span class="dur"><i class="${car.fuel < 0.15 ? 'bad' : car.fuel < 0.35 ? 'mid' : ''}" style="width:${Math.round(car.fuel * 100)}%"></i></span></span>`;
    } else if (w) {
      const d = ITEMS[w.id];
      if (d.kind === 'gun') {
        const pips = Array.from({ length: d.magazine! }, (_, k) => `<i class="${k < (w.loaded ?? 0) ? '' : 'off'}"></i>`).join('');
        wkey = `${w.id}|${w.loaded}|${g.count(d.ammo!)}|${p.reloadT > 0}`;
        if (ws.dataset.key !== wkey) ws.innerHTML = `<span class="wi">${icon(d.id)}</span><span class="wn"><b>${d.name}</b><small>${p.reloadT > 0 ? 'Lädt nach …' : `Reserve: ${g.count(d.ammo!)}`}</small><span class="ammo">${pips}</span></span>`;
      } else {
        const f = (w.dur ?? 1) / (d.durability ?? 1);
        wkey = `${w.id}|${Math.round(f * 100)}`;
        if (ws.dataset.key !== wkey) ws.innerHTML = `<span class="wi">${icon(d.id)}</span><span class="wn"><b>${d.name}</b><small>${Math.round(f * 100)} % Haltbarkeit</small><span class="dur"><i class="${f < 0.25 ? 'bad' : f < 0.5 ? 'mid' : ''}" style="width:${Math.round(f * 100)}%"></i></span></span>`;
      }
    } else if (ws.dataset.key !== wkey) {
      ws.innerHTML = `<span class="wi">${icon('faust')}</span><span class="wn"><b>Fäuste</b><small>${this.input.touchMode ? 'Antippen: Waffe wechseln' : 'Q: Waffe wechseln'}</small></span>`;
    }
    ws.dataset.key = wkey;
    { const ai = $('#b-attack-ic'); const k = w && ITEMS[w.id].kind === 'gun' ? 'schuss' : 'angriff'; if (ai.dataset.k !== k) { ai.dataset.k = k; ai.innerHTML = icon(k, 'ico tb-ic'); } }
    $('#b-reload').hidden = !(w && ITEMS[w.id].kind === 'gun');
    const cdMax = w ? ITEMS[w.id].cooldown ?? 0.5 : 0.5;
    $('#b-attack').style.setProperty('--cd', Math.max(0, Math.min(1, p.atkCd / cdMax)).toFixed(2));
    this.updateHotbar();

    // the action prompt
    const t = this.target;
    const touch = this.input.touchMode;
    document.body.classList.toggle('touch-ui', touch);
    const hint = $('#hint');
    let hkey = '';
    if (g.busy) hkey = `busy|${g.busy.label}`;
    else if (g.driving) hkey = `drive|${touch}`;
    else if (t && t.label) hkey = `${t.label}|${t.barricade ?? ''}|${touch}`;
    if (hint.dataset.key !== hkey) {
      hint.dataset.key = hkey;
      if (!hkey) hint.hidden = true;
      else {
        hint.hidden = false;
        if (g.busy) hint.innerHTML = `${icon('hammer')} ${g.busy.label}`;
        else if (g.driving) hint.innerHTML = touch ? `${icon('hand')} Aussteigen <span class="sep">|</span> ${icon('laden')} Hupe` : `<kbd>E</kbd> Aussteigen <span class="sep">|</span> <kbd>R</kbd> Hupe <span class="sep">|</span> Lenken mit WASD`;
        else hint.innerHTML = touch
          ? `${icon('hand')} ${t!.label}${t!.barricade ? ` <span class="sep">|</span> ${icon(t!.alt === 'force' ? 'brechstange' : t!.alt === 'push' || t!.alt === 'close' ? 'hand' : t!.alt === 'drive' ? 'auto' : t!.alt === 'home' ? 'haus' : 'hammer')} ${t!.barricade}` : ''}`
          : `<kbd>E</kbd> ${t!.label}${t!.barricade ? ` <span class="sep">|</span> <kbd>B</kbd> ${t!.barricade}` : ''}`;
      }
    }
    $('#b-action').classList.toggle('ready', !!t || !!g.driving);
    $('#b-reload').hidden = !(g.driving || (p.weapon && ITEMS[p.weapon.id].kind === 'gun'));
    {
      const rb = $('#b-reload'), mode = g.driving ? 'horn' : 'reload';
      if (rb.dataset.mode !== mode) { rb.dataset.mode = mode; rb.innerHTML = mode === 'horn' ? `<i>${icon('auto')}</i><small>Hupe</small>` : `<i>${icon('laden')}</i><small>Laden</small>`; }
      const ab = $('#b-action small');
      if (ab) ab.textContent = g.driving ? 'Aussteigen' : 'Benutzen';
    }
    $('#b-barricade').hidden = !t?.barricade;
    if (t?.alt) {
      const bb = $('#b-barricade');
      if (bb.dataset.alt !== t.alt) {
        bb.dataset.alt = t.alt;
        const [ic, lab] = t.alt === 'force' ? ['brechstange', 'Aufbrechen'] : t.alt === 'push' ? ['hand', 'Schieben'] : t.alt === 'drive' ? ['auto', 'Einsteigen'] : t.alt === 'close' ? ['hand', 'Schließen'] : t.alt === 'home' ? ['haus', 'Zuhause'] : ['hammer', 'Bretter'];
        bb.innerHTML = `<i>${icon(ic)}</i><small>${lab}</small>`;
      }
    }
    $('#touch').classList.toggle('show', touch);

    // minimap ~5x per second
    this.miniT -= dt;
    if (this.miniT <= 0) {
      this.miniT = 0.2;
      this.drawMinimap();
    }
    // keep the inventory/loot view fresh
    if (this.panel === 'inv' || this.panel === 'loot') {
      if (this.invKey() !== this.lastInvKey) this.refreshPanels();
    }
    if (this.panel === 'map') this.drawMap();
  }

  /** five quick slots: weapons, a bandage, the best food and the best drink */
  private hotItems(): (Item | null)[] {
    const inv = this.game.player.inv;
    const out: Item[] = [];
    const has = (id: string) => out.some((x) => x.id === id);
    const add = (it: Item | undefined) => { if (it && !has(it.id) && out.length < 5) out.push(it); };
    const p = this.game.player;
    if (p.weapon) add(p.weapon);
    for (const it of inv) if (['melee', 'gun'].includes(ITEMS[it.id].kind) && it !== p.weapon && out.filter((x) => ['melee', 'gun'].includes(ITEMS[x.id].kind)).length < 2) add(it);
    add(inv.find((i) => i.id === 'verband') ?? inv.find((i) => ITEMS[i.id].kind === 'med'));
    add(inv.find((i) => ITEMS[i.id].kind === 'throw'));
    const best = (kind: string, key: 'hunger' | 'thirst') => inv.filter((i) => ITEMS[i.id].kind === kind).sort((a, b) => (ITEMS[b.id][key] ?? 0) - (ITEMS[a.id][key] ?? 0))[0];
    add(best('food', 'hunger'));
    add(best('drink', 'thirst'));
    for (const it of inv) if (['food', 'drink', 'med'].includes(ITEMS[it.id].kind)) add(it);
    const slots: (Item | null)[] = [...out];
    while (slots.length < 5) slots.push(null);
    return slots;
  }

  private updateHotbar() {
    const g = this.game;
    this.hot = this.hotItems();
    const key = this.hot.map((it) => (it ? `${it.id}:${g.count(it.id)}:${it === g.player.weapon}` : '-')).join('|');
    if (key === this.hotKey) return;
    this.hotKey = key;
    const bar = $('#hotbar');
    bar.innerHTML = '';
    this.hot.forEach((it, k) => {
      const b = el('button', 'hot' + (it ? '' : ' empty') + (it && it === g.player.weapon ? ' equipped' : '')) as HTMLButtonElement;
      b.type = 'button';
      if (it) {
        const d = ITEMS[it.id];
        const n = g.count(it.id);
        b.innerHTML = `<span class="k">${k + 1}</span>${icon(d.id)}${n > 1 ? `<span class="q">${n}</span>` : ''}`;
        b.title = d.name;
      }
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); this.useHot(k); };
      bar.append(b);
    });
  }

  private useHot(k: number) {
    const it = this.hot[k];
    if (!it) return;
    const d = ITEMS[it.id];
    if (d.kind === 'melee' || d.kind === 'gun') {
      if (this.game.player.weapon !== it) { this.game.player.weapon = it; play('equip'); this.toast(`${d.name} ausgerüstet.`, 'info'); }
    } else this.game.useItem(it);
    this.hotKey = '';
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
    play('equip');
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
    g.drawImage(this.fog, -p.x, -p.y);
    // where to go, clamped to the edge
    const lim = span / 2 - 3;
    for (const m of this.game.story.markers()) {
      let dx = m.x - p.x, dy = m.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > lim) { dx *= lim / d; dy *= lim / d; }
      g.fillStyle = m.color;
      g.strokeStyle = '#fff';
      g.lineWidth = 0.4;
      g.beginPath(); g.arc(dx, dy, 1.6, 0, Math.PI * 2); g.fill(); g.stroke();
    }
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
    g.drawImage(this.fog, 0, 0, c.width, c.height);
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
    for (const m of this.game.story.markers()) {
      const x = m.x * s, y = m.y * s;
      g.fillStyle = m.color; g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(x, y, 7 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.6)';
      const tw = g.measureText(m.label).width;
      g.fillRect(x - tw / 2 - 4 * dpr, y - 26 * dpr, tw + 8 * dpr, 16 * dpr);
      g.fillStyle = '#fff';
      g.fillText(m.label, x, y - 14 * dpr);
    }
    w.pois.forEach((q, k) => {
      if (!this.game.knownPois.has(k)) return;
      const x = q.x * s, y = q.y * s;
      g.fillStyle = q.kind === 'lazarett' ? '#e8e4d8' : q.kind === 'heli' ? '#6a7a4a' : '#8a5a2a';
      g.strokeStyle = q.kind === 'lazarett' ? '#c0201a' : '#111'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.rect(x - 5 * dpr, y - 5 * dpr, 10 * dpr, 10 * dpr); g.fill(); g.stroke();
      if (q.kind === 'lazarett') { g.fillStyle = '#c0201a'; g.fillRect(x - 1 * dpr, y - 4 * dpr, 2 * dpr, 8 * dpr); g.fillRect(x - 4 * dpr, y - 1 * dpr, 8 * dpr, 2 * dpr); }
      const label = q.kind === 'jagd' ? 'Hochsitz' : q.name;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      const tw = g.measureText(label).width;
      g.fillRect(x - tw / 2 - 4 * dpr, y + 8 * dpr, tw + 8 * dpr, 16 * dpr);
      g.fillStyle = '#f0ead8';
      g.fillText(label, x, y + 20 * dpr);
    });
    for (const sv of this.game.survivors.list) {
      if (sv.dead || Math.hypot(sv.x - this.game.player.x, sv.y - this.game.player.y) > 30) continue;
      g.fillStyle = sv.hostile ? '#ff3030' : '#40c0ff';
      g.beginPath(); g.arc(sv.x * s, sv.y * s, 4 * dpr, 0, Math.PI * 2); g.fill();
    }
    if (w.sleigh) {
      const x = w.sleigh.x * s, y = w.sleigh.y * s;
      g.fillStyle = '#c0392b'; g.strokeStyle = '#f0d040'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(x, y, 6 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.55)';
      const tw = g.measureText('Absturz?').width;
      g.fillRect(x - tw / 2 - 4 * dpr, y + 8 * dpr, tw + 8 * dpr, 16 * dpr);
      g.fillStyle = '#ffd0c8';
      g.fillText('Absturz?', x, y + 20 * dpr);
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
    if ($('#panel').hidden) play('open');
    $('#panel').hidden = false;
  }

  closePanel() {
    this.radioOpen = false;
    if (this.loot) this.game.cleanPile(this.loot.i);
    this.panel = 'none';
    this.loot = null;
    if (!$('#panel').hidden) play('close');
    $('#panel').hidden = true;
    $('#panel').className = 'panel';
  }

  /** the tabs at the top of the backpack window */
  private invTabs() {
    const tabs = el('div', 'tabs inv-tabs');
    for (const [k, label] of [['rucksack', 'Rucksack'], ['bauen', 'Bauen'], ['faehigkeiten', 'Fähigkeiten']] as const) {
      const b = el('button', 'tab' + (this.invTab === k ? ' on' : ''), label);
      b.onclick = () => { this.invTab = k; this.lastInvKey = ''; this.refreshPanels(); };
      tabs.append(b);
    }
    return tabs;
  }

  private craftView() {
    const g = this.game;
    const box = el('div', 'recipes');
    for (const r of RECIPES) {
      const d = ITEMS[r.out];
      const problem = g.craftProblem(r);
      const locked = g.skill(r.skill) < r.level;
      const row = el('div', 'recipe' + (problem ? ' no' : '') + (locked ? ' locked' : ''));
      const needs = r.needs.map(([id, n]) => `<span class="${g.hasItem(id, n) ? 'have' : 'miss'}">${icon(id)}${n > 1 ? `×${n}` : ''}</span>`).join('');
      const tools = (r.tools ?? []).map((id) => `<span class="${g.hasItem(id) ? 'have' : 'miss'} tool">${icon(id)}</span>`).join('');
      row.innerHTML = `<span class="big-ic">${icon(r.out, 'ico big')}</span>
        <span class="txt"><b>${d.name}${r.qty > 1 ? ` ×${r.qty}` : ''}</b><small>${locked ? `Ab ${SKILLS[r.skill].name} Stufe ${r.level}` : d.desc ?? this.info(makeItem(r.out))}</small>
        <span class="needs">${needs}${tools ? `<i class="plus">Werkzeug:</i>${tools}` : ''}</span></span>`;
      const b = el('button', 'btn small' + (problem ? '' : ' primary'), problem ? (locked ? 'Gesperrt' : 'Fehlt') : 'Bauen') as HTMLButtonElement;
      b.disabled = !!problem;
      b.onclick = () => { g.craft(r); this.closePanel(); };
      row.append(b);
      box.append(row);
    }
    box.append(el('p', 'tip', 'Stoffreste findest du in Kommoden, Schränken und bei Leichen. Mit einer Axt kannst du Bäume fällen und bekommst Bretter.'));
    return box;
  }

  private skillsView() {
    const g = this.game;
    const box = el('div', 'skills');
    for (const id of SKILL_IDS) {
      const sk = SKILLS[id];
      const xp = g.player.skills?.[id] ?? 0;
      const lvl = levelOf(xp);
      const row = el('div', 'skill');
      const pips = Array.from({ length: 10 }, (_, k) => `<i class="${k < lvl ? 'on' : ''}"></i>`).join('');
      row.innerHTML = `<span class="big-ic">${icon(sk.icon, 'ico big')}</span>
        <span class="txt"><b>${sk.name} <em>Stufe ${lvl}</em></b><small>${sk.desc} · ${sk.perLevel}</small>
        <span class="pips">${pips}</span><span class="xpbar"><i style="width:${Math.round(levelProgress(xp) * 100)}%"></i></span></span>`;
      box.append(row);
    }
    const s = g.stats;
    const st = el('div', 'island-info stats-mini');
    st.innerHTML = `<div><span>Zombies erledigt</span><b>${s.kills}</b></div><div><span>Gebaut</span><b>${s.crafted}</b></div>
      <div><span>Durchsucht</span><b>${s.searched}</b></div><div><span>Gelaufen</span><b>${(s.distance / 1000).toFixed(1).replace('.', ',')} km</b></div>`;
    box.append(st);
    return box;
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
    c.onclick = (e) => {
      if (!this.mapTeleport) return;
      const r = c.getBoundingClientRect();
      const W = this.game.world.W;
      if (this.game.teleport(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * W)) { this.toast('Teleportiert.', 'good'); this.closePanel(); }
    };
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
        if (modsUnlocked()) btn('Mod-Menü', 'Nur für dich: Cheats und alle Gegenstände', () => this.openMods());
        btn('Speichern & Hauptmenü', 'Dein Spiel wird gespeichert', () => { g.save(); this.closePanel(); this.onQuit(); });
        content.append(info, list, el('p', 'help', `Dein Spiel wird alle 30 Sekunden automatisch gespeichert. · Version ${VERSION}`));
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

  /** the hidden mod menu: cheats, time, weather, teleports and every item */
  private openMods() {
    this.panel = 'pause';
    const g = this.game;
    const body = el('div', 'mods');
    const sec = (title: string) => { body.append(el('h3', 'mods-h', title)); const row = el('div', 'mods-row'); body.append(row); return row; };
    const toggles = sec('Schalter');
    const tog = (label: string, get: () => boolean, set: (v: boolean) => void) => {
      const b = el('button', 'mod-tog' + (get() ? ' on' : ''), label) as HTMLButtonElement;
      b.type = 'button';
      b.onclick = () => { set(!get()); b.classList.toggle('on', get()); };
      toggles.append(b);
    };
    tog('Unsterblich', () => g.mods.god, (v) => { g.mods.god = v; });
    tog('Unendlich Munition', () => g.mods.ammo, (v) => { g.mods.ammo = v; });
    tog('Kein Hunger & Durst', () => g.mods.needs, (v) => { g.mods.needs = v; });
    tog('Unsichtbar', () => g.mods.invisible, (v) => { g.mods.invisible = v; });
    tog('Superschnell', () => g.mods.fast, (v) => { g.mods.fast = v; });
    tog('Karte: Tippen = Teleport', () => this.mapTeleport, (v) => { this.mapTeleport = v; });
    const acts = sec('Aktionen');
    const act = (label: string, fn: () => void) => {
      const b = el('button', 'btn small', label) as HTMLButtonElement;
      b.type = 'button';
      b.onclick = fn;
      acts.append(b);
    };
    act('Voll heilen', () => g.modHeal());
    act('Zombies in der Nähe töten', () => g.modKillNear());
    act('Horde rufen', () => g.modHorde());
    act('Zum Schlitten', () => { if (g.world.sleigh && g.teleport(g.world.sleigh.x + 2, g.world.sleigh.y)) this.closePanel(); });
    act('Zum Startpunkt', () => { if (g.teleport(g.world.start.x, g.world.start.y)) this.closePanel(); });
    act('Karte öffnen', () => this.openMap());
    const time = sec('Zeit & Wetter');
    const tact = (label: string, fn: () => void) => { const b = el('button', 'btn small', label) as HTMLButtonElement; b.type = 'button'; b.onclick = () => { fn(); this.toast(label, 'info'); }; time.append(b); };
    tact('Morgen 8:00', () => g.setHour(8));
    tact('Mittag 13:00', () => g.setHour(13));
    tact('Abend 19:00', () => g.setHour(19));
    tact('Nacht 23:00', () => g.setHour(23));
    tact('Sonne', () => g.setWeather('klar'));
    tact('Regen', () => g.setWeather('regen'));
    tact('Nebel', () => g.setWeather('nebel'));
    const items = sec('Gegenstände (antippen = bekommen)');
    items.classList.add('grid');
    for (const id of Object.keys(ITEMS)) {
      const d = ITEMS[id];
      const t = el('button', 'tile') as HTMLButtonElement;
      t.type = 'button';
      t.title = d.name;
      t.innerHTML = icon(id);
      t.onclick = () => {
        const it = makeItem(id, d.kind === 'ammo' ? 24 : d.id === 'bretter' ? 5 : d.id === 'naegel' ? 20 : 1);
        if (it.loaded !== undefined) it.loaded = d.magazine;
        addItem(g.player.inv, it);
        g.onInvChange();
        this.toast(`${d.name} erhalten.`, 'good');
      };
      items.append(t);
    }
    $('#panel').className = 'panel wide';
    this.showPanel('Mod-Menü', body);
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
      case 'bag': return p.bag === it ? 'Abnehmen' : 'Anlegen';
      case 'tool': return it.id === 'geschenk' ? 'Auspacken' : it.id === 'funkgeraet' ? 'Zuhören' : it.id === 'notiz' ? 'Lesen' : it.id === 'benzin' ? 'Tanken' : it.id === 'saatgut' ? 'Pflanzen' : it.id === 'lagerfeuer' ? 'Anzünden' : it.id === 'klebeband' ? 'Flicken' : '';
      case 'throw': return 'Werfen';
      case 'wear': return Object.values(p.worn ?? {}).includes(it) ? 'Ausziehen' : 'Anziehen';
      case 'material': return it.id === 'panzerplatte' ? 'Einsetzen' : '';
      default: return '';
    }
  }

  private category(it: Item): 'essen' | 'medizin' | 'waffen' | 'sonst' {
    const k = ITEMS[it.id].kind;
    if (k === 'food' || k === 'drink') return 'essen';
    if (k === 'med') return 'medizin';
    if (k === 'melee' || k === 'gun' || k === 'ammo') return 'waffen';
    return 'sonst';
  }

  /** one item as a square tile */
  private tile(it: Item, onTap: () => void, selected = false) {
    const d = ITEMS[it.id];
    const p = this.game.player;
    const t = el('button', 'tile' + (selected ? ' sel' : '') + (p.weapon === it || p.bag === it || Object.values(p.worn ?? {}).includes(it) ? ' equipped' : '')) as HTMLButtonElement;
    t.type = 'button';
    t.title = d.name;
    let extra = '';
    if (it.qty > 1) extra += `<span class="q">${it.qty}</span>`;
    if (d.kind === 'gun') extra += `<span class="q">${it.loaded}/${d.magazine}</span>`;
    else if (it.dur !== undefined) extra += `<span class="d"><i style="width:${Math.round((it.dur / (d.durability ?? 1)) * 100)}%"></i></span>`;
    t.innerHTML = `${icon(d.id)}${extra}`;
    t.onclick = onTap;
    return t;
  }

  private info(it: Item) {
    const d = ITEMS[it.id];
    const parts: string[] = [];
    if (d.desc) parts.push(d.desc);
    if (d.hunger && d.hunger > 0) parts.push(`Hunger −${d.hunger}`);
    if (d.thirst && d.thirst > 0) parts.push(`Durst −${d.thirst}`);
    if (d.heal) parts.push(`Gesundheit +${d.heal}`);
    if (d.damage) parts.push(`Schaden ${d.damage}${d.pellets ? ` ×${d.pellets}` : ''}`);
    if (d.armor) parts.push(`Schutz ${Math.round(d.armor * 100)} %`);
    if (d.plates) parts.push(`Platten ${(it.plates ?? []).length}/${d.plates}`);
    if (d.slot) parts.push(`Trägt man am: ${SLOT_NAMES[d.slot]}`);
    if (d.kind === 'gun') parts.push(`${it.loaded}/${d.magazine} geladen`);
    else if (it.dur !== undefined) parts.push(`${Math.round((it.dur / (d.durability ?? 1)) * 100)} % Haltbarkeit`);
    parts.push(`${fmtKg(d.weight * it.qty)} kg`);
    return parts.join(' · ');
  }

  private weightBar() {
    const g = this.game;
    const f = g.weight() / g.capacity();
    const box = el('div', 'weight');
    box.innerHTML = `<span>${icon('rucksack')} ${fmtKg(g.weight())} / ${fmtKg(g.capacity())} kg</span><span class="bar2"><i class="${f > 1 ? 'over' : ''}" style="width:${Math.min(100, f * 100)}%"></i></span>`;
    return box;
  }

  /** a fingerprint of everything the backpack and loot windows show: they are rebuilt only when it changes */
  private invKey() {
    const p = this.game.player;
    return JSON.stringify(p.inv) + (this.loot ? JSON.stringify(this.loot.items) : '') + '|' + (p.weapon ? p.inv.indexOf(p.weapon) : -1) + '|' + (p.bag ? p.inv.indexOf(p.bag) : -1) + '|' + Object.entries(p.worn ?? {}).map(([k, it]) => k + (it ? p.inv.indexOf(it) : -1)).join() + '|' + this.invTab + (this.invTab === 'faehigkeiten' ? JSON.stringify(p.skills ?? {}).length : '');
  }

  refreshPanels() {
    const g = this.game;
    const p = g.player;
    this.lastInvKey = this.invKey();
    if (this.selected && !p.inv.includes(this.selected)) this.selected = null;
    if (this.panel === 'inv' && this.invTab !== 'rucksack') {
      const body = el('div', 'inv');
      body.append(this.invTabs());
      body.append(this.invTab === 'bauen' ? this.craftView() : this.skillsView());
      this.showPanel(this.invTab === 'bauen' ? 'Bauen' : 'Fähigkeiten', body);
    } else if (this.panel === 'inv') {
      const body = el('div', 'inv');
      body.append(this.invTabs());
      // what you wear: weapon in hand and the bag on your back
      const gear = el('div', 'gear');
      const slot = (label: string, it: Item | null | undefined, empty: string, sub: string) => {
        const b = el('button', 'gear-slot' + (it ? '' : ' none') + (it && it === this.selected ? ' sel' : '')) as HTMLButtonElement;
        b.type = 'button';
        b.innerHTML = `<span class="gi">${it ? icon(it.id) : icon(label === 'Waffe' ? 'faust' : 'plastiktuete', 'ico ghost')}</span><span class="gt"><small>${label}</small><b>${it ? ITEMS[it.id].name : empty}</b><small>${sub}</small></span>`;
        if (it) b.onclick = () => { this.selected = it; this.refreshPanels(); };
        return b;
      };
      const w = p.weapon;
      gear.append(
        slot('Waffe', w, 'Fäuste', w ? (ITEMS[w.id].kind === 'gun' ? `${w.loaded}/${ITEMS[w.id].magazine} Schuss` : `${Math.round(((w.dur ?? 1) / (ITEMS[w.id].durability ?? 1)) * 100)} % Haltbarkeit`) : 'Keine Waffe'),
        slot('Tasche', p.bag, 'Keine Tasche', p.bag ? `+${ITEMS[p.bag.id].capacity} kg Platz` : 'Finde eine Tasche: mehr Platz'),
      );
      const wornSub = (it: Item | undefined) => {
        if (!it) return 'leer';
        const d = ITEMS[it.id];
        const bits: string[] = [];
        if (d.armor || it.plates?.length) bits.push(`${Math.round(((d.armor ?? 0) + (it.plates ?? []).filter((x) => x > 0).length * 0.2) * 100)} % Schutz`);
        if (d.plates) bits.push(`${(it.plates ?? []).length}/${d.plates} Platten`);
        if (d.capacity) bits.push(`+${d.capacity} kg`);
        return bits.join(' · ') || 'Kleidung';
      };
      for (const sl of ['kopf', 'jacke', 'weste', 'hose'] as WearSlot[]) {
        const it = p.worn?.[sl];
        const b = slot(SLOT_NAMES[sl], it, '—', wornSub(it));
        b.classList.add('wear');
        if (!it) b.querySelector('.gi')!.innerHTML = icon(sl === 'kopf' ? 'bauhelm' : sl === 'jacke' ? 'regenjacke' : sl === 'weste' ? 'schutzweste' : 'cargohose', 'ico ghost');
        gear.append(b);
      }
      body.append(gear);
      const arm = g.armor();
      if (arm > 0) body.append(el('div', 'armor-line', `${icon('schutzweste')} Schutz gegen Bisse und Schläge: <b>${Math.round(arm * 100)} %</b>`));
      body.append(this.weightBar());
      const cats = el('div', 'cats');
      for (const [k, label] of [['alle', 'Alles'], ['essen', 'Essen & Trinken'], ['medizin', 'Medizin'], ['waffen', 'Waffen'], ['sonst', 'Sonstiges']] as const) {
        const c = el('button', 'cat' + (this.invCat === k ? ' on' : ''), label);
        c.onclick = () => { this.invCat = k; this.refreshPanels(); };
        cats.append(c);
      }
      const sort = el('button', 'btn small sort', 'Sortieren');
      sort.onclick = () => {
        const order = { waffen: 0, medizin: 1, essen: 2, sonst: 3 };
        p.inv.sort((a, b) => order[this.category(a)] - order[this.category(b)] || ITEMS[a.id].name.localeCompare(ITEMS[b.id].name));
        g.onInvChange();
        this.refreshPanels();
      };
      const wrow = body.lastElementChild as HTMLElement;
      wrow.append(sort);
      body.append(cats);
      // like DayZ: every piece you wear is its own container, filled in order
      const wornSet = new Set<Item>([...(Object.values(p.worn ?? {}) as Item[]), ...(p.bag ? [p.bag] : [])]);
      const boxes: { name: string; cap: number; items: Item[]; used: number }[] = [{ name: 'Hosentaschen & Hände', cap: 9, items: [], used: 0 }];
      for (const sl of ['hose', 'jacke', 'weste'] as WearSlot[]) {
        const it = p.worn?.[sl];
        if (it && ITEMS[it.id].capacity) boxes.push({ name: ITEMS[it.id].name, cap: ITEMS[it.id].capacity!, items: [], used: 0 });
      }
      if (p.bag) boxes.push({ name: ITEMS[p.bag.id].name, cap: ITEMS[p.bag.id].capacity ?? 0, items: [], used: 0 });
      for (const it of p.inv) {
        if (wornSet.has(it)) continue;
        const w2 = itemWeight(it);
        const box = boxes.find((b) => b.used + w2 <= b.cap + 0.001) ?? boxes[boxes.length - 1];
        box.items.push(it); box.used += w2;
      }
      let any = false;
      for (const box of boxes) {
        const shown = box.items.filter((it) => this.invCat === 'alle' || this.category(it) === this.invCat);
        const sec = el('div', 'box-sec');
        const f = box.used / box.cap;
        sec.append(el('div', 'box-head', `<b>${box.name}</b><span class="bar2"><i class="${f > 1 ? 'over' : ''}" style="width:${Math.min(100, f * 100)}%"></i></span><small>${fmtKg(box.used)} / ${fmtKg(box.cap)} kg</small>`));
        const grid = el('div', 'grid');
        for (const it of shown) grid.append(this.tile(it, () => { this.selected = it; this.refreshPanels(); }, it === this.selected));
        const slots = Math.max(5, Math.ceil(Math.max(shown.length, Math.round(box.cap / 2)) / 5) * 5);
        for (let k = shown.length; k < Math.min(slots, 15); k++) grid.append(el('div', 'tile empty-slot'));
        sec.append(grid);
        body.append(sec);
        any = true;
      }
      if (!any) body.append(el('div', 'tip', 'Leer.'));
      // the chosen item and what to do with it
      const it = this.selected;
      const det = el('div', 'detail' + (it ? '' : ' none'));
      if (!it) det.textContent = p.inv.length ? 'Tippe auf einen Gegenstand.' : 'Dein Rucksack ist leer. Durchsuche Schränke, Autos und Leichen.';
      else {
        const d = ITEMS[it.id];
        det.innerHTML = `<span class="big-ic">${icon(d.id, 'ico big')}</span><span class="txt"><b>${d.name}${it.qty > 1 ? ` ×${it.qty}` : ''}</b><small>${this.info(it)}</small></span>`;
        const acts = el('span', 'acts');
        const u = this.useLabel(it);
        if (u) {
          const b = el('button', 'btn small primary', u);
          b.onclick = () => { const k = ITEMS[it.id].kind; g.useItem(it); if (k === 'throw' || it.id === 'funkgeraet') this.closePanel(); };
          acts.append(b);
        }
        const drop = el('button', 'btn small', 'Ablegen');
        drop.onclick = () => { g.drop(it); this.selected = null; };
        acts.append(drop);
        det.append(acts);
      }
      body.append(det);
      this.showPanel('Rucksack', body);
    } else if (this.panel === 'loot' && this.loot) {
      const lt = this.loot;
      const body = el('div', 'inv');
      const cols = el('div', 'loot-cols');
      const left = el('div', 'loot-col');
      const h = el('h3', '', `${lt.name}`);
      if (lt.items.length) {
        const all = el('button', 'btn small primary', 'Alles nehmen');
        all.onclick = () => { for (const it of [...lt.items]) g.take(lt.items, it, lt.i); };
        h.append(all);
      }
      left.append(h);
      const lg = el('div', 'grid');
      for (const it of [...lt.items]) lg.append(this.tile(it, () => g.take(lt.items, it, lt.i)));
      if (!lt.items.length) lg.append(el('div', 'tip', 'Leer.'));
      left.append(lg);
      const right = el('div', 'loot-col');
      const full = g.weight() > g.capacity();
      right.append(el('h3', '', `${p.bag ? ITEMS[p.bag.id].name : 'Deine Taschen'} <small class="${full ? 'over' : ''}">${fmtKg(g.weight())} / ${fmtKg(g.capacity())} kg</small>`));
      const rg = el('div', 'grid');
      for (const it of [...p.inv]) rg.append(this.tile(it, () => g.put(lt.items, it)));
      if (!p.inv.length) rg.append(el('div', 'tip', 'Leer.'));
      right.append(rg);
      cols.append(left, right);
      body.append(cols, el('p', 'tip', 'Antippen zum Nehmen oder Hineinlegen'));
      this.showPanel(`Durchsuchen: ${lt.name}`, body);
    }
  }
}
