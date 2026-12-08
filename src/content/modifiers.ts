// Fight modifiers (rolled onto roads and trails, carried into the fight) and the tile modifiers they give tiles.
// Any fight can take any fight modifier.

import type { FightModifierDef, TileModifierDef } from '../engine/types';

export const tileModifiers: Record<string, TileModifierDef> = {
  // Windy: Space is removed at the end of your turn (not damaged, so nothing breaks; the column refills as normal).
  temporary: { id: 'temporary', name: 'Temporary', description: '', triggers: { turnEnd: [{ type: 'removeSelf' }] } },
  // Relentless: every enemy tile is a little tougher.
  unhealthy: { id: 'unhealthy', name: 'Unhealthy', description: '', hpBonus: 1 },
};

export const fightModifiers: Record<string, FightModifierDef> = {
  mountainous: { id: 'mountainous', name: 'Mountainous', rating: 0, description: 'Junk is Space and Stone, with no other options.', junk: ['space', 'stone'] },
  windy: { id: 'windy', name: 'Windy', rating: 1, description: 'Space tiles are Temporary: removed at the end of your turn.', tileMods: [{ kind: 'junk', id: 'space', mod: 'temporary' }] },
  relentless: { id: 'relentless', name: 'Relentless', rating: -1, description: 'Every enemy tile is Unhealthy: +1 HP.', tileMods: [{ kind: 'enemy', mod: 'unhealthy' }] },
  repetitive: { id: 'repetitive', name: 'Repetitive', rating: 1, description: 'Tolerance is one of the junk options.', addJunk: ['tolerance'] },
};
