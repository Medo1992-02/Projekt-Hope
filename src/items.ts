// Item definitions and loot tables.

export type ItemKind = 'food' | 'drink' | 'med' | 'melee' | 'gun' | 'ammo' | 'tool' | 'material' | 'bag' | 'light' | 'throw' | 'wear';
export type WearSlot = 'kopf' | 'weste' | 'jacke' | 'hose';
export const SLOT_NAMES: Record<WearSlot, string> = { kopf: 'Kopf', weste: 'Weste', jacke: 'Jacke', hose: 'Hose' };

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  kind: ItemKind;
  weight: number; // per unit
  stack?: boolean;
  hunger?: number; // reduces hunger by this
  thirst?: number; // reduces thirst by this
  heal?: number;
  stopsBleeding?: boolean;
  // weapons
  damage?: number;
  reach?: number; // tiles
  cooldown?: number; // seconds
  durability?: number;
  ammo?: string;
  magazine?: number;
  noise?: number; // tiles
  pellets?: number;
  capacity?: number; // bag bonus
  slot?: WearSlot; // clothing and armour
  armor?: number; // 0..1 share of damage stopped
  plates?: number; // plate slots of a carrier
  color?: string; // how it looks on you
  desc?: string;
}

export const ITEMS: Record<string, ItemDef> = {
  brot: { id: 'brot', name: 'Brot', icon: '🍞', kind: 'food', weight: 0.3, hunger: 25 },
  konserve: { id: 'konserve', name: 'Bohnen in Dose', icon: '🥫', kind: 'food', weight: 0.6, hunger: 35 },
  apfel: { id: 'apfel', name: 'Apfel', icon: '🍎', kind: 'food', weight: 0.2, hunger: 10, thirst: 5 },
  chips: { id: 'chips', name: 'Chips', icon: '🥔', kind: 'food', weight: 0.1, hunger: 12, thirst: -5 },
  wurst: { id: 'wurst', name: 'Räucherwurst', icon: '🌭', kind: 'food', weight: 0.4, hunger: 30 },
  piroggen: { id: 'piroggen', name: 'Piroggen', icon: '🥟', kind: 'food', weight: 0.4, hunger: 30 },
  gurken: { id: 'gurken', name: 'Saure Gurken', icon: '🥒', kind: 'food', weight: 0.7, hunger: 15, thirst: 5 },
  schokolade: { id: 'schokolade', name: 'Schokolade', icon: '🍫', kind: 'food', weight: 0.1, hunger: 10 },
  wasser: { id: 'wasser', name: 'Wasserflasche', icon: '💧', kind: 'drink', weight: 0.6, thirst: 40 },
  saft: { id: 'saft', name: 'Apfelsaft', icon: '🧃', kind: 'drink', weight: 0.5, thirst: 30, hunger: 3 },
  kwas: { id: 'kwas', name: 'Kwas', icon: '🍺', kind: 'drink', weight: 0.6, thirst: 25, hunger: 5 },
  verband: { id: 'verband', name: 'Verband', icon: '🩹', kind: 'med', weight: 0.1, stack: true, stopsBleeding: true, heal: 5, desc: 'Stoppt Blutungen' },
  schmerzmittel: { id: 'schmerzmittel', name: 'Schmerzmittel', icon: '💊', kind: 'med', weight: 0.1, stack: true, heal: 15 },
  erstehilfe: { id: 'erstehilfe', name: 'Erste-Hilfe-Kasten', icon: '🧰', kind: 'med', weight: 1, heal: 45, stopsBleeding: true },
  messer: { id: 'messer', name: 'Küchenmesser', icon: '🔪', kind: 'melee', weight: 0.4, damage: 28, reach: 0.95, cooldown: 0.35, durability: 35, noise: 2 },
  schlaeger: { id: 'schlaeger', name: 'Baseballschläger', icon: '🏏', kind: 'melee', weight: 1.5, damage: 38, reach: 1.35, cooldown: 0.7, durability: 60, noise: 3 },
  brechstange: { id: 'brechstange', name: 'Brechstange', icon: '🔧', kind: 'melee', weight: 2, damage: 42, reach: 1.25, cooldown: 0.75, durability: 120, noise: 3 },
  axt: { id: 'axt', name: 'Axt', icon: '🪓', kind: 'melee', weight: 2.5, damage: 65, reach: 1.25, cooldown: 1.0, durability: 70, noise: 3 },
  schaufel: { id: 'schaufel', name: 'Schaufel', icon: '⛏️', kind: 'melee', weight: 2, damage: 36, reach: 1.45, cooldown: 0.9, durability: 60, noise: 3 },
  hammer: { id: 'hammer', name: 'Hammer', icon: '🔨', kind: 'melee', weight: 0.8, damage: 22, reach: 1.0, cooldown: 0.55, durability: 80, noise: 3, desc: 'Zum Verbarrikadieren' },
  pistole: { id: 'pistole', name: 'Pistole', icon: '🔫', kind: 'gun', weight: 1, damage: 70, reach: 11, cooldown: 0.45, ammo: 'mun9', magazine: 12, noise: 22 },
  flinte: { id: 'flinte', name: 'Schrotflinte', icon: '🎯', kind: 'gun', weight: 3.5, damage: 30, reach: 7, cooldown: 1.1, ammo: 'schrot', magazine: 2, noise: 30, pellets: 6 },
  bogen: { id: 'bogen', name: 'Bogen', icon: '🏹', kind: 'gun', weight: 0.8, damage: 62, reach: 10, cooldown: 0.9, ammo: 'pfeil', magazine: 1, noise: 1.5, desc: 'Leise – Pfeile kannst du oft wieder aufsammeln' },
  pfeil: { id: 'pfeil', name: 'Pfeile', icon: '➶', kind: 'ammo', weight: 0.03, stack: true },
  mun9: { id: 'mun9', name: '9mm-Munition', icon: '•', kind: 'ammo', weight: 0.01, stack: true },
  schrot: { id: 'schrot', name: 'Schrotpatronen', icon: '▪', kind: 'ammo', weight: 0.04, stack: true },
  bretter: { id: 'bretter', name: 'Bretter', icon: '🪵', kind: 'material', weight: 1, stack: true, desc: 'Mit Hammer + 2 Nägeln Türen/Fenster verbarrikadieren' },
  naegel: { id: 'naegel', name: 'Nägel', icon: '📌', kind: 'material', weight: 0.01, stack: true },
  plastiktuete: { id: 'plastiktuete', name: 'Plastiktüte', icon: '🛍️', kind: 'bag', weight: 0.05, capacity: 3, desc: '+3 kg Tragkraft' },
  sporttasche: { id: 'sporttasche', name: 'Sporttasche', icon: '👜', kind: 'bag', weight: 0.4, capacity: 7, desc: '+7 kg Tragkraft' },
  rucksack: { id: 'rucksack', name: 'Rucksack', icon: '🎒', kind: 'bag', weight: 0.5, capacity: 11, desc: '+11 kg Tragkraft' },
  wanderrucksack: { id: 'wanderrucksack', name: 'Wanderrucksack', icon: '🎒', kind: 'bag', weight: 0.9, capacity: 16, desc: '+16 kg Tragkraft' },
  machete: { id: 'machete', name: 'Machete', icon: '🗡️', kind: 'melee', weight: 1, damage: 50, reach: 1.15, cooldown: 0.55, durability: 90, noise: 2 },
  pfanne: { id: 'pfanne', name: 'Bratpfanne', icon: '🍳', kind: 'melee', weight: 1.2, damage: 30, reach: 1.0, cooldown: 0.6, durability: 160, noise: 5 },
  energieriegel: { id: 'energieriegel', name: 'Müsliriegel', icon: '🍫', kind: 'food', weight: 0.05, hunger: 12 },
  antibiotika: { id: 'antibiotika', name: 'Antibiotika', icon: '💊', kind: 'med', weight: 0.1, stack: true, desc: 'Bremst eine Infektion um einen halben Tag' },
  naehzeug: { id: 'naehzeug', name: 'Nähzeug', icon: '🧵', kind: 'med', weight: 0.1, stopsBleeding: true, heal: 20, desc: 'Näht eine Wunde: stoppt Blutung, heilt mehr' },
  stoff: { id: 'stoff', name: 'Stoffreste', icon: '🧶', kind: 'material', weight: 0.1, stack: true, desc: 'Für Verbände und Molotow-Cocktails' },
  wodka: { id: 'wodka', name: 'Wodka', icon: '🍾', kind: 'drink', weight: 0.7, thirst: 6, desc: 'Brennt gut – auch in einer Flasche mit Lappen' },
  molotow: { id: 'molotow', name: 'Molotow-Cocktail', icon: '🔥', kind: 'throw', weight: 0.8, desc: 'Werfen: setzt alles in Brand' },
  granate: { id: 'granate', name: 'Handgranate', icon: '💣', kind: 'throw', weight: 0.4, desc: 'Werfen und Abstand halten! Explodiert nach kurzer Zeit' },
  wecker: { id: 'wecker', name: 'Wecker', icon: '⏰', kind: 'throw', weight: 0.3, desc: 'Werfen: klingelt laut und lockt Zombies weg' },
  nagelschlaeger: { id: 'nagelschlaeger', name: 'Nagelschläger', icon: '🏏', kind: 'melee', weight: 1.7, damage: 54, reach: 1.35, cooldown: 0.72, durability: 70, noise: 3 },
  speer: { id: 'speer', name: 'Speer', icon: '🗡️', kind: 'melee', weight: 1.4, damage: 40, reach: 1.8, cooldown: 0.62, durability: 45, noise: 2, desc: 'Große Reichweite' },
  fleisch_roh: { id: 'fleisch_roh', name: 'Rohes Fleisch', icon: '🥩', kind: 'food', weight: 0.5, hunger: 18, desc: 'Lieber braten – roh macht es krank' },
  fleisch: { id: 'fleisch', name: 'Gebratenes Fleisch', icon: '🍖', kind: 'food', weight: 0.4, hunger: 45 },
  saatgut: { id: 'saatgut', name: 'Saatkartoffeln', icon: '🌱', kind: 'tool', weight: 0.3, stack: true, desc: 'Auf einem Feld oder einer Wiese pflanzen – nach zwei Tagen ernten' },
  kartoffel: { id: 'kartoffel', name: 'Kartoffeln', icon: '🥔', kind: 'food', weight: 0.3, hunger: 10, desc: 'Gebraten viel nahrhafter' },
  bratkartoffeln: { id: 'bratkartoffeln', name: 'Bratkartoffeln', icon: '🍟', kind: 'food', weight: 0.3, hunger: 32 },
  lagerfeuer: { id: 'lagerfeuer', name: 'Lagerfeuer-Set', icon: '🔥', kind: 'tool', weight: 1.5, desc: 'Benutzen: ein Lagerfeuer anzünden – zum Braten und Wärmen' },
  motorradhelm: { id: 'motorradhelm', name: 'Motorradhelm', icon: '⛑', kind: 'wear', slot: 'kopf', weight: 1.2, armor: 0.18, durability: 60, color: '#1a1a1e', desc: 'Schützt den Kopf vor Bissen' },
  bauhelm: { id: 'bauhelm', name: 'Bauhelm', icon: '⛑', kind: 'wear', slot: 'kopf', weight: 0.5, armor: 0.1, durability: 40, color: '#e8c020' },
  militaerhelm: { id: 'militaerhelm', name: 'Gefechtshelm', icon: '⛑', kind: 'wear', slot: 'kopf', weight: 1.4, armor: 0.25, durability: 100, color: '#4a5034' },
  lederjacke: { id: 'lederjacke', name: 'Lederjacke', icon: '🧥', kind: 'wear', slot: 'jacke', weight: 1.6, armor: 0.14, capacity: 3, durability: 90, color: '#2a1e18', desc: 'Zähne kommen schwer durch Leder · +3 kg Taschen' },
  armeejacke: { id: 'armeejacke', name: 'Feldjacke', icon: '🧥', kind: 'wear', slot: 'jacke', weight: 1.2, armor: 0.07, capacity: 5, durability: 70, color: '#5a6040', desc: 'Viele Taschen · +5 kg' },
  regenjacke: { id: 'regenjacke', name: 'Regenjacke', icon: '🧥', kind: 'wear', slot: 'jacke', weight: 0.5, capacity: 2, color: '#c8402a', desc: '+2 kg Taschen' },
  cargohose: { id: 'cargohose', name: 'Cargohose', icon: '👖', kind: 'wear', slot: 'hose', weight: 0.8, armor: 0.03, capacity: 4, durability: 80, color: '#5a5a40', desc: 'Große Seitentaschen · +4 kg' },
  schutzweste: { id: 'schutzweste', name: 'Polizei-Schutzweste', icon: '🦺', kind: 'wear', slot: 'weste', weight: 3, armor: 0.28, capacity: 1, durability: 90, color: '#1e2838', desc: 'Stoppt Bisse und Schläge am Körper' },
  plattentraeger: { id: 'plattentraeger', name: 'Plattenträger', icon: '🦺', kind: 'wear', slot: 'weste', weight: 1.8, armor: 0.05, capacity: 4, plates: 2, durability: 120, color: '#3a3e30', desc: 'Platz für 2 Panzerplatten · +4 kg Magazintaschen' },
  panzerplatte: { id: 'panzerplatte', name: 'Panzerplatte', icon: '▰', kind: 'material', weight: 2.5, durability: 100, desc: 'In einen Plattenträger einsetzen: viel mehr Schutz' },
  feuerzeug: { id: 'feuerzeug', name: 'Feuerzeug', icon: '🔥', kind: 'tool', weight: 0.05, desc: 'Zündet Benzin, Möbel und Türen an – Häuser brennen nieder' },
  klebeband: { id: 'klebeband', name: 'Klebeband', icon: '🩹', kind: 'tool', weight: 0.2, desc: 'Repariert die ausgerüstete Nahkampfwaffe' },
  motorteile: { id: 'motorteile', name: 'Motorteile', icon: '⚙️', kind: 'material', weight: 2, stack: true, desc: 'Für den Bootsmotor am Strand' },
  notiz: { id: 'notiz', name: 'Notiz', icon: '📝', kind: 'tool', weight: 0.01, desc: 'Ein handgeschriebener Zettel' },
  benzin: { id: 'benzin', name: 'Benzinkanister', icon: '⛽', kind: 'tool', weight: 2.5, desc: 'Tankt ein Auto – oder ausschütten und anzünden' },
  funkgeraet: { id: 'funkgeraet', name: 'Kurbelradio', icon: '📻', kind: 'tool', weight: 0.6, desc: 'Empfängt den Notfunk' },
  lebkuchen: { id: 'lebkuchen', name: 'Lebkuchen', icon: '🍪', kind: 'food', weight: 0.1, hunger: 18 },
  gluehwein: { id: 'gluehwein', name: 'Glühwein', icon: '🍷', kind: 'drink', weight: 0.7, thirst: 22, hunger: 4 },
  geschenk: { id: 'geschenk', name: 'Geschenk', icon: '🎁', kind: 'tool', weight: 0.4, desc: 'Was wohl drin ist? Benutzen zum Auspacken.' },
  taschenlampe: { id: 'taschenlampe', name: 'Taschenlampe', icon: '🔦', kind: 'light', weight: 0.3, desc: 'Nachts siehst du weiter' },
};

export interface Item {
  id: string;
  qty: number;
  dur?: number; // weapons
  note?: number; // which note
  loaded?: number; // guns
  plates?: number[]; // armour plates in a carrier, their durability
}

export function makeItem(id: string, qty = 1): Item {
  const d = ITEMS[id];
  const it: Item = { id, qty };
  if (d.durability) it.dur = d.durability;
  if (d.magazine) it.loaded = 0;
  return it;
}

export function itemWeight(it: Item): number {
  return ITEMS[it.id].weight * it.qty;
}

/** Add to a list, merging stacks. */
export function addItem(list: Item[], it: Item) {
  const d = ITEMS[it.id];
  if (d.stack) {
    const ex = list.find((x) => x.id === it.id);
    if (ex) {
      ex.qty += it.qty;
      return;
    }
  }
  list.push(it);
}

export type ContainerType =
  | 'kuehlschrank' | 'schrank' | 'kommode' | 'regal_essen' | 'regal_medizin' | 'waffenschrank'
  | 'werkbank' | 'kiste' | 'theke' | 'altar' | 'auto' | 'leiche' | 'schlitten' | 'abwurf' | 'militaer' | 'lazarett' | 'heli' | 'jagd';

export const CONTAINER_NAMES: Record<ContainerType, string> = {
  kuehlschrank: 'Kühlschrank',
  schrank: 'Küchenschrank',
  kommode: 'Kommode',
  regal_essen: 'Regal',
  regal_medizin: 'Medizinregal',
  waffenschrank: 'Waffenschrank',
  werkbank: 'Werkbank',
  kiste: 'Holzkiste',
  theke: 'Theke',
  altar: 'Opferstock',
  auto: 'Autowrack',
  leiche: 'Leiche',
  schlitten: 'Abgestürzter Schlitten',
  abwurf: 'Versorgungskiste',
  militaer: 'Militärkiste',
  lazarett: 'Sanitätskiste',
  heli: 'Hubschrauberwrack',
  jagd: 'Hochsitz',
};

type Loot = [id: string, weight: number, min?: number, max?: number];

const LOOT: Record<ContainerType, { rolls: [number, number]; table: Loot[] }> = {
  kuehlschrank: { rolls: [0, 1], table: [['wurst', 2], ['piroggen', 2], ['apfel', 2], ['saft', 2], ['wasser', 2], ['kwas', 2], ['gurken', 2], ['wodka', 1.5]] },
  schrank: { rolls: [0, 2], table: [['konserve', 2], ['brot', 1], ['chips', 1], ['gurken', 1], ['messer', 2], ['pfanne', 2], ['wasser', 1], ['plastiktuete', 2], ['energieriegel', 1], ['stoff', 1.5, 1, 2], ['wodka', 1], ['saatgut', 1, 1, 3], ['kartoffel', 1, 1, 3]] },
  kommode: { rolls: [0, 2], table: [['verband', 3, 1, 2], ['schmerzmittel', 2], ['naehzeug', 1.5], ['taschenlampe', 1], ['sporttasche', 1], ['rucksack', 0.6], ['schlaeger', 1], ['naegel', 2, 2, 6], ['schokolade', 0.6], ['mun9', 0.4, 3, 8], ['stoff', 3, 1, 3], ['wecker', 1.2], ['notiz', 1.5], ['klebeband', 0.8], ['feuerzeug', 1.5], ['lederjacke', 0.5], ['regenjacke', 1], ['cargohose', 0.6], ['motorradhelm', 0.3]] },
  regal_essen: { rolls: [0, 2], table: [['konserve', 3], ['brot', 1], ['chips', 2], ['wasser', 3], ['saft', 1], ['kwas', 1], ['schokolade', 1], ['gurken', 1], ['energieriegel', 2], ['plastiktuete', 3], ['saatgut', 1.2, 2, 4]] },
  regal_medizin: { rolls: [1, 3], table: [['verband', 4, 1, 3], ['schmerzmittel', 3, 1, 2], ['antibiotika', 1.5], ['naehzeug', 2], ['erstehilfe', 1], ['wasser', 0.5]] },
  waffenschrank: { rolls: [1, 3], table: [['pistole', 2], ['mun9', 4, 6, 18], ['flinte', 1], ['schrot', 2, 3, 8], ['taschenlampe', 2], ['verband', 1]] },
  werkbank: { rolls: [1, 3], table: [['hammer', 3], ['naegel', 4, 4, 12], ['bretter', 4, 1, 3], ['brechstange', 1], ['axt', 1], ['machete', 0.6], ['schaufel', 1], ['taschenlampe', 1], ['wecker', 0.6], ['benzin', 2], ['klebeband', 2], ['motorteile', 0.9], ['bauhelm', 1], ['cargohose', 0.5]] },
  kiste: { rolls: [0, 2], table: [['bretter', 3, 1, 2], ['naegel', 2, 2, 8], ['apfel', 1.5, 1, 2], ['benzin', 0.8], ['saatgut', 2, 2, 4], ['schaufel', 1], ['axt', 1], ['machete', 0.5], ['rucksack', 1], ['wanderrucksack', 0.3], ['kwas', 0.6]] },
  theke: { rolls: [0, 2], table: [['kwas', 2], ['saft', 1], ['wasser', 1], ['chips', 2], ['wurst', 1], ['plastiktuete', 2], ['mun9', 0.5, 2, 6], ['schlaeger', 0.6], ['wodka', 3], ['notiz', 1], ['feuerzeug', 1.5]] },
  altar: { rolls: [0, 2], table: [['schokolade', 1], ['verband', 1], ['wasser', 1], ['rucksack', 0.3]] },
  leiche: { rolls: [0, 2], table: [['verband', 3], ['wasser', 1], ['energieriegel', 1], ['mun9', 1, 2, 8], ['messer', 1], ['taschenlampe', 1], ['schmerzmittel', 1], ['antibiotika', 0.4], ['sporttasche', 0.5], ['rucksack', 0.6], ['wanderrucksack', 0.2], ['notiz', 2.5], ['machete', 0.3], ['pistole', 0.25], ['stoff', 2, 1, 2], ['funkgeraet', 0.2], ['feuerzeug', 1.2], ['lederjacke', 0.3], ['schutzweste', 0.15], ['bauhelm', 0.3]] },
  schlitten: { rolls: [6, 9], table: [['geschenk', 5], ['lebkuchen', 3, 1, 3], ['gluehwein', 2], ['axt', 1], ['machete', 1], ['flinte', 0.8], ['schrot', 1.5, 4, 10], ['lederjacke', 0.8], ['panzerplatte', 0.6], ['pistole', 1], ['mun9', 1.5, 8, 20], ['erstehilfe', 1], ['naehzeug', 1], ['antibiotika', 1], ['wanderrucksack', 0.8], ['taschenlampe', 1], ['schokolade', 2, 1, 3]] },
  militaer: { rolls: [3, 5], table: [['pistole', 1.5], ['flinte', 1], ['mun9', 3, 10, 24], ['schrot', 2.5, 6, 14], ['granate', 2, 1, 2], ['motorteile', 1], ['erstehilfe', 1.5], ['verband', 1.5, 2, 4], ['energieriegel', 1.5, 2, 3], ['wasser', 1], ['wanderrucksack', 0.5], ['taschenlampe', 1], ['militaerhelm', 1.5], ['plattentraeger', 1.2], ['panzerplatte', 1.6], ['armeejacke', 1.2], ['cargohose', 1]] },
  lazarett: { rolls: [2, 4], table: [['verband', 4, 2, 4], ['erstehilfe', 2], ['antibiotika', 2.5], ['schmerzmittel', 3, 1, 3], ['naehzeug', 2.5], ['wasser', 1], ['stoff', 1.5, 2, 4]] },
  heli: { rolls: [4, 6], table: [['pistole', 1], ['mun9', 3, 12, 24], ['flinte', 1], ['schrot', 2, 6, 12], ['militaerhelm', 1.5], ['plattentraeger', 1.5], ['panzerplatte', 2.2], ['granate', 1.5, 1, 2], ['erstehilfe', 1.5], ['funkgeraet', 0.8], ['benzin', 1], ['armeejacke', 1]] },
  jagd: { rolls: [1, 3], table: [['bogen', 1.2], ['pfeil', 3, 4, 10], ['flinte', 0.6], ['schrot', 1.5, 3, 8], ['fleisch_roh', 1.5], ['armeejacke', 1], ['wodka', 1.2], ['messer', 1], ['taschenlampe', 1], ['feuerzeug', 1]] },
  abwurf: { rolls: [5, 7], table: [['konserve', 3, 1, 2], ['wasser', 3, 1, 2], ['erstehilfe', 2], ['verband', 2, 2, 4], ['antibiotika', 1.5], ['mun9', 2, 10, 24], ['schrot', 1.5, 6, 12], ['pistole', 0.8], ['flinte', 0.5], ['molotow', 1.2, 1, 2], ['schutzweste', 0.8], ['panzerplatte', 0.8], ['energieriegel', 2, 2, 4], ['wanderrucksack', 0.5]] },
  auto: { rolls: [0, 2], table: [['wasser', 1.5], ['chips', 1], ['energieriegel', 1], ['verband', 2], ['taschenlampe', 1], ['sporttasche', 1.2], ['plastiktuete', 1], ['wanderrucksack', 0.3], ['brechstange', 0.6], ['motorradhelm', 0.5], ['regenjacke', 0.6], ['mun9', 0.3, 2, 6], ['stoff', 1.5, 1, 2], ['benzin', 1], ['motorteile', 0.35]] },
};

export function rollLoot(type: ContainerType, rnd: () => number, bonus = 0): Item[] {
  const spec = LOOT[type];
  const n = Math.max(0, spec.rolls[0] + Math.floor(rnd() * (spec.rolls[1] - spec.rolls[0] + 1)) + bonus);
  const total = spec.table.reduce((s, l) => s + l[1], 0);
  const out: Item[] = [];
  for (let i = 0; i < n; i++) {
    let r = rnd() * total;
    for (const [id, w, min = 1, max = 1] of spec.table) {
      r -= w;
      if (r <= 0) {
        const qty = min + Math.floor(rnd() * (max - min + 1));
        const it = makeItem(id, qty);
        if (id === 'notiz') it.note = Math.floor(rnd() * 1000);
        if (it.loaded !== undefined) it.loaded = Math.floor(rnd() * (ITEMS[id].magazine! + 1));
        if (it.dur !== undefined) it.dur = Math.ceil(it.dur * (0.5 + rnd() * 0.5));
        addItem(out, it);
        break;
      }
    }
  }
  return out;
}
