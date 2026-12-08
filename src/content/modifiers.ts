// Fight modifiers (rolled onto roads and trails, carried into the fight) and the tile modifiers they give tiles.
// Any fight can take any fight modifier.

import type { FightModifierDef, TileModifierDef } from '../engine/types';

export const tileModifiers: Record<string, TileModifierDef> = {
  // Windy: Space is removed at the end of your turn (not damaged, so nothing breaks; the column refills as normal).
  temporary: { id: 'temporary', name: 'Temporary', description: '', triggers: { turnEnd: [{ type: 'removeSelf' }] } },
  // Hasty: enemy tiles take one more step each enemy turn.
  hasty: { id: 'hasty', name: 'Hasty', description: '', speedBonus: 1 },
  // Worldly: moving an enemy tile hurts.
  burning: { id: 'burning', name: 'Burning', description: '', triggers: { onSwap: [{ type: 'attack', targets: { type: 'you' }, dmg: 1 }] } },
  // Exhausting: moving anything that isn't a tool costs an extra move.
  exhausting: { id: 'exhausting', name: 'Exhausting', description: '', triggers: { onSwap: [{ type: 'gain', what: 'moves', amount: -1 }] } },
  // Relentless: every enemy tile is a little tougher.
  unhealthy: { id: 'unhealthy', name: 'Unhealthy', description: '', hpBonus: 1 },
};

export const fightModifiers: Record<string, FightModifierDef> = {
  mountainous: { id: 'mountainous', icon: 'modifiers/mountainous.svg', name: 'Mountainous', rating: 0, description: 'Stone replaces Time in the junk options.', replaceJunk: { time: 'stone' } },
  windy: { id: 'windy', icon: 'modifiers/windy.svg', name: 'Windy', rating: 1, description: 'Space tiles are Temporary: removed at the end of your turn.', tileMods: [{ kind: 'junk', id: 'space', mod: 'temporary' }] },
  relentless: { id: 'relentless', icon: 'modifiers/relentless.svg', name: 'Relentless', rating: -1, description: 'Every enemy tile is Unhealthy: +1 HP.', tileMods: [{ kind: 'enemy', mod: 'unhealthy' }] },
  rested: { id: 'rested', icon: 'modifiers/rested.svg', name: 'Rested', rating: 2, description: 'Take 1 more junk into this fight, and Energy is one of the junk options.', junkSlots: 1, addJunk: ['energy'] },
  hasty: { id: 'hasty', icon: 'modifiers/hasty.svg', name: 'Hasty', rating: -1, description: 'Every enemy tile is Hasty: +1 Speed.', tileMods: [{ kind: 'enemy', mod: 'hasty' }] },
  worldly: { id: 'worldly', icon: 'modifiers/worldly.svg', name: 'Worldly', rating: -2, description: 'Every enemy tile is Burning: swapping it deals 1 damage to you.', tileMods: [{ kind: 'enemy', mod: 'burning' }] },
  exhausting: { id: 'exhausting', icon: 'modifiers/exhausting.svg', name: 'Exhausting', rating: -1, description: "Every tile that isn't a tool is Exhausting: swapping it costs 1 more move.",
    tileMods: [{ kind: 'junk', mod: 'exhausting' }, { kind: 'blessing', mod: 'exhausting' }, { kind: 'enemy', mod: 'exhausting' }] },
  repetitive: { id: 'repetitive', icon: 'modifiers/repetitive.svg', name: 'Repetitive', rating: 1, description: 'Tolerance is one of the junk options.', addJunk: ['tolerance'] },
};
