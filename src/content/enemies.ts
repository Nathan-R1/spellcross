// Enemies and enemy tiles (docs/enemies.md). An enemy is its generator: rows the board is built and refilled from.

import type { Effect, EnemyDef, EnemyTileDef, GeneratedRow, WinCondition } from '../engine/types';

/** The enemy tile id generated row `row` puts in column `x`, or null for a normal cell. */
export function genCell(row: GeneratedRow | undefined, x: number): string | null {
  if (!row || row === 'normal') return null;
  return 'tile' in row ? row.tile : row.cells[x] ?? null;
}

// What an enemy tile does is its triggers (docs/tile-effects.md); the popup text is generated from them.
/** Each step down: 1 damage to the tile below, moving in if it breaks. */
const STEP: Effect[] = [{ type: 'attack', targets: { type: 'below' }, dmg: 1 }];
/** From the bottom row: 1 damage to you. */
const HIT_YOU: Effect[] = [{ type: 'attack', targets: { type: 'you' }, dmg: 1 }];

export const enemyTiles: Record<string, EnemyTileDef> = {
  worry: {
    id: 'worry', name: 'Worry', icon: 'tools/dud/ash.png', color: '#4a4458', hp: 1, speed: 1, description: '',
    triggers: { eachStep: STEP, atBottom: HIT_YOU },
  },
  greed: {
    id: 'greed', name: 'Greed', icon: 'icons/gold.png', color: '#b8891c', hp: 3, speed: 2, description: '',
    triggers: {
      eachStep: STEP,
      onActivate: [{ type: 'create', what: { kind: 'randomJunk' }, targets: { type: 'adjacent', pick: 'every', filter: ['tool'] } }],
      atBottom: HIT_YOU,
    },
  },
  depression: {
    id: 'depression', name: 'Depression', icon: 'tools/dud/depression.png', color: '#3b4a5c', hp: 3, speed: 0, actsAboveBoard: true,
    description: 'Acts above the board: in the 8 rows above the board it spreads too, and from the lowest of them onto the board.',
    triggers: {
      // 1 damage to a random neighbour; if it breaks, Depression takes its place (Stones, 3 HP, take three hits).
      onActivate: [{ type: 'attack', targets: { type: 'adjacent', pick: 1, filter: ['tool', 'junk', 'blessing'] }, dmg: 1, onDestroy: { kind: 'enemy', id: 'depression' } }],
      atBottom: HIT_YOU,
    },
  },
  grief: {
    id: 'grief', name: 'Grief', icon: 'tools/dud/mist.png', color: '#2a2f4a', hp: 10, speed: 2, description: '',
    triggers: {
      eachStep: STEP,
      // Tough (10 HP): it mostly passes through. From the bottom row it hits hard once, then leaves.
      atBottom: [{ type: 'attack', targets: { type: 'you' }, dmg: 4 }, { type: 'removeSelf' }],
    },
  },
};

const W = (tile: string): GeneratedRow => ({ tile });
const N: GeneratedRow = 'normal';
/** A row with Worry in the two edge columns, and `middle` (or normal) in the middle four. */
const edges = (middle: string | null = null): GeneratedRow => ({ cells: ['worry', null, middle, middle, middle, middle, null, 'worry'] });

/** A Depression row: column `x` and its mirror. */
function zig(x: number): GeneratedRow {
  const cells: (string | null)[] = Array(8).fill(null);
  cells[x] = cells[7 - x] = 'depression';
  return { cells };
}

export const enemies: Record<string, EnemyDef> = {
  harder_choices: {
    id: 'harder_choices', name: 'Harder Choices', tier: 'normal', portrait: 'portraits/hard_choices.svg', talents: [20, 30],
    description: 'Two Worry rows at the bottom of the board (rows 1 and 2) and two at the top (rows 7 and 8): 32 Worries in all, all on the board from the start. Nothing more comes. Worries here take 2 steps per enemy turn.',
    // Row 1 is the bottom of the board.
    generator: [W('worry'), W('worry'), N, N, N, N, W('worry'), W('worry')],
    tileSpeed: { worry: 2 },
  },
  bad_day: {
    id: 'bad_day', name: 'Bad Day', tier: 'normal', portrait: 'portraits/bad_day.svg', talents: [20, 30],
    description: 'A Worry row across the top of the board (row 8) and 8 more Worry rows above it: 72 Worries in all, 8 on the board at the start. '
      + 'Worries here take 2 steps per enemy turn. Survive 5 turns to win.',
    // Rows 1–7 normal. Rows 8–16 Worry: the top row of the board, then 8 rows waiting above it.
    generator: [N, N, N, N, N, N, N, ...Array<GeneratedRow>(9).fill(W('worry'))],
    tileSpeed: { worry: 2 },
    winConditions: [{ type: 'survive', turns: 5 }],
  },
  financial_stress: {
    id: 'financial_stress', name: 'Financial Stress', tier: 'normal', portrait: 'portraits/financial_stress.svg', talents: [25, 40],
    description: 'Worry down both edge columns from row 7 to row 16 (20 Worries; 4 start on the board) and 12 Greed in a 4×3 block on rows 8 to 10 (4 start on the top row of the board): 32 enemy tiles in all.',
    // Rows 1–6 normal; rows 7–16 Worry in the edge columns; rows 8–10 Greed in the middle four (4×3).
    generator: [N, N, N, N, N, N, edges(), edges('greed'), edges('greed'), edges('greed'), edges(), edges(), edges(), edges(), edges(), edges()],
  },
  all_quiet: {
    id: 'all_quiet', name: 'All Quiet', tier: 'elite', portrait: 'portraits/all_quiet.svg', talents: [40, 60],
    description: 'Depression zigzags down both edge pairs of columns over rows 1 to 4 of the board: 8 Depressions, all on the board, 2 of them already on the bottom row. '
      + 'Nothing more comes, but each Depression spreads to a tile next to it every enemy turn.',
    // Rows 1–4: the Depression zigzag (mirrored: inner column on rows 1 and 3, outer on 2 and 4), so 2 start on the
    // bottom row and hit from the first enemy turn. Rows 5–8 normal.
    generator: [zig(1), zig(0), zig(1), zig(0), N, N, N, N],
  },
  success_of_others: {
    id: 'success_of_others', name: 'Success of Others', tier: 'normal', portrait: 'portraits/all_quiet.svg', talents: [20, 30],
    description: 'An empty board, and 2 Depressions side by side in the middle two columns, 4 rows above it. '
      + 'Depression acts above the board: they spread down through the tiles waiting to fall, and onto the board once they reach it. '
      + 'Clear Everything to win: no enemy tiles on the board or still to come.',
    // Rows 1–11 normal (the board, then 3 rows above it). Row 12, 4 rows above the board: . . . D D . . .
    // (Row 16 was too luck-based: the Depressions doubled above the board before most boards could pull them down.)
    generator: [...Array<GeneratedRow>(11).fill(N), { cells: [null, null, null, 'depression', 'depression', null, null, null] }],
    winConditions: [{ type: 'clearAll' }],
  },
  long_night: {
    id: 'long_night', name: 'The Long Night', tier: 'elite', portrait: 'portraits/long_night.svg', talents: [40, 60],
    description: 'Two rows of Grief: one across the top of the board, and a second row of 8 that falls in later, 16 Grief in all. '
      + 'Grief has 10 HP and takes 2 steps per enemy turn. On the bottom row it deals 4 damage to you, then leaves.',
    // Rows 1–7 normal. Row 8 (the top of the board): Grief. Rows 9–15 normal (they fall in as tiles clear). Row 16: Grief.
    generator: [N, N, N, N, N, N, N, W('grief'), N, N, N, N, N, N, N, W('grief')],
  },
};

/** A win condition's name and rule, as shown under the enemy. */
export function describeWinCondition(w: WinCondition): { name: string; text: string } {
  switch (w.type) {
    case 'clearBoard': return { name: 'Clear the Board', text: 'No enemy tiles remaining on the board' };
    case 'clearAll': return { name: 'Clear Everything', text: 'No enemy tiles on the board or still to come' };
    case 'survive': return { name: 'Survive', text: `At the end of ${w.turns} turns you win` };
  }
}

/** Total enemy tiles a generator will ever produce (for the setup description check). */
export const generatorEnemyTiles = (e: EnemyDef, width = 8) =>
  e.generator.reduce((n, r) => n + Array.from({ length: width }, (_, x) => genCell(r, x)).filter(Boolean).length, 0);
