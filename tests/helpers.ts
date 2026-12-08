// Test helpers: battles on hand-drawn boards so outcomes are exact.

import { content, type Content } from '../src/content';
import { createBattle, tileModsFor } from '../src/engine/combat';
import { createPlayer } from '../src/engine/run';
import type { BattleState, Player, Tile } from '../src/engine/types';

/**
 * Test content: an inert junk tile ('mud') so refills never trigger effects.
 * Refills draw only Mud and Space, and the filler rows alternate them, so new tiles can only match each other
 * (harmlessly, near the top).
 */
export const tc: Content = {
  ...content,
  // makeBattle boards use Harder Choices; keep its Worries at their base speed so hand-drawn boards stay exact.
  enemies: { ...content.enemies, harder_choices: { ...content.enemies.harder_choices, tileSpeed: undefined } },
  // A fixed tool list so board letters stay put when the real starting tools change. Fasting is parked in the game
  // but still tested here (Critical).
  config: { ...content.config, startingTools: ['fasting', 'prayer', 'thanksgiving', 'word', 'prophecy', 'worship', 'preaching', 'anoint', 'fellowship'] as unknown as Content['config']['startingTools'] },
  junk: { ...content.junk, mud: { id: 'mud', name: 'Mud', description: 'test filler', icon: '', color: '#555', hp: 1, speed: 0, triggers: { setFormed: [{ type: 'clearsSelf' }] } } },
};

/**
 * Board letters. Tools use createPlayer()'s uids in starting order:
 *   F Fasting (t1)  P Prayer (t2)  T Thanksgiving (t3)  W The Word (t4)  R Prophecy (t5)  V Worship (t6)
 *   K Preaching (t7)  A Anoint (t8)  L Fellowship (t9)
 *   i Time  s Space  m Mud  n Tolerance  e Energy  c Community  O Stone  X Worry  G Greed (3 HP)  D Depression (2 HP)  Y Grief (10 HP)
 */
const LETTER: Record<string, { kind: Tile['kind']; id: string; hp?: number }> = {
  F: { kind: 'tool', id: 't1' }, P: { kind: 'tool', id: 't2' }, T: { kind: 'tool', id: 't3' }, W: { kind: 'tool', id: 't4' }, R: { kind: 'tool', id: 't5' },
  V: { kind: 'tool', id: 't6' }, K: { kind: 'tool', id: 't7' }, A: { kind: 'tool', id: 't8' }, L: { kind: 'tool', id: 't9' },
  i: { kind: 'junk', id: 'time' }, s: { kind: 'junk', id: 'space' }, m: { kind: 'junk', id: 'mud' }, n: { kind: 'junk', id: 'tolerance' }, c: { kind: 'blessing', id: 'community' }, e: { kind: 'blessing', id: 'energy' },
  O: { kind: 'blessing', id: 'stone', hp: 3 }, X: { kind: 'enemy', id: 'worry' }, G: { kind: 'enemy', id: 'greed', hp: 3 },
  D: { kind: 'enemy', id: 'depression', hp: 2 }, Y: { kind: 'enemy', id: 'grief', hp: 10 },
};

/** Neutral filler rows: no two equal neighbours, so nothing ever lines up with them. */
export const F1 = 'msmsmsms';
export const F2 = 'smsmsmsm';

export interface MakeBattle {
  rows: string[]; // 8 rows of 8, top first
  /** Fight modifier ids: the drawn tiles get their tile modifiers (and HP bonus) as if the fight had made them. */
  modifiers?: string[];
  player?: (p: Player) => void;
  state?: (s: BattleState) => void;
}

export function makeBattle({ rows, modifiers, player, state }: MakeBattle): BattleState {
  const p = createPlayer(tc);
  player?.(p);
  const { state: s } = createBattle({ player: p, enemyId: 'harder_choices', loadout: p.tools.map((t) => t.uid), seed: 1 }, tc);
  s.pool = [{ kind: 'junk', id: 'mud', weight: 1 }, { kind: 'junk', id: 'space', weight: 1 }];
  s.genPos = s.genPos.map(() => 999); // generator exhausted: refills are normal
  let uid = 1000;
  s.board.cells = rows.flatMap((row) => [...row].map((ch) => {
    const l = LETTER[ch];
    if (!l) throw new Error(`Unknown board letter ${ch}`);
    const mods = tileModsFor(tc, modifiers, l.kind, l.kind === 'tool' ? s.tools[l.id].toolId : l.id);
    const hp = (l.hp ?? (l.kind === 'tool' ? 1 + s.tools[l.id].fruit.gentleness : 1))
      + mods.reduce((n, m) => n + (tc.tileModifiers[m]?.hpBonus ?? 0), 0);
    return { uid: uid++, kind: l.kind, id: l.id, hp, maxHp: hp, ...(mods.length && { mods }) };
  }));
  if (modifiers) s.modifiers = [...modifiers];
  s.nextUid = 5000;
  state?.(s);
  return s;
}

/** Board as letters (top first), for assertions. */
export function ascii(s: BattleState): string[] {
  const rev: Record<string, string> = {};
  for (const [k, v] of Object.entries(LETTER)) rev[`${v.kind}:${v.id}`] = k;
  const rows: string[] = [];
  for (let y = 0; y < s.board.height; y++) {
    let r = '';
    for (let x = 0; x < s.board.width; x++) {
      const t = s.board.cells[y * s.board.width + x];
      r += t ? rev[`${t.kind}:${t.id}`] ?? '?' : '.';
    }
    rows.push(r);
  }
  return rows;
}

export const at = (b: BattleState, x: number, y: number) => b.board.cells[y * b.board.width + x];
