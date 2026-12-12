// Skills that grow with use, statistics for one run, and achievements kept across runs.

export type SkillId = 'kampf' | 'schiessen' | 'zimmern' | 'medizin' | 'fitness' | 'schleichen';

export const SKILLS: Record<SkillId, { name: string; icon: string; desc: string; perLevel: string }> = {
  kampf: { name: 'Nahkampf', icon: 'axt', desc: 'Steigt mit jedem Treffer und jedem erledigten Zombie.', perLevel: '+6 % Schaden, Waffen nutzen sich langsamer ab' },
  schiessen: { name: 'Schießen', icon: 'pistole', desc: 'Steigt mit jedem Schuss und jedem Treffer.', perLevel: '+5 % Schaden, schneller nachladen' },
  zimmern: { name: 'Zimmern', icon: 'hammer', desc: 'Verbarrikadieren, Aufbrechen, Möbel schieben und Bauen.', perLevel: 'Schneller bauen, neue Rezepte' },
  medizin: { name: 'Erste Hilfe', icon: 'verband', desc: 'Verbinden, nähen und Medizin benutzen.', perLevel: '+10 % Heilung' },
  fitness: { name: 'Fitness', icon: 'rennen', desc: 'Rennen und Klettern.', perLevel: 'Schneller und länger rennen' },
  schleichen: { name: 'Schleichen', icon: 'schlaf', desc: 'In der Nähe von Zombies gehen, ohne gesehen zu werden.', perLevel: 'Leiser, Zombies sehen dich später' },
};
export const SKILL_IDS = Object.keys(SKILLS) as SkillId[];

/** total experience needed for each level (level 0 to 10) */
const XP = [0, 30, 80, 160, 280, 450, 680, 980, 1360, 1840, 2440];
export const MAX_LEVEL = XP.length - 1;

export function levelOf(xp: number) {
  let l = 0;
  while (l < MAX_LEVEL && xp >= XP[l + 1]) l++;
  return l;
}
/** progress towards the next level, 0..1 */
export function levelProgress(xp: number) {
  const l = levelOf(xp);
  if (l >= MAX_LEVEL) return 1;
  return (xp - XP[l]) / (XP[l + 1] - XP[l]);
}

export interface Stats {
  kills: number; decaps: number; shots: number; hits: number; meleeKills: number; gunKills: number; fireKills: number;
  searched: number; looted: number; barricades: number; doorsForced: number; pushed: number; crafted: number;
  thrown: number; bandaged: number; ate: number; drank: number; climbed: number; distance: number; slept: number;
  bitten: number; radio: number; drops: number; notes?: number; dog?: number; roadkill?: number; hunted?: number; harvested?: number; quest?: number; boat?: number; people?: number;
}
export const EMPTY_STATS: Stats = {
  kills: 0, decaps: 0, shots: 0, hits: 0, meleeKills: 0, gunKills: 0, fireKills: 0,
  searched: 0, looted: 0, barricades: 0, doorsForced: 0, pushed: 0, crafted: 0,
  thrown: 0, bandaged: 0, ate: 0, drank: 0, climbed: 0, distance: 0, slept: 0,
  bitten: 0, radio: 0, drops: 0,
};

export interface AchCtx { s: Stats; days: number; maxSkill: number; rescued: boolean; sleigh: boolean }

export const ACHIEVEMENTS: { id: string; name: string; desc: string; test: (c: AchCtx) => boolean }[] = [
  { id: 'erstes_blut', name: 'Erstes Blut', desc: 'Erledige deinen ersten Zombie.', test: (c) => c.s.kills >= 1 },
  { id: 'schlaechter', name: 'Schlächter', desc: 'Erledige 50 Zombies in einem Spiel.', test: (c) => c.s.kills >= 50 },
  { id: 'legende', name: 'Legende von Nadeschda', desc: 'Erledige 250 Zombies in einem Spiel.', test: (c) => c.s.kills >= 250 },
  { id: 'kopflos', name: 'Kopflos', desc: 'Schlag 10 Zombies den Kopf ab.', test: (c) => c.s.decaps >= 10 },
  { id: 'pyromane', name: 'Pyromane', desc: 'Verbrenne 10 Zombies.', test: (c) => c.s.fireKills >= 10 },
  { id: 'scharfschuetze', name: 'Scharfschütze', desc: 'Erledige 25 Zombies mit Schusswaffen.', test: (c) => c.s.gunKills >= 25 },
  { id: 'tag3', name: 'Noch am Leben', desc: 'Überlebe 3 Tage.', test: (c) => c.days >= 3 },
  { id: 'tag7', name: 'Eine Woche Hölle', desc: 'Überlebe 7 Tage.', test: (c) => c.days >= 7 },
  { id: 'tag14', name: 'Hier zu Hause', desc: 'Überlebe 14 Tage.', test: (c) => c.days >= 14 },
  { id: 'festung', name: 'Festung', desc: 'Nagle 15 Bretter an.', test: (c) => c.s.barricades >= 15 },
  { id: 'einbrecher', name: 'Einbrecher', desc: 'Brich 5 Türen auf.', test: (c) => c.s.doorsForced >= 5 },
  { id: 'umzug', name: 'Umzugsunternehmen', desc: 'Schiebe 20 Mal Möbel.', test: (c) => c.s.pushed >= 20 },
  { id: 'bastler', name: 'Bastler', desc: 'Baue 10 Gegenstände.', test: (c) => c.s.crafted >= 10 },
  { id: 'sanitaeter', name: 'Sanitäter', desc: 'Verbinde dich 10 Mal.', test: (c) => c.s.bandaged >= 10 },
  { id: 'pluenderer', name: 'Plünderer', desc: 'Durchsuche 100 Behälter.', test: (c) => c.s.searched >= 100 },
  { id: 'marathon', name: 'Marathon', desc: 'Lege 5 km zurück.', test: (c) => c.s.distance >= 5000 },
  { id: 'meister', name: 'Meister', desc: 'Bring eine Fähigkeit auf Stufe 5.', test: (c) => c.maxSkill >= 5 },
  { id: 'leser', name: 'Leseratte', desc: 'Lies 5 Notizen.', test: (c) => (c.s.notes ?? 0) >= 5 },
  { id: 'freund', name: 'Bester Freund', desc: 'Zähme einen Hund.', test: (c) => (c.s.dog ?? 0) >= 1 },
  { id: 'roadkill', name: 'Verkehrsrowdy', desc: 'Überfahre 15 Zombies.', test: (c) => (c.s.roadkill ?? 0) >= 15 },
  { id: 'jaeger', name: 'Jäger', desc: 'Erlege 3 Tiere.', test: (c) => (c.s.hunted ?? 0) >= 3 },
  { id: 'bauer', name: 'Grüner Daumen', desc: 'Ernte 5 Mal.', test: (c) => (c.s.harvested ?? 0) >= 5 },
  { id: 'samariter', name: 'Samariter', desc: 'Hilf Mireks Enkelin.', test: (c) => (c.s.quest ?? 0) >= 1 },
  { id: 'funker', name: 'Auf Empfang', desc: 'Höre 5 Funkmeldungen.', test: (c) => c.s.radio >= 5 },
  { id: 'abwurf', name: 'Vom Himmel gefallen', desc: 'Öffne eine Versorgungskiste.', test: (c) => c.s.drops >= 1 },
  { id: 'weihnachten', name: 'Frohe Weihnachten', desc: 'Finde den abgestürzten Schlitten.', test: (c) => c.sleigh },
  { id: 'gerettet', name: 'Gerettet', desc: 'Erreiche die Rettung.', test: (c) => c.rescued },
  { id: 'kapitaen', name: 'Kapitän', desc: 'Flieh mit dem reparierten Fischerboot.', test: (c) => (c.s.boat ?? 0) >= 1 },
  { id: 'unberuehrt', name: 'Unberührt', desc: 'Werde gerettet, ohne je gebissen zu werden.', test: (c) => c.rescued && c.s.bitten === 0 },
];

const ACH_KEY = 'projekt-hope-achievements-v1';
export function unlockedAchievements(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(ACH_KEY) || '[]')); } catch { return new Set(); }
}
export function saveAchievement(id: string) {
  const s = unlockedAchievements();
  s.add(id);
  try { localStorage.setItem(ACH_KEY, JSON.stringify([...s])); } catch { /* storage blocked */ }
}
