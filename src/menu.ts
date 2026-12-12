// Main menu, new-game options, settings and the how-to-play page.

import {
  settings, setSetting, resetSettings, modsUnlocked, setModsUnlocked, Settings, GameOptions, DEFAULT_OPTIONS, DIFFICULTY, Difficulty, StartTime,
} from './settings';
import { LEVEL_NAMES, currentLevel } from './quality';
import { ACHIEVEMENTS, unlockedAchievements } from './progress';
import { icon } from './icons';
import {
  character, setCharacter, drawPreview, SKINS, HAIR_COLORS, SHIRTS, PANTS, HAIR_NAMES, BEARD_NAMES, HairStyle, Beard, JOBS, Job,
} from './character';

/** shown in the menus, so you can tell which build you are playing */
export const VERSION = '3.0 · Feuer, Rüstung & Überlebende';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** a row of buttons where exactly one is chosen */
function segmented<T extends string | number>(label: string, value: T, choices: [T, string][], onPick: (v: T) => void, note?: (v: T) => string) {
  const row = el('div', 'opt');
  const lab = el('div', 'opt-label', label);
  const seg = el('div', 'seg');
  const hint = el('div', 'opt-note');
  const paint = (v: T) => {
    for (const b of seg.children) b.classList.toggle('on', (b as HTMLElement).dataset.v === String(v));
    if (note) hint.textContent = note(v);
  };
  for (const [v, text] of choices) {
    const b = el('button', 'seg-btn', text);
    b.type = 'button';
    b.dataset.v = String(v);
    b.onclick = () => { onPick(v); paint(v); };
    seg.append(b);
  }
  row.append(lab, seg);
  if (note) row.append(hint);
  paint(value);
  return row;
}

/** an on/off switch */
function toggle(label: string, desc: string, value: boolean, onChange: (v: boolean) => void) {
  const row = el('label', 'opt toggle');
  const text = el('div', 'opt-text');
  text.append(el('div', 'opt-label', label), el('div', 'opt-note', desc));
  const sw = el('input');
  sw.type = 'checkbox';
  sw.checked = value;
  sw.onchange = () => onChange(sw.checked);
  const knob = el('span', 'switch');
  row.append(text, sw, knob);
  return row;
}

export function buildSettings(): HTMLElement {
  const box = el('div', 'settings');
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setSetting(k, v);
  box.append(el('h3', '', 'Grafik'));
  box.append(segmented('Stil', settings.style, [['3d', '3D (PS2-Stil)'], ['2d', 'Klassisch 2D']], set('style'),
    (v) => (v === '3d' ? 'Echte 3D-Grafik wie auf der PlayStation 2. Beim Wechseln lädt das Spiel kurz neu, dein Spiel bleibt gespeichert.' : 'Die gezeichnete Grafik von vorher. Für sehr alte Geräte.')));
  box.append(segmented('Qualität', settings.quality, [['auto', 'Auto'], ['niedrig', 'Niedrig'], ['mittel', 'Mittel'], ['hoch', 'Hoch'], ['ultra', 'Ultra']], set('quality'),
    (v) => v === 'auto'
      ? `Passt sich deinem Gerät an. Gerade: ${LEVEL_NAMES[currentLevel()]}. Wird automatisch niedriger, wenn es ruckelt.`
      : { niedrig: 'Für schwache Handys: weniger Pixel, keine Schatten, kein Wind.', mittel: 'Wind, Wasser, Wolken und Regen. Gut für die meisten Handys.', hoch: 'Echte Schatten, Grasbüschel, Feuerschein. Für neue Handys und PCs.', ultra: 'Alles an, dazu Filmkorn und mehr Regen. Für starke PCs.' }[v]));
  box.append(el('h3', '', 'Ton'));
  box.append(segmented('Lautstärke', settings.sound, [['aus', 'Aus'], ['leise', 'Leise'], ['normal', 'Normal'], ['laut', 'Laut']], set('sound')));
  box.append(segmented('Musik', settings.music, [['aus', 'Aus'], ['leise', 'Leise'], ['normal', 'Normal']], set('music')));
  box.append(el('h3', '', 'Bild'));
  box.append(segmented('Zoom', settings.zoom, [['nah', 'Nah'], ['normal', 'Normal'], ['weit', 'Weit']], set('zoom')));
  box.append(segmented('Nächte', settings.nights, [['hell', 'Hell'], ['normal', 'Normal'], ['dunkel', 'Stockdunkel']], set('nights'),
    (v) => (v === 'dunkel' ? 'Ohne Taschenlampe siehst du fast nichts. Gruselig!' : v === 'hell' ? 'Nachts siehst du weiter.' : 'Nachts wird es dunkel, eine Taschenlampe hilft.')));
  box.append(toggle('Bildschirmwackeln', 'Bei Treffern und Schüssen wackelt das Bild.', settings.shake, set('shake')));
  box.append(segmented('Blut & Gore', settings.gore, [['aus', 'Aus'], ['normal', 'Normal'], ['extrem', 'Extrem']], set('gore'),
    (v) => (v === 'extrem' ? 'Blutfontänen, abgetrennte Köpfe und Körperteile, Blut auf dem Bildschirm.' : v === 'normal' ? 'Blutspritzer und Blutlachen.' : 'Kein Blut.')));
  box.append(el('h3', '', 'Handy-Steuerung'));
  box.append(segmented('Buttons', settings.buttons, [['klein', 'Klein'], ['normal', 'Normal'], ['gross', 'Groß']], set('buttons')));
  box.append(toggle('Linkshänder', 'Buttons links, Joystick rechts.', settings.leftHanded, set('leftHanded')));
  box.append(el('h3', '', 'Anzeige'));
  box.append(toggle('Hinweise', 'Zeigt, was du gerade benutzen kannst, und Tipps am Anfang.', settings.hints, set('hints')));
  box.append(toggle('Intro beim Start', 'Die Anfangsszene mit dem Zombie-Kopf zeigen.', settings.intro, set('intro')));
  box.append(toggle('FPS anzeigen', 'Bilder pro Sekunde oben links.', settings.fps, set('fps')));
  const reset = el('button', 'btn small', 'Alles zurücksetzen');
  reset.type = 'button';
  reset.onclick = () => {
    resetSettings();
    box.replaceWith(buildSettings());
  };
  const r = el('div', 'row');
  r.append(reset);
  box.append(r);
  return box;
}

export function buildHelp(): HTMLElement {
  const box = el('div', 'help-page');
  box.innerHTML = `
    <h3>Ziel</h3>
    <p>Überlebe auf der Insel Nadeschda, bis die Rettung kommt. Hör dir mit deinem <b>Kurbelradio</b> den Notfunk an: Er verrät dir, wann und wo ein Schiff anlegt. Verpasst du es, gibt es noch eine letzte Chance. Durchsuche Häuser, baue Waffen, verbarrikadiere dich und meide die Horden.</p>
    <h3>Steuerung</h3>
    <table>
      <tr><td>Laufen · Rennen</td><td>WASD / Pfeiltasten · Shift · Handy: Joystick · Rennen (macht Lärm!)</td></tr>
      <tr><td>Angreifen</td><td>Linksklick / Leertaste · Handy: roter Knopf (zielt automatisch)</td></tr>
      <tr><td>Benutzen</td><td>E · Handy: Hand (Türen, Fenster, Klettern, Schränke, Betten, Bäume)</td></tr>
      <tr><td>Zweite Aktion</td><td>B · Handy: Knopf daneben (Verbarrikadieren, Aufbrechen, Möbel schieben)</td></tr>
      <tr><td>Rucksack · Bauen · Karte</td><td>I · C · M · Handy: Rucksack-Knopf (Reiter „Bauen“) · Karte</td></tr>
      <tr><td>Radio</td><td>N oder Ziel-Anzeige antippen · Handy: Radio-Knopf</td></tr>
      <tr><td>Schnellleiste</td><td>1–5 · Handy: antippen (Waffen, Verband, Essen, Wurfwaffen)</td></tr>
      <tr><td>Waffe wechseln · Nachladen</td><td>Q · R</td></tr>
      <tr><td>Pause</td><td>Esc · Handy: Pause-Knopf</td></tr>
    </table>
    <h3>Tipps</h3>
    <ul>
      <li>Zombies hören Lärm: Rennen, Schüsse und Hämmern locken sie an. Ein geworfener <b>Wecker</b> lockt sie weg.</li>
      <li>Ein <b>Molotow-Cocktail</b> (Wodka + Stoffreste) setzt eine ganze Gruppe in Brand – geh nicht selbst ins Feuer.</li>
      <li>Ein Biss ist tödlich. Kratzer bluten – benutze sofort einen Verband. Aus Stoffresten baust du neue.</li>
      <li>Durch offene Fenster musst du klettern. An kaputten Fenstern kannst du dich schneiden.</li>
      <li>Schieb einen Schrank vor die Tür: Ein einzelner Zombie kommt dann nicht mehr durch.</li>
      <li>Abgeschlossene Türen brichst du mit der Brechstange leise auf, mit Axt oder Tritten laut.</li>
      <li>Mit einer Axt fällst du Bäume und bekommst Bretter.</li>
      <li>Fähigkeiten werden durch Benutzen besser: Kämpfe, baue, verbinde dich, renne und schleiche.</li>
      <li>Alle drei Nächte zieht eine Horde umher. Sei vor 23 Uhr in Sicherheit.</li>
      <li>Roter Rauch bedeutet eine Versorgungskiste.</li>
      <li>Manche Autos springen noch an: einsteigen mit B, tanken mit Benzinkanistern – Zapfsäulen stehen in den Städten. Überfahren hilft, Hupen lockt an.</li>
      <li>Ein streunender Hund lässt sich mit Fleisch oder Wurst zähmen. Er beißt Zombies und knurrt, wenn Gefahr naht.</li>
      <li>Mirek, ein Überlebender im Dorf, tauscht Vorräte – und braucht Antibiotika für seine Enkelin.</li>
      <li>Der Militärposten hat Waffen und Granaten, aber auch viele tote Soldaten.</li>
      <li>Tiere jagen, zerlegen, am Lagerfeuer braten; Saatkartoffeln auf Feldern pflanzen und nach zwei Tagen ernten.</li>
      <li>Krähen fliegen kreischend auf, wenn du ihnen zu nah kommst – das lockt Zombies an.</li>
      <li>Ein Bett kannst du mit B als Zuhause markieren. Klebeband flickt kaputte Waffen.</li>
      <li>Wähle im Charakter-Editor einen Beruf: Er bringt Fähigkeiten und Ausrüstung mit.</li>
      <li>Am Strand liegt ein kaputtes Fischerboot. Mit 2 Motorteilen, 2 Benzinkanistern und einem Hammer kannst du es reparieren – und selbst fliehen.</li>
    </ul>`;
  return box;
}

export interface MenuHandlers {
  hasSave: () => boolean;
  onContinue: () => void;
  onStart: (opts: GameOptions, seed: number) => void;
}

/** the title screen with its pages */
export class Menu {
  private body: HTMLElement;
  private opts: GameOptions;
  private seedText = '';

  constructor(private root: HTMLElement, private h: MenuHandlers) {
    this.body = root.querySelector('#menu-body') as HTMLElement;
    let saved: Partial<GameOptions> = {};
    try { saved = JSON.parse(localStorage.getItem('projekt-hope-newgame') || '{}'); } catch { /* none */ }
    this.opts = { ...DEFAULT_OPTIONS, ...saved };
    this.main();
    this.secretTaps();
  }

  /** tap the H of HOPE in the logo 15 times to unlock (or hide) the mod menu */
  private secretTaps() {
    const logo = this.root.querySelector('.logo-svg') as SVGSVGElement | null;
    if (!logo) return;
    let taps = 0, last = 0;
    logo.addEventListener('pointerdown', (e) => {
      const r = logo.getBoundingClientRect();
      // the logo keeps its 600 × 300 shape; HOPE spans x 95–505, the H is the first quarter
      const k = Math.min(r.width / 600, r.height / 300);
      const ox = r.left + (r.width - 600 * k) / 2, oy = r.top + (r.height - 300 * k) / 2;
      const x = (e.clientX - ox) / k, y = (e.clientY - oy) / k;
      if (x < 90 || x > 205 || y < 150 || y > 275) { taps = 0; return; }
      const now = performance.now();
      if (now - last > 2500) taps = 0;
      last = now;
      if (++taps < 15) return;
      taps = 0;
      const on = !modsUnlocked();
      setModsUnlocked(on);
      this.secretNote(on ? 'Mod-Menü freigeschaltet. Du findest es im Spiel im Pausemenü.' : 'Mod-Menü wieder versteckt.');
    });
  }

  private secretNote(text: string) {
    const n = el('div', 'secret-note', text);
    this.root.querySelector('.menu')?.append(n);
    setTimeout(() => n.classList.add('out'), 3200);
    setTimeout(() => n.remove(), 4000);
  }

  show() {
    this.root.hidden = false;
    this.main();
  }

  private page(title: string | null, content: HTMLElement, back = true) {
    this.body.innerHTML = '';
    if (title) {
      const head = el('div', 'menu-head');
      if (back) {
        const b = el('button', 'btn back', '‹ Zurück');
        b.type = 'button';
        b.onclick = () => this.main();
        head.append(b);
      }
      head.append(el('h2', '', title));
      this.body.append(head);
    }
    this.body.append(content);
    this.root.querySelector('.menu')?.scrollTo(0, 0);
  }

  main() {
    const box = el('div', 'menu-main');
    const story = el('p', 'story');
    story.innerHTML = 'Vor drei Tagen erreichte die Seuche die Insel. Die Fähre aus Kaltenmost kommt nicht mehr, das Radio schweigt. ' +
      'Zwischen Fachwerkhäusern, Holzhütten und Zwiebeltürmen wandern die Toten.<br><b>Nadeschda</b> heißt <i>Hoffnung</i>. Mehr hast du nicht.';
    const list = el('div', 'menu-list');
    const btn = (text: string, sub: string, fn: () => void, primary = false) => {
      const b = el('button', 'menu-btn' + (primary ? ' primary' : ''));
      b.type = 'button';
      b.append(el('b', '', text), el('small', '', sub));
      b.onclick = fn;
      list.append(b);
    };
    if (this.h.hasSave()) btn('Weiterspielen', 'Dein gespeichertes Spiel', () => this.h.onContinue(), true);
    btn('Neues Spiel', 'Schwierigkeit, Startzeit und Insel wählen', () => this.newGame(), !this.h.hasSave());
    btn('Charakter', character.name ? `${character.name} anpassen` : 'Aussehen deines Überlebenden', () => this.characterPage());
    btn('Einstellungen', 'Bild, Nächte, Handy-Steuerung', () => this.page('Einstellungen', buildSettings()));
    const got = unlockedAchievements();
    btn('Erfolge', `${got.size} von ${ACHIEVEMENTS.length} freigeschaltet`, () => this.achievementsPage());
    btn('Was ist neu?', `Alles aus Version ${VERSION.split(' ')[0]}`, () => this.newsPage());
    btn('Anleitung', 'Steuerung und Tipps zum Überleben', () => this.page('Anleitung', buildHelp()));
    box.append(story, list);
    const foot = el('p', 'help', 'Tipp fürs iPhone: in Safari öffnen, Teilen → „Zum Home-Bildschirm“ für Vollbild.');
    foot.append(document.createElement('br'), `Version ${VERSION}`);
    box.append(foot);
    this.page(null, box, false);
  }

  private newsPage() {
    const box = el('div', 'help-page news');
    box.innerHTML = `
      <h3>Neu in 3.0</h3>
      <ul>
        <li><b>Feuer:</b> Benzinkanister ausschütten (ohne Auto in der Nähe benutzen) und mit dem <b>Feuerzeug</b> anzünden. Möbel, Türen und ganze <b>Häuser brennen nieder</b> – zurück bleibt eine Ruine.</li>
        <li><b>Leichen:</b> Manche Tote zucken und <b>stehen wieder auf</b>. Mit B kannst du ihnen vorher den <b>Kopf zertrümmern</b>. Mehr Blut, blutige Fußspuren.</li>
        <li><b>Neue Zombies:</b> Sprinter, Spucker (Säure), Aufgedunsene (platzen), Brennende, Feuerwehrleute (feuerfest), Sturmpolizei (gepanzert – nur Schüsse helfen), Braut und Priester.</li>
        <li><b>Rüstung:</b> Helme, Lederjacke, Feldjacke, Cargohose, Schutzweste und <b>Plattenträger mit Panzerplatten</b>. Rüstung fängt Bisse ab, nutzt sich ab und ist am Charakter zu sehen.</li>
        <li><b>Taschen wie in DayZ:</b> Jedes Kleidungsstück hat eigene Taschen. Im Rucksack siehst du jedes Fach mit seinem Platz.</li>
        <li><b>Andere Überlebende:</b> Freundliche Leute kämpfen gegen Zombies, tauschen und verraten dir Orte. <b>Plünderer</b> schießen auf dich. Wer gebissen stirbt, steht wieder auf.</li>
        <li><b>Neue Orte:</b> Feldlazarett, Hubschrauberwrack und Hochsitze mit eigener Beute.</li>
        <li><b>Besondere Tage:</b> KEINE HOFFNUNG (Horde, schnellere Tote), Nebeltag, Hitzewelle, Kältewelle, Plünderer-Tag und Glückstag.</li>
        <li><b>Animationen:</b> vier Arten zu sterben, Zombies taumeln bei Treffern zurück, du zuckst bei Schaden zusammen, Schlag-Spur bei Schwüngen. Knöpfe am Handy vibrieren und reagieren beim Drücken.</li>
      </ul>
      <h3>Ein Ziel: die Rettung</h3>
      <ul>
        <li><b>Kurbelradio:</b> Der Notfunk meldet sich über die Tage – mit einem Evakuierungsschiff und einer letzten Chance per Hubschrauber. Ziel-Anzeige oben rechts, Taste N.</li>
        <li><b>Zweiter Weg:</b> Repariere das Fischerboot am Strand mit Motorteilen und Benzin.</li>
        <li><b>Ereignisse:</b> Versorgungsabwürfe mit rotem Rauch, Hubschrauber-Überflüge, Horden in Blutmond-Nächten, Gewitter und Schnee.</li>
      </ul>
      <h3>Überleben</h3>
      <ul>
        <li><b>Fähigkeiten</b> (Nahkampf, Schießen, Zimmern, Erste Hilfe, Fitness, Schleichen) und <b>Berufe</b> im Charakter-Editor.</li>
        <li><b>Bauen</b> (Taste C): Verbände, Molotow, Speer, Nagelschläger, Bogen, Pfeile, Lagerfeuer und mehr.</li>
        <li><b>Jagen und kochen:</b> Hirsche und Hasen, Fleisch am Lagerfeuer braten. <b>Ackerbau:</b> Kartoffeln pflanzen und ernten.</li>
        <li><b>Ein Hund</b> als Begleiter – mit Futter zähmen.</li>
        <li><b>Mirek</b>, ein Händler mit Nebenaufgabe, und ein <b>Militärposten</b> voller Waffen und toter Soldaten.</li>
      </ul>
      <h3>Kampf und Fahrzeuge</h3>
      <ul>
        <li><b>Autos fahren</b> (Taste B zum Einsteigen), Benzin an Zapfsäulen, Zombies überfahren.</li>
        <li><b>Wurfwaffen:</b> Molotow-Cocktail, Handgranate, Wecker zum Ablenken. <b>Bogen</b> als leise Fernwaffe.</li>
        <li>Neue Zombies: <b>Schreier</b> alarmiert alle, <b>Riese</b> bricht Türen ein. Arme können abgeschlagen werden.</li>
      </ul>
      <h3>Außerdem</h3>
      <ul>
        <li>Karte mit Erkundungs-Nebel, 18 Notizen, 29 Erfolge, Statistiken, Musik, Tageskarten, Krähen, Klebeband, Wasser mit Wellen.</li>
        <li><b>Controller</b> am PC: linker Stick laufen, rechter Stick zielen, RT angreifen, A benutzen, B zweite Aktion, X laden, Y Rucksack, Start Pause.</li>
      </ul>`;
    this.page('Was ist neu?', box);
  }

  private achievementsPage() {
    const got = unlockedAchievements();
    const box = el('div', 'ach-list');
    for (const a of ACHIEVEMENTS) {
      const row = el('div', 'ach-row' + (got.has(a.id) ? ' on' : ''));
      row.innerHTML = `${icon(got.has(a.id) ? 'pokal' : 'schaedel')}<span><b></b><small></small></span>`;
      row.querySelector('b')!.textContent = a.name;
      row.querySelector('small')!.textContent = a.desc;
      box.append(row);
    }
    this.page(`Erfolge (${got.size}/${ACHIEVEMENTS.length})`, box);
  }

  private characterPage() {
    const box = el('div', 'char');
    const stage = el('div', 'char-stage');
    const cv = el('canvas', 'char-preview');
    stage.append(cv);
    let alive = true;
    const t0 = performance.now();
    const anim = () => {
      if (!alive || !cv.isConnected) return;
      drawPreview(cv, character, (performance.now() - t0) / 1000);
      requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
    const opts = el('div', 'settings char-opts');
    const nameRow = el('div', 'opt');
    nameRow.append(el('div', 'opt-label', 'Name'));
    const nameIn = el('input', 'text-in');
    nameIn.type = 'text';
    nameIn.maxLength = 18;
    nameIn.placeholder = 'Wie heißt du?';
    nameIn.value = character.name;
    nameIn.oninput = () => setCharacter({ name: nameIn.value.trim() });
    nameRow.append(nameIn);
    const swatches = (label: string, value: string, list: string[], pick: (c: string) => void) => {
      const row = el('div', 'opt');
      row.append(el('div', 'opt-label', label));
      const sw = el('div', 'swatches');
      for (const c of list) {
        const b = el('button', 'swatch' + (c === value ? ' on' : ''));
        b.type = 'button';
        b.style.background = c;
        b.onclick = () => { pick(c); for (const x of sw.children) x.classList.toggle('on', x === b); };
        sw.append(b);
      }
      row.append(sw);
      return row;
    };
    const jobRow = el('div', 'opt');
    jobRow.append(el('div', 'opt-label', 'Beruf'));
    const jobSel = el('select', 'text-in') as HTMLSelectElement;
    for (const k of Object.keys(JOBS) as Job[]) { const o = el('option', '', JOBS[k].name); o.value = k; jobSel.append(o); }
    jobSel.value = character.job;
    const jobNote = el('div', 'opt-note', JOBS[character.job].desc);
    jobSel.onchange = () => { setCharacter({ job: jobSel.value as Job }); jobNote.textContent = JOBS[jobSel.value as Job].desc; };
    jobRow.append(jobSel, jobNote);
    opts.append(
      nameRow,
      jobRow,
      swatches('Hautfarbe', character.skin, SKINS, (c) => setCharacter({ skin: c })),
      segmented<HairStyle>('Frisur', character.hair, (Object.keys(HAIR_NAMES) as HairStyle[]).map((k) => [k, HAIR_NAMES[k]]), (v) => setCharacter({ hair: v })),
      swatches('Haar- & Mützenfarbe', character.hairColor, HAIR_COLORS, (c) => setCharacter({ hairColor: c })),
      segmented<Beard>('Bart', character.beard, (Object.keys(BEARD_NAMES) as Beard[]).map((k) => [k, BEARD_NAMES[k]]), (v) => setCharacter({ beard: v })),
      swatches('T-Shirt', character.shirt, SHIRTS, (c) => setCharacter({ shirt: c })),
      swatches('Hose', character.pants, PANTS, (c) => setCharacter({ pants: c })),
    );
    const done = el('button', 'btn primary big', 'Fertig');
    done.type = 'button';
    done.onclick = () => { alive = false; this.main(); };
    const r = el('div', 'row col');
    r.append(done);
    opts.append(r);
    box.append(stage, opts);
    this.page('Charakter', box);
  }

  private newGame() {
    const o = this.opts;
    const box = el('div', 'settings');
    box.append(segmented<Difficulty>('Schwierigkeit', o.difficulty,
      (Object.keys(DIFFICULTY) as Difficulty[]).map((k) => [k, DIFFICULTY[k].label]),
      (v) => { o.difficulty = v; }, (v) => DIFFICULTY[v].desc));
    box.append(segmented<StartTime>('Startzeit', o.start, [['morgen', 'Morgen 8:00'], ['abend', 'Abend 18:00'], ['nacht', 'Nacht 22:00']],
      (v) => { o.start = v; }, (v) => (v === 'nacht' ? 'Du wachst mitten in der Nacht auf. Viel Glück.' : v === 'abend' ? 'Bald wird es dunkel.' : 'Ein ruhiger Morgen – noch.')));
    box.append(segmented<10 | 20 | 40>('Tageslänge', o.dayMinutes, [[10, '10 Min'], [20, '20 Min'], [40, '40 Min']],
      (v) => { o.dayMinutes = v; }, (v) => `Ein ganzer Tag im Spiel dauert ${v} echte Minuten.`));
    const seedRow = el('div', 'opt');
    seedRow.append(el('div', 'opt-label', 'Insel-Nummer'));
    const seedIn = el('input', 'text-in');
    seedIn.type = 'text';
    seedIn.inputMode = 'numeric';
    seedIn.placeholder = 'leer = zufällige Insel';
    seedIn.value = this.seedText;
    seedIn.oninput = () => { this.seedText = seedIn.value.replace(/[^0-9]/g, '').slice(0, 9); seedIn.value = this.seedText; };
    seedRow.append(seedIn, el('div', 'opt-note', 'Mit derselben Nummer bekommst du dieselbe Insel. Die Nummer deiner Insel steht im Pausemenü.'));
    box.append(seedRow);

    const warn = el('p', 'warn-text');
    const go = el('button', 'btn primary big', 'Los geht’s');
    go.type = 'button';
    let armed = false;
    go.onclick = () => {
      if (this.h.hasSave() && !armed) {
        armed = true;
        warn.textContent = 'Achtung: Dein gespeichertes Spiel wird überschrieben. Nochmal tippen zum Starten.';
        go.textContent = 'Ja, neues Spiel starten';
        return;
      }
      try { localStorage.setItem('projekt-hope-newgame', JSON.stringify(o)); } catch { /* storage blocked */ }
      const seed = this.seedText ? Number(this.seedText) : (Math.random() * 1e9) | 0;
      this.h.onStart({ ...o }, seed);
    };
    const r = el('div', 'row col');
    r.append(warn, go);
    box.append(r);
    this.page('Neues Spiel', box);
  }
}
