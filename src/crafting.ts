// Things you can make from what you find. Some recipes need a tool, some a skill level.

import { SkillId } from './progress';

export interface Recipe {
  out: string;
  qty: number;
  needs: [id: string, n: number][];
  /** tools that are needed but not used up */
  tools?: string[];
  skill: SkillId;
  level: number;
  time: number;
  xp: number;
  /** has to be made next to a fire */
  fire?: boolean;
}

export const RECIPES: Recipe[] = [
  { out: 'verband', qty: 2, needs: [['stoff', 2]], skill: 'medizin', level: 0, time: 1.5, xp: 4 },
  { out: 'molotow', qty: 1, needs: [['wodka', 1], ['stoff', 1]], skill: 'zimmern', level: 0, time: 2, xp: 5 },
  { out: 'speer', qty: 1, needs: [['bretter', 1], ['messer', 1], ['stoff', 1]], skill: 'zimmern', level: 1, time: 4, xp: 10 },
  { out: 'nagelschlaeger', qty: 1, needs: [['schlaeger', 1], ['naegel', 6]], tools: ['hammer'], skill: 'zimmern', level: 1, time: 4, xp: 12 },
  { out: 'lagerfeuer', qty: 1, needs: [['bretter', 2], ['stoff', 1]], skill: 'zimmern', level: 0, time: 2, xp: 4 },
  { out: 'fleisch', qty: 1, needs: [['fleisch_roh', 1]], skill: 'medizin', level: 0, time: 3, xp: 2, fire: true },
  { out: 'bogen', qty: 1, needs: [['bretter', 1], ['stoff', 2]], tools: ['messer'], skill: 'zimmern', level: 2, time: 5, xp: 14 },
  { out: 'pfeil', qty: 5, needs: [['bretter', 1], ['naegel', 3]], tools: ['messer'], skill: 'zimmern', level: 1, time: 3, xp: 6 },
  { out: 'bratkartoffeln', qty: 1, needs: [['kartoffel', 2]], skill: 'medizin', level: 0, time: 3, xp: 2, fire: true },
  { out: 'erstehilfe', qty: 1, needs: [['verband', 3], ['schmerzmittel', 1], ['naehzeug', 1]], skill: 'medizin', level: 2, time: 3, xp: 12 },
  { out: 'wanderrucksack', qty: 1, needs: [['rucksack', 1], ['sporttasche', 1], ['naehzeug', 1]], skill: 'zimmern', level: 3, time: 6, xp: 20 },
];
