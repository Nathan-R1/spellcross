// The combat rules (docs/combat.md, docs/tools.md, docs/enemies.md) on hand-drawn boards.

import { content } from '../../src/content';
import { createBattle, endTurn, fightSummary, incomingHits, isLocked, enemyTileSpeed, enemyToCome, findSets, pendingGroupSize, place, placeGroup, placementCells, playerMove, previewPlacements, startingGrid, turnEndFiring, upcomingGrid, useAbility, winConditions } from '../../src/engine/combat';
import { createPlayer } from '../../src/engine/run';
import { at, F1, F2, makeBattle } from '../helpers';
import type { BattleState } from '../../src/engine/types';
import { tc } from '../helpers';

const c = tc;

// A board with one Worry parked top-left (so the battle isn't won) and neutral filler elsewhere.
const base = (rows: Partial<Record<number, string>>) =>
  Array.from({ length: 8 }, (_, y) => rows[y] ?? (y === 0 ? 'X' + F1.slice(1) : y % 2 ? F2 : F1));

describe('battle setup', () => {
  it('Harder Choices: Worry rows at rows 1, 2, 7 and 8 from the bottom, nothing to come, no ready-made matches', () => {
    const p = createPlayer(content);
    const { state } = createBattle({ player: p, enemyId: 'harder_choices', loadout: ['t1', 't2', 't3'], seed: 7 }, content);
    const worryRows = [0, 1, 2, 3, 4, 5, 6, 7].filter((y) => state.board.cells.slice(y * 8, y * 8 + 8).every((t) => t?.kind === 'enemy'));
    expect(worryRows).toEqual([0, 1, 6, 7]); // y = 0–1 are rows 8 and 7, y = 6–7 are rows 2 and 1
    expect(state.board.cells.filter((t) => t?.kind === 'enemy')).toHaveLength(32);
    expect(enemyToCome(state, content)).toBe(0);
    expect(findSets(state)).toEqual([]);
    expect(state.player.hp).toBe(20);
    expect(state.movesLeft).toBe(3);
    // Only the 3 chosen tools are in the pool.
    expect(state.pool.filter((e) => e.kind === 'tool').map((e) => e.id).sort()).toEqual(['t1', 't2', 't3']);
  });
});

describe('sets', () => {
  it('a line of 3 is a set; an L merges into one; enemy tiles break lines', () => {
    const s = makeBattle({ rows: base({ 2: 'PPPsmsms', 4: 'TsmsmsmT', 5: 'TmsmsmsT', 6: 'TTTsmXms', 7: 'WWXWsmsm' }) });
    const sets = findSets(s);
    expect(sets.map((x) => [x.key, x.cells.length])).toEqual([['tool:t2', 3], ['tool:t3', 5]]);
  });

  it('Space never forms sets; Time still does', () => {
    const s = makeBattle({ rows: base({ 6: 'sssmiiis', 7: F1 }) });
    expect(findSets(s).map((x) => [x.key, x.cells.length])).toEqual([['junk:time', 3]]);
  });
});

describe('tools', () => {
  it('Thanksgiving: 1 Block per tile; the swap costs a move', () => {
    const s = makeBattle({ rows: base({ 7: 'TTsTsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.player.block).toBe(3);
    expect(r.state.movesLeft).toBe(2);
  });

  it('a swap without a match still costs a move', () => {
    const s = makeBattle({ rows: base({}) });
    expect(playerMove(s, { x: 2, y: 5 }, { x: 3, y: 5 }, c).state.movesLeft).toBe(2);
  });

  it("Prayer: the set's shape, 3 damage to every tile under it", () => {
    const s = makeBattle({ rows: base({ 1: 'XXOmsmsm', 7: 'PPsPsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.phase).toBe('placing');
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'shape', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }, damage: 3 });
    // The board settles first: columns 0–2 fell one row, so the Worries and Stone are now on row 2.
    expect(r.state.board.cells.every((t) => t !== null)).toBe(true);
    r = place(r.state, { x: 0, y: 2 }, c);
    // Worries at (0,2),(1,2) deleted, and the Stone at (2,2) (3 HP) breaks too.
    expect(r.state.board.cells.filter((t) => t?.kind === 'enemy').length).toBe(1);
    expect(r.state.board.cells.some((t) => t?.kind === 'blessing')).toBe(false);
    expect(r.state.phase).toBe('player');
  });

  it("a shape keeps the set's orientation, may hang off the board, but must touch it", () => {
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(placementCells(r.state, r.state.pending[0], { x: 6, y: 0 })).toEqual([{ x: 6, y: 0 }, { x: 7, y: 0 }]);
    expect(() => place(r.state, { x: 8, y: 0 }, c)).toThrow();
  });

  it('The Word: 1-damage hits; a deleted tile becomes a Stone, a survivor just takes damage', () => {
    const s = makeBattle({ rows: base({ 0: 'XsmsmsmX', 3: 'Omsmsmsm', 7: 'WWsWsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending.map((p) => [p.target.type, p.onDestroy?.kind])).toEqual([['anywhere', 'blessing'], ['anywhere', 'blessing'], ['anywhere', 'blessing']]);
    // Columns 0–2 fell one row before placing: the Worry is at (0,1), the Stone at (0,4).
    r = placeGroup(r.state, [{ x: 0, y: 1 }, { x: 0, y: 4 }, { x: 4, y: 4 }], c);
    expect(at(r.state, 0, 1)).toMatchObject({ kind: 'blessing', hp: 3 }); // the Worry → a Stone
    expect(at(r.state, 0, 4)).toMatchObject({ kind: 'blessing', hp: 2 }); // an existing Stone: cracked, no new Stone
    expect(at(r.state, 4, 4)?.kind).toBe('blessing'); // a junk tile → a Stone, nothing falls
  });

  it("Prophecy: the set's shape, 1 damage to every tile under it; broken tiles become Space; 1 Foresight per tile", () => {
    const s = makeBattle({ rows: base({ 1: 'smsOsmsm', 7: 'RRsRsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending).toHaveLength(1);
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'shape', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }, damage: 1, onDestroy: { kind: 'junk', id: 'space' } });
    expect(r.state.player.foresight).toBe(3);
    // Columns 0–2 fell one row: the Worry is at (0,1). The shape covers (0,1)–(2,1); the Stone at (3,1) is outside it.
    r = place(r.state, { x: 0, y: 1 }, c);
    for (const x of [0, 1, 2]) expect(at(r.state, x, 1)).toMatchObject({ kind: 'junk', id: 'space' }); // nothing falls
    expect(r.state.outcome).toBe('victory');
  });

  it('Prophecy with Critical: two shapes, chosen together', () => {
    const s = makeBattle({ rows: base({ 7: 'RRsRsmsm' }), state: (x) => { x.player.critical = 1; } });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending.map((p) => p.target.type)).toEqual(['shape', 'shape']);
    expect(pendingGroupSize(r.state)).toBe(2);
    expect(r.state.player.foresight).toBe(6);
  });

  it('Foresight: every 3 gives Truth tools +1 damage (and nothing to Stone HP)', () => {
    const word = (f: number) => playerMove(makeBattle({ rows: base({ 7: 'WWsWsmsm' }), state: (x) => (x.player.foresight = f) }), { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.pending[0];
    expect(word(2)).toMatchObject({ target: { type: 'anywhere' }, damage: 1, onDestroy: { kind: 'blessing' } });
    expect(word(3)).toMatchObject({ target: { type: 'anywhere' }, damage: 2, onDestroy: { kind: 'blessing' } });
    expect(word(6)).toMatchObject({ target: { type: 'anywhere' }, damage: 3, onDestroy: { kind: 'blessing' } });
    // Prayer is Faith, not Truth: no bonus.
    const prayer = playerMove(makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.player.foresight = 6) }), { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.pending[0];
    expect(prayer).toMatchObject({ target: { type: 'shape' }, damage: 3 });
  });

  it('Fasting gives Critical, which doubles the next tool set', () => {
    const s = makeBattle({ rows: base({ 6: 'FFmFmsms', 7: 'TTsTsmsm' }) });
    let r = playerMove(s, { x: 2, y: 6 }, { x: 3, y: 6 }, c);
    expect(r.state.player.critical).toBe(1);
    r = playerMove(r.state, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.player.block).toBe(6);
    expect(r.state.player.critical).toBe(0);
  });

  it('Critical Prayer gives two separate shapes', () => {
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.player.critical = 1) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending.filter((p) => p.target.type === 'shape')).toHaveLength(2);
  });

  it('Time: 3+ give 1 damage to 1 tile; it does not use Critical', () => {
    const s = makeBattle({ rows: base({ 7: 'iisismsm' }), state: (x) => (x.player.critical = 1) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending).toEqual([{ target: { type: 'anywhere' }, damage: 1, source: 'Time', sourceTile: { kind: 'junk', id: 'time' } }]);
    expect(r.state.player.critical).toBe(1);
  });

  it('Time: Dmg 1 per 3 tiles in the set, rounded up (5 Time: 2 damage; Strengthen counts)', () => {
    // Swapping the Time at (2,6) down makes 5 in a row.
    const five = makeBattle({ rows: base({ 6: 'smismsms', 7: 'iisiimsm' }) });
    expect(playerMove(five, { x: 2, y: 6 }, { x: 2, y: 7 }, c).state.pending).toEqual([{ target: { type: 'anywhere' }, damage: 2, source: 'Time', sourceTile: { kind: 'junk', id: 'time' } }]);
    // 3 Time with +4 Strengthen count as 7: 3 damage.
    const strong = makeBattle({ rows: base({ 7: 'iisismsm' }), state: (x) => (x.board.cells[7 * 8]!.strength = 4) });
    expect(playerMove(strong, { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.pending[0].damage).toBe(3);
  });
});

describe('fruit', () => {
  it('Kindness: an adjacent Supportive tile joins another tool’s set as +1', () => {
    const s = makeBattle({ rows: base({ 6: 'msWsmsms', 7: 'TTsTsmsm' }), player: (p) => (p.tools[3].sockets[0] = 'kindness') });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.player.block).toBe(4);
  });

  it('Peace +1 Block per tile; Goodness heals; Self-Control +1 move once per turn', () => {
    const s = makeBattle({
      rows: base({ 7: 'TTsTsmsm' }),
      player: (p) => { p.tools[2].sockets = ['peace', 'goodness', 'self_control']; p.hp = 10; },
    });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.player.block).toBe(6);
    expect(r.state.player.hp).toBe(11);
    expect(r.state.movesLeft).toBe(3); // 3 − 1 + Focus 1
    r = playerMove(r.state, { x: 5, y: 3 }, { x: 6, y: 3 }, c);
    expect(r.state.movesLeft).toBe(2); // no set this time
  });

  it('Faithfulness +1 damage per hit; Patience +1 HP on placed Stones', () => {
    const s = makeBattle({ rows: base({ 7: 'WWsWsmsm' }), player: (p) => (p.tools[3].sockets = ['faithfulness', 'patience', null]) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'anywhere' }, damage: 2, onDestroy: { kind: 'blessing' }, onDestroyHp: 4 });
  });

  it('Gentleness: Sturdy tool tiles survive a Worry step', () => {
    const s = makeBattle({ rows: base({ 1: 'Tmsmsmsm' }), player: (p) => (p.tools[2].sockets[0] = 'gentleness') });
    const r = endTurn(s, c);
    expect(at(r.state, 0, 0)?.kind).toBe('enemy');
    expect(at(r.state, 0, 1)).toMatchObject({ kind: 'tool', hp: 1 });
  });

  it('Joy: Shining tiles damage adjacent enemy tiles at the end of your turn', () => {
    const s = makeBattle({ rows: base({ 0: 'XsmsmsXT' }), player: (p) => (p.tools[2].sockets[0] = 'joy') });
    const r = endTurn(s, c);
    expect(r.state.board.cells.filter((t) => t?.kind === 'enemy').length).toBe(1);
  });
});

describe('enemy turn', () => {
  it('a Worry deals 1 damage to the tile below and moves in when it breaks', () => {
    const s = makeBattle({ rows: base({}) });
    const below = at(s, 0, 1)!.uid;
    const r = endTurn(s, c);
    expect(at(r.state, 0, 1)?.kind).toBe('enemy');
    expect(r.state.board.cells.some((t) => t?.uid === below)).toBe(false);
    expect(r.state.round).toBe(2);
    expect(r.state.movesLeft).toBe(3);
  });

  it('a Stone stops a Worry for two turns (3 HP), then breaks', () => {
    const s = makeBattle({ rows: base({ 1: 'Omsmsmsm' }) });
    let r = endTurn(s, c);
    expect(at(r.state, 0, 0)?.kind).toBe('enemy');
    expect(at(r.state, 0, 1)).toMatchObject({ kind: 'blessing', hp: 2 });
    r = endTurn(r.state, c);
    expect(at(r.state, 0, 0)?.kind).toBe('enemy');
    expect(at(r.state, 0, 1)).toMatchObject({ kind: 'blessing', hp: 1 });
    r = endTurn(r.state, c);
    expect(at(r.state, 0, 1)?.kind).toBe('enemy');
  });

  it('enemy tiles never damage each other; a column moves together from the bottom up', () => {
    const s = makeBattle({ rows: base({ 1: 'Xmsmsmsm' }) });
    const r = endTurn(s, c);
    expect(at(r.state, 0, 1)?.kind).toBe('enemy');
    expect(at(r.state, 0, 2)?.kind).toBe('enemy');
  });

  it('from the bottom row a Worry hits you for 1; Block absorbs first; Block clears on your turn', () => {
    const s = makeBattle({ rows: base({ 7: 'XXsmsmsm' }), state: (x) => (x.player.block = 1) });
    const r = endTurn(s, c);
    expect(r.state.player.hp).toBe(19);
    expect(r.state.player.block).toBe(0);
    expect(at(r.state, 0, 7)?.kind).toBe('enemy');
  });

  it('Block only absorbs damage: it no longer stops enemy steps', () => {
    const s = makeBattle({ rows: base({ 4: 'msXsmsms' }), state: (x) => (x.player.block = 2) });
    const r = endTurn(s, c);
    expect(at(r.state, 2, 5)?.kind).toBe('enemy'); // stepped down
    expect(at(r.state, 0, 1)?.kind).toBe('enemy'); // so did the top one
    expect(r.state.player.block).toBe(0); // unused Block clears on your turn
  });

  it('defeat when Courage reaches 0', () => {
    const s = makeBattle({ rows: base({ 7: 'Xmsmsmsm' }), player: (p) => (p.hp = 1) });
    const r = endTurn(s, c);
    expect(r.state.outcome).toBe('defeat');
  });
});

describe('winning', () => {
  it('victory the moment no enemy tiles are left on the board', () => {
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    r = place(r.state, { x: 0, y: 1 }, c); // the Worry fell from (0,0) to (0,1) before placing
    expect(r.state.outcome).toBe('victory');
    expect(r.events.at(-1)?.event).toEqual({ type: 'battleEnd', outcome: 'victory' });
  });
});

describe('abilities', () => {
  const withAbilities = makeBattle({ rows: base({}), player: (p) => (p.abilities = ['stand_firm', 'revival', 'abstain', 'many_fish'].map((id) => ({ id, uses: 3 }))) });

  it('Stand Firm +5 Block; Revival +3 moves; both cost no move', () => {
    let r = useAbility(withAbilities, 0, c);
    expect(r.state.player.block).toBe(5);
    r = useAbility(r.state, 1, c);
    expect(r.state.movesLeft).toBe(6);
    expect(r.state.player.abilities[0].uses).toBe(2);
  });

  it('a shape or line can hang off the board: only the cells on it are hit', () => {
    let r = useAbility(withAbilities, 3, c); // Many Fish: line of 3
    const before = at(r.state, 0, 7)!;
    const cells = placementCells(r.state, r.state.pending[0], { x: 0, y: 6 }, 'v');
    expect(cells).toEqual([{ x: 0, y: 6 }, { x: 0, y: 7 }]);
    const aim = previewPlacements(r.state, [{ x: -1, y: 7 }], 'h');
    expect(aim.cells).toEqual([{ x: 0, y: 7 }, { x: 1, y: 7 }]);
    r = place(r.state, { x: 0, y: 6 }, c, 'v');
    expect(r.state.phase).toBe('player');
    expect(r.events.some((e) => e.event.type === 'damaged' && e.event.uids.includes(before.uid))).toBe(true);
  });

  it('Abstain deals 10 damage to one tile; Many Fish 1 damage to a line of 3', () => {
    let r = useAbility(withAbilities, 2, c);
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'anywhere' }, damage: 10 });
    r = place(r.state, { x: 3, y: 3 }, c);
    r = useAbility(r.state, 3, c);
    expect(() => place(r.state, { x: 0, y: 8 }, c, 'v')).toThrow(); // entirely off the board
    r = place(r.state, { x: 0, y: 1 }, c, 'v');
    expect(r.state.phase).toBe('player');
  });
});

describe('pattern picture', () => {
  it('Harder Choices: Worries on the top 2 and bottom 2 rows of the board, nothing coming', () => {
    const row = (r: (string | null)[]) => (r.every((x) => x === 'worry') ? 'W' : r.every((x) => x === null) ? '.' : '?');
    expect(startingGrid(content, 'harder_choices').map(row).join('')).toBe('WW....WW');
    expect(upcomingGrid(content, 'harder_choices', Array(8).fill(8)).map(row).join('')).toBe('........');
  });

  it('columns advance independently: a column that pulled one tile in shows its next one at the bottom', () => {
    const g = upcomingGrid(content, 'financial_stress', [8, 8, 11, 8, 8, 8, 8, 8]);
    expect(g[7][2]).toBeNull(); // column 2 is three rows further on: row 12 (no Greed) is next
    expect(g[7][3]).toBe('greed'); // column 3 still has row 9 (Greed) next
  });
});

describe('placing a group', () => {
  it('The Word: all 3 picks are chosen together; the same tile can be picked twice; the preview says what breaks', () => {
    const s = makeBattle({ rows: base({ 7: 'WWsWsmsm' }), state: (x) => { x.board.cells[5 * 8 + 5] = { uid: 4000, kind: 'blessing', id: 'stone', hp: 2, maxHp: 2 }; } });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(pendingGroupSize(r.state)).toBe(3);
    const targets = [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 7, y: 3 }];
    const pv = previewPlacements(r.state, targets, 'h');
    expect(pv.damage.get(4000)).toBe(2);
    expect(pv.deleted.has(4000)).toBe(true);
    expect(() => placeGroup(r.state, targets.slice(0, 2), c)).toThrow(); // all 3 must be chosen
    const done = placeGroup(r.state, targets, c);
    expect(done.state.board.cells.some((t) => t?.uid === 4000)).toBe(false); // broken, and a new Stone took its place
    expect(at(done.state, 5, 5)?.kind).toBe('blessing');
    expect(done.state.phase).toBe('player');
  });
});

describe('Greed and Financial Stress', () => {
  it('Financial Stress: Worries in the edge columns on rows 7 and 8, 4 Greed on row 8; 24 more to come', () => {
    const p = createPlayer(content);
    const { state } = createBattle({ player: p, enemyId: 'financial_stress', loadout: ['t1', 't2', 't3'], seed: 7 }, content);
    const enemyAt = state.board.cells.map((t, i) => (t?.kind === 'enemy' ? i : -1)).filter((i) => i >= 0);
    expect(enemyAt).toEqual([0, 2, 3, 4, 5, 7, 8, 15]); // row 8 (top): Worry, 4 Greed, Worry; row 7: the edge Worries
    expect(state.board.cells[2]?.id).toBe('greed');
    expect(enemyToCome(state, content)).toBe(24);
    const next = upcomingGrid(content, 'financial_stress', Array(8).fill(8));
    expect(next[7]).toEqual(['worry', null, 'greed', 'greed', 'greed', 'greed', null, 'worry']); // row 9, next in
    expect(next.slice(6).flat().filter((t) => t === 'greed')).toHaveLength(8); // rows 9–10 still to come (row 8 is on the board)
  });

  it('Greed has 3 HP and takes 2 steps down per enemy turn', () => {
    const s = makeBattle({ rows: base({ 1: 'sGsmsmsm' }) });
    const r = endTurn(s, c);
    const g = r.state.board.cells.findIndex((t) => t?.id === 'greed');
    expect(g).toBe(3 * 8 + 1); // from row y=1 to y=3
    expect(r.state.board.cells[g]?.hp).toBe(3);
  });

  it('at the end of the enemy turn, tool tiles next to Greed turn into junk', () => {
    // Greed at (4,6) stays put on a Stone; tools to its left and right become Time or Space.
    const s = makeBattle({ rows: base({ 6: 'msmTGTms', 7: 'smsmOmsm' }) });
    const r = endTurn(s, c);
    expect(at(r.state, 4, 6)?.id).toBe('greed');
    for (const x of [3, 5]) expect(['mud', 'space']).toContain(at(r.state, x, 6)?.id); // the junk in play (test pool: Mud, Space)
    expect(r.events.some((e) => e.event.type === 'created')).toBe(true);
  });
});

describe('Depression and All Quiet', () => {
  it('All Quiet: a mirrored Depression zigzag on rows 1–4 (2 on the bottom row), nothing else, nothing to come', () => {
    const p = createPlayer(content);
    const { state } = createBattle({ player: p, enemyId: 'all_quiet', loadout: ['t1', 't2', 't3'], seed: 7 }, content);
    const kind = (id: string) => state.board.cells.map((t, i) => (t?.id === id ? i : -1)).filter((i) => i >= 0);
    expect(kind('depression')).toEqual([32, 39, 41, 46, 48, 55, 57, 62]); // (0,4) (7,4) (1,5) (6,5) (0,6) (7,6) (1,7) (6,7)
    expect(kind('worry')).toEqual([]);
    expect(enemyToCome(state, content)).toBe(0);
    expect(content.enemies.all_quiet.tier).toBe('elite');
  });

  it("Depression doesn't move; at the end of the enemy turn it deals 1 damage to a random tool, junk or blessing neighbour, and takes its place if it breaks", () => {
    const picked = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = makeBattle({ rows: base({ 4: 'msmsOsms', 5: 'smsTDism', 6: 'msmsWsms' }), state: (x) => { x.rng = seed; } });
      const r = endTurn(s, c);
      expect(at(r.state, 4, 5)?.id).toBe('depression');
      // Neighbours: three 1 HP tools at (3,5), (5,5), (4,6), and the Stone above (4,4, a blessing with 3 HP).
      const turned = [[3, 5], [5, 5], [4, 6]].filter(([x, y]) => at(r.state, x, y)?.id === 'depression');
      const stone = at(r.state, 4, 4)!;
      expect(stone.id).toBe('stone'); // 1 damage never breaks a Stone
      if (stone.hp === 2) {
        expect(turned).toHaveLength(0);
        picked.add('stone');
      } else {
        expect(turned).toHaveLength(1);
        expect(at(r.state, turned[0][0], turned[0][1])?.hp).toBe(3);
        expect(r.events.some((e) => e.event.type === 'created')).toBe(true);
        picked.add(turned[0].join(','));
      }
      expect(at(r.state, 2, 5)?.id).toBe('space'); // new Depression doesn't spread until next turn
    }
    expect(picked.size).toBe(4); // it's random: over 20 seeds each neighbour gets picked
  });

  it('a Stone next to Depression takes three hits to break, then Depression takes its place', () => {
    const s = makeBattle({ rows: base({ 4: 'msmsOsms', 5: 'smsODOsm', 6: 'msmsOsms' }) });
    const r1 = endTurn(s, c);
    const stones = (st: typeof s) => [[4, 4], [3, 5], [5, 5], [4, 6]].map(([x, y]) => at(st, x, y)!);
    expect(stones(r1.state).filter((t) => t.id === 'stone' && t.hp === 2)).toHaveLength(1);
    expect(stones(r1.state).some((t) => t.id === 'depression')).toBe(false);
    // Keep hitting: within a few turns one Stone has taken three hits and turned.
    let st = r1.state;
    for (let k = 0; k < 6 && !stones(st).some((t) => t.id === 'depression'); k++) st = endTurn(st, c).state;
    expect(stones(st).some((t) => t.id === 'depression')).toBe(true);
  });

  it('Depression breaks Community (1 HP) in one hit and takes its place', () => {
    const picked = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const s = makeBattle({ rows: base({ 4: 'msmsOsms', 5: 'smsTDism', 6: 'msmsWsms' }), state: (x) => { x.rng = seed; } });
      s.board.cells[4 * 8 + 4] = { uid: 999, kind: 'blessing', id: 'community', hp: 1, maxHp: 1 };
      if (at(endTurn(s, c).state, 4, 4)?.id === 'depression') picked.add('community');
    }
    expect(picked.has('community')).toBe(true);
  });

  it('two Depressions never take the same tile in one turn', () => {
    // Both touch the Thanksgiving at (4,5). Once one breaks it, it's Depression and the other picks something else:
    // every turn exactly two tiles are hit (a 1 HP tile turns, or a Stone cracks).
    for (let seed = 1; seed <= 20; seed++) {
      const s = makeBattle({ rows: base({ 4: 'msmOmOms', 5: 'smODTDsm', 6: 'msmOmOms' }), state: (x) => { x.rng = seed; } });
      const r = endTurn(s, c);
      const turned = r.state.board.cells.filter((t) => t?.id === 'depression').length - 2;
      const cracked = r.state.board.cells.filter((t) => t?.id === 'stone' && t.hp === 2).length;
      expect(turned + cracked).toBe(2);
    }
  });

  describe('Depression acts above the board (actsAboveBoard): the 8 rows above are positions too', () => {
    // The Depression at (4,0) is boxed in by Depressions, so the tile above the board is its only target.
    const boxed = () => makeBattle({ rows: base({ 0: 'msmDDDsm', 1: 'smsmDmsm' }) });
    const depressions = (st: BattleState) => st.board.cells.filter((t) => t?.id === 'depression').length
      + (st.above ?? []).flat().filter((t) => t.id === 'depression').length;

    it('from the top row it can spread into the next tile above: it drops in next, shows in Coming next and counts as to come', () => {
      const s = boxed();
      const before = enemyToCome(s, c);
      const r = endTurn(s, c);
      expect(r.state.above?.[4][0]).toMatchObject({ kind: 'enemy', id: 'depression', hp: 3 });
      expect(r.state.genPos[4]).toBeGreaterThan(s.genPos[4]); // the generator moved past the tiles it generated
      expect(enemyToCome(r.state, c)).toBeGreaterThanOrEqual(before + 1);
      const view = r.events[r.events.length - 1].after;
      expect(view.above[4][0]).toBe('depression');
      expect(upcomingGrid(c, r.state.enemyId, view.genPos, 8, view.above)[7][4]).toBe('depression'); // bottom row = next to drop
      expect(r.events.some((e) => e.event.type === 'effect' && /spread into the next tile above the board/.test(e.event.text))).toBe(true);
    });

    it('a tile generated early is the next to drop into its column', () => {
      // Prayer ×3 along the bottom of columns 0–2: each column refills one tile, column 0's from its early tile.
      const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }) });
      s.above = [[{ uid: 900, kind: 'enemy', id: 'depression', hp: 3, maxHp: 3 }], [], [], [], [], [], [], []];
      const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
      expect(at(r.state, 0, 0)?.uid).toBe(900);
      expect(r.state.above?.[0]).toEqual([]);
      expect(r.state.genPos[0]).toBe(s.genPos[0]); // nothing new generated for that column
    });

    it("hitting a Stone above the board only cracks it (no spread), and an enemy tile there isn't a target", () => {
      const s = boxed();
      s.above = [[], [], [], [], [{ uid: 901, kind: 'blessing', id: 'stone', hp: 3, maxHp: 3 }], [], [], []];
      expect(endTurn(s, c).state.above?.[4][0]).toMatchObject({ uid: 901, id: 'stone', hp: 2 });
      s.above[4] = [{ uid: 902, kind: 'enemy', id: 'worry', hp: 1, maxHp: 1 }];
      expect(endTurn(s, c).state.above?.[4][0]).toMatchObject({ uid: 902, id: 'worry', hp: 1 });
    });

    it('a Depression above the board spreads there, or down onto the board from the lowest row above', () => {
      const where = new Set<string>();
      for (let seed = 1; seed <= 20; seed++) {
        const s = makeBattle({ rows: base({}), state: (x) => { x.rng = seed; } });
        s.above = [[], [], [], [{ uid: 903, kind: 'enemy', id: 'depression', hp: 3, maxHp: 3 }], [], [], [], []];
        const r = endTurn(s, c);
        expect(depressions(r.state)).toBe(2); // it spread exactly once (everything it can reach here is 1 HP)
        // Columns stay in order: every column's early tiles start at the next row of the generator.
        for (const col of r.state.above ?? []) expect(col.every(Boolean)).toBe(true);
        where.add(r.state.board.cells.some((t) => t?.id === 'depression') ? 'board' : 'above');
      }
      expect(where).toEqual(new Set(['board', 'above']));
    });

    it('an old save with one early tile per column still loads', () => {
      const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }) });
      s.ahead = [{ uid: 904, kind: 'enemy', id: 'depression', hp: 3, maxHp: 3 }, null, null, null, null, null, null, null];
      const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
      expect(at(r.state, 0, 0)?.uid).toBe(904);
      expect(r.state.ahead).toBeUndefined();
    });

    it('the flag is on Depression only, and its popup says so', () => {
      expect(Object.values(content.enemyTiles).filter((t) => t.actsAboveBoard).map((t) => t.id)).toEqual(['depression']);
      expect(content.enemyTiles.depression.description).toMatch(/Acts above the board/);
    });
  });

  describe('Success of Others', () => {
    const start = (seed = 7) => createBattle({ player: createPlayer(content), enemyId: 'success_of_others', loadout: ['t1', 't2', 't3'], seed }, content).state;

    it('an empty board, 2 Depressions 4 rows above it: . . . D D . . .', () => {
      const s = start();
      expect(s.board.cells.some((t) => t?.kind === 'enemy')).toBe(false);
      expect(s.outcome).toBeNull(); // Clear Everything: they're still to come
      expect(enemyToCome(s, content)).toBe(2);
      const grid = upcomingGrid(content, 'success_of_others', s.genPos); // the 8 rows above, top first
      expect(grid[4]).toEqual([null, null, null, 'depression', 'depression', null, null, null]); // 4 rows up
      expect(grid.filter((row) => row.some(Boolean))).toHaveLength(1);
      expect(winConditions(content, 'success_of_others')).toEqual([{ type: 'clearAll' }]);
    });

    it('on the first enemy turn both Depressions appear above the board and spread down through the waiting tiles', () => {
      const r = endTurn(start(), content);
      // above[x] is nearest first: index 3 is 4 rows up, where they start.
      expect(r.state.above?.[3][3]).toMatchObject({ id: 'depression' });
      expect(r.state.above?.[4][3]).toMatchObject({ id: 'depression' });
      expect((r.state.above ?? []).flat().filter((t) => t.id === 'depression')).toHaveLength(4);
      expect(r.state.outcome).toBeNull();
    });

    it('Clear Everything: won once the board has no enemy tiles and none are still to come', () => {
      const won = (genPos: number) => {
        const s = makeBattle({ rows: base({ 0: 'msmsmsms', 7: 'PPsPsmsm' }) });
        s.enemyId = 'success_of_others';
        s.genPos = Array(8).fill(genPos);
        return playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, content).state.outcome;
      };
      expect(won(8)).toBeNull(); // the two Depressions are still to come
      expect(won(12)).toBe('victory');
    });
  });

  it('Depression on the bottom row hits the player for 1 each enemy turn, and Block absorbs it', () => {
    const s = makeBattle({ rows: base({ 7: 'smsmDmsm' }) });
    const r = endTurn(s, c);
    expect(r.state.player.hp).toBe(s.player.hp - 1);
    expect(at(r.state, 4, 7)?.id).toBe('depression'); // it stays put
    s.player.block = 1;
    expect(endTurn(s, c).state.player.hp).toBe(s.player.hp);
  });
});

describe('placement groups', () => {
  it('placements with different shapes are aimed separately, not as one group', () => {
    const s = makeBattle({ rows: base({}) });
    s.phase = 'placing';
    s.pending = [
      { target: { type: 'shape', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }, damage: 3, source: 'Prayer' },
      { target: { type: 'shape', cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }] }, damage: 3, source: 'Prayer' },
    ];
    expect(pendingGroupSize(s)).toBe(1);
    s.pending[1] = structuredClone(s.pending[0]);
    expect(pendingGroupSize(s)).toBe(2);
  });
});

describe('Preaching and Locked', () => {
  it('Preaching: Choose anywhere (any tile), 1 per tile in the set; Dmg 1; targets that survive are Locked', () => {
    // A Greed (3 HP) and a Worry (1 HP) on top; both fall one row when the set clears.
    const s = makeBattle({ rows: base({ 0: 'GmXsmsms', 7: 'KKsKsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.phase).toBe('placing');
    expect(r.state.pending).toHaveLength(3);
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'anywhere' }, damage: 1, apply: 'locked' });
    const greed = { x: 0, y: 1 }, worry = at(r.state, 2, 1)!;
    expect(worry.id).toBe('worry');
    const done = placeGroup(r.state, [greed, greed, { x: 2, y: 1 }], c).state;
    const g = at(done, 0, 1)!;
    expect(g.hp).toBe(1); // 3 − 1 − 1
    expect(isLocked(g, done.round)).toBe(true);
    // The Worry died to the hit, so nothing kept its lock.
    expect(done.board.cells.some((t) => t?.uid === worry.uid)).toBe(false);
    expect(done.board.cells.filter((t) => t && isLocked(t, done.round)).map((t) => t!.uid)).toEqual([g.uid]);
  });

  it('Fellowship: its set becomes Community tiles in place, so nothing falls; Critical is kept for the next set', () => {
    const s = makeBattle({ rows: base({ 7: 'LLsLsmsm' }), state: (x) => { x.player.critical = 1; } });
    const above = [0, 1, 2].map((x) => at(s, x, 6)!.uid);
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect([0, 1, 2].map((x) => at(r.state, x, 7)?.id)).toEqual(['community', 'community', 'community']);
    expect([0, 1, 2].map((x) => at(r.state, x, 6)!.uid)).toEqual(above); // nothing fell
    expect(r.state.pending).toEqual([]);
    expect(r.state.player.critical).toBe(1);
  });

  it('Community never forms sets, even 3 in a row', () => {
    const s = makeBattle({ rows: base({ 7: 'cccsmsms' }) });
    expect(findSets(s)).toEqual([]);
  });

  describe('Community: End of turn, +1 Block per Community tile in a line of 3+', () => {
    const block = (rows: Record<number, string>, state?: (x: BattleState) => void) => {
      const r = endTurn(makeBattle({ rows: base(rows), state }), c);
      const line = r.events.map((e) => e.event).find((e) => e.type === 'effect' && e.source === 'Community');
      return line?.type === 'effect' ? Number(/\+(\d+) Block/.exec(line.text)![1]) : 0;
    };
    it('3 in a row: 3; 3 apart: 0; 2×2: 0', () => {
      expect(block({ 7: 'cccsmsms' })).toBe(3);
      expect(block({ 7: 'csmcsmcs' })).toBe(0);
      expect(block({ 6: 'ccsmsmsm', 7: 'ccmsmsms' })).toBe(0);
    });
    it('an L counts every tile once; a 4th tile off the line adds nothing', () => {
      expect(block({ 5: 'cmsmsmsm', 6: 'csmsmsms', 7: 'cccsmsmc' })).toBe(5);
    });
    it('a Locked Community gives nothing but still makes the line', () => {
      expect(block({ 7: 'cccsmsms' }, (x) => { x.board.cells[7 * 8 + 1]!.lockedUntil = 1; })).toBe(2);
    });
    it('Strengthen counts in a line (+1 per point) and is used up when the tile activates; a loose one gives nothing and leaves', () => {
      const str = (x: BattleState, i: number, n: number) => { x.board.cells[i]!.strength = n; };
      // A line of 3 with +2 on two of them: 3 + 2 + 2 = 7. A loose Community with +2 gives nothing (and leaves).
      const s = makeBattle({ rows: base({ 5: 'csmsmsms', 7: 'cccsmsms' }), state: (x) => { str(x, 7 * 8, 2); str(x, 7 * 8 + 1, 2); str(x, 5 * 8, 2); } });
      const r = endTurn(s, c);
      const line = r.events.map((e) => e.event).find((e) => e.type === 'effect' && e.source === 'Community');
      expect(line?.type === 'effect' && line.text).toContain('+7 Block');
      expect([0, 1, 2].map((x) => at(r.state, x, 7)?.strength ?? 0)).toEqual([0, 0, 0]);
      expect(r.state.board.cells.filter((t) => t?.id === 'community')).toHaveLength(3); // the loose one left
    });
    it('turnEndFiring: the tiles that will activate, not Locked ones; a loose one only leaves', () => {
      const s = makeBattle({ rows: base({ 5: 'csmsmsms', 7: 'cccsmsms' }), state: (x) => { x.board.cells[7 * 8 + 2]!.lockedUntil = 1; } });
      const firing = turnEndFiring(s.board, s.round, s, c);
      expect([...firing.keys()]).toEqual([5 * 8, 7 * 8, 7 * 8 + 1]);
      expect(firing.get(5 * 8)).toEqual([{ type: 'removeSelf', unlessInLine: true }]);
      expect(firing.get(7 * 8)!.map((e) => e.type)).toEqual(['gain']);
    });
    it('a loose Community leaves at the end of your turn and the tiles above fall; a line stays', () => {
      const s = makeBattle({ rows: base({ 5: 'smscsmsm', 7: 'cccsmsms' }) });
      const above = at(s, 3, 4)!.uid;
      const r = endTurn(s, c);
      expect(r.events.some((e) => e.event.type === 'removed' && e.event.uids.includes(at(s, 3, 5)!.uid))).toBe(true);
      expect(at(r.state, 3, 5)?.uid).toBe(above);
      expect([0, 1, 2].map((x) => at(r.state, x, 7)?.id)).toEqual(['community', 'community', 'community']);
    });
    it('a Locked loose Community stays (Locked tiles skip End of turn)', () => {
      const s = makeBattle({ rows: base({ 5: 'smscsmsm' }), state: (x) => { x.board.cells[5 * 8 + 3]!.lockedUntil = 1; } });
      expect(at(endTurn(s, c).state, 3, 5)?.id).toBe('community');
    });
    it('the Block covers this enemy turn: a Worry on the bottom row is blocked, the rest becomes Momentum', () => {
      const s = makeBattle({ rows: base({ 7: 'cccsmsmX' }) });
      const r = endTurn(s, c);
      expect(r.state.player.hp).toBe(s.player.hp);
      expect(r.state.player.momentum).toBe(s.player.momentum + 2);
    });
  });

  it("a Locked tile doesn't move or hit you during the enemy turn, and the lock wears off on your next turn", () => {
    const s = makeBattle({ rows: base({ 4: 'msXsmsms', 7: 'smsmsmsX' }), state: (x) => {
      x.board.cells[4 * 8 + 2]!.lockedUntil = 1;
      x.board.cells[7 * 8 + 7]!.lockedUntil = 1;
    } });
    const r = endTurn(s, c);
    expect(at(r.state, 2, 4)?.kind).toBe('enemy'); // stayed put
    expect(at(r.state, 0, 1)?.kind).toBe('enemy'); // the unlocked one moved
    expect(r.state.player.hp).toBe(s.player.hp); // the Locked one on the bottom row didn't hit
    expect(isLocked(at(r.state, 2, 4), r.state.round)).toBe(false);
    const r2 = endTurn(r.state, c);
    expect(at(r2.state, 2, 5)?.kind).toBe('enemy'); // moves again
    expect(r2.state.player.hp).toBe(s.player.hp - 1);
  });

  it('a Locked Depression does not spread', () => {
    const s = makeBattle({ rows: base({ 5: 'smsmDTsm' }), state: (x) => (x.board.cells[5 * 8 + 4]!.lockedUntil = 1) });
    const r = endTurn(s, c);
    expect(r.state.board.cells.filter((t) => t?.id === 'depression')).toHaveLength(1);
  });
});

describe('Anoint and Strengthen', () => {
  it("Anoint: Choose shape (the set's shape); Dmg 0; +2 Strengthen on each tile under it", () => {
    const s = makeBattle({ rows: base({ 7: 'AAsAsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending).toHaveLength(1);
    expect(r.state.pending[0]).toMatchObject({ target: { type: 'shape', cells: [0, 1, 2].map((x) => ({ x, y: 0 })) }, damage: 0, apply: 'strengthen', applyAmount: 2 });
    // A line of 3 over (3..5, 7): each gets +2.
    const once = placeGroup(r.state, [{ x: 3, y: 7 }], c).state;
    expect([3, 4, 5].map((x) => at(once, x, 7)?.strength)).toEqual([2, 2, 2]);
  });

  it('a Strengthened tile makes its set count 1 tile bigger per point', () => {
    // Thanksgiving ×3 with +2 Strengthen on one tile: 5 Block.
    const s = makeBattle({ rows: base({ 7: 'TTsTsmsm' }), state: (x) => (x.board.cells[7 * 8]!.strength = 2) });
    expect(playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.player.block).toBe(5);
  });

  it('Strengthen in the middle of a line still grows the line, at the nearer end (here: either, so the right)', () => {
    // Prayer ×3 at x=0..2 after the swap; +2 Strengthen on the middle tile (x=1): a straight line of 5.
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.board.cells[7 * 8 + 1]!.strength = 2) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].target).toEqual({ type: 'shape', cells: [0, 1, 2, 3, 4].map((x) => ({ x, y: 0 })) });
  });

  it('Strengthen near the left end grows the line to the left', () => {
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.board.cells[7 * 8]!.strength = 1) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].target).toEqual({ type: 'shape', cells: [0, 1, 2, 3].map((x) => ({ x, y: 0 })) });
  });

  it("Strengthen grows a placed shape by 1 cell per point, continuing the line through the tile", () => {
    // Prayer ×3 in a row with +1 Strengthen on the right end: a line of 4.
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.board.cells[7 * 8 + 3]!.strength = 1) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].target).toEqual({ type: 'shape', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }] });
  });
  it("a grown shape stops at the board's length, so it always fits; the set still counts its full size", () => {
    // Prayer ×3 with +8 Strengthen: the line stops at 8 cells, not 11.
    const s = makeBattle({ rows: base({ 7: 'PPsPsmsm' }), state: (x) => (x.board.cells[7 * 8]!.strength = 8) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].target).toEqual({ type: 'shape', cells: [0, 1, 2, 3, 4, 5, 6, 7].map((x) => ({ x, y: 0 })) });
    // Thanksgiving ×3 with +8: 11 Block, uncapped.
    const t = makeBattle({ rows: base({ 7: 'TTsTsmsm' }), state: (x) => (x.board.cells[7 * 8]!.strength = 8) });
    expect(playerMove(t, { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.player.block).toBe(11);
  });
});

describe('Worship', () => {
  it('Set formed: place a 3×3 square for a set of 3, 4×4 for a set of 4', () => {
    const s = makeBattle({ rows: base({ 7: 'VVsVsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c).state;
    expect(r.phase).toBe('placing');
    expect(r.pending[0].target).toEqual({ type: 'shape', cells: [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => ({ x, y }))), filter: ['junk'] });
    expect(r.pending[0].damage).toBe(1);
    // Swap (2,6) down into (2,7): Worship ×4 along the bottom row.
    const s4 = makeBattle({ rows: base({ 6: 'msVsmsms', 7: 'VVsVmsms' }) });
    const t = playerMove(s4, { x: 2, y: 6 }, { x: 2, y: 7 }, c).state.pending[0].target;
    expect(t.type === 'shape' && t.cells.length).toBe(16);
  });

  it('deals 1 damage only to Junk under the square: tools and enemy tiles are untouched', () => {
    const s = makeBattle({ rows: base({ 0: 'XPsmsmsm', 7: 'VVsVsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    // The set clearing shifted the top row down, so read the 3×3 from the settled board.
    const under = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => at(r.state, x, y)!));
    const spared = under.filter((t) => t.kind !== 'junk').map((t) => t.uid);
    const junk = under.filter((t) => t.kind === 'junk').map((t) => t.uid);
    expect(spared.length).toBeGreaterThanOrEqual(2); // the Worry and the Prayer
    const preview = previewPlacements(r.state, [{ x: 0, y: 0 }], 'h');
    expect(preview.cells).toHaveLength(9);
    for (const u of spared) expect(preview.damage.has(u)).toBe(false);
    r = place(r.state, { x: 0, y: 0 }, c);
    const left = new Set(r.state.board.cells.map((t) => t?.uid));
    for (const u of spared) expect(left.has(u)).toBe(true);
    for (const u of junk) expect(left.has(u)).toBe(false);
  });

  it('skips blessings: Community and Stones under the square are untouched', () => {
    const s = makeBattle({ rows: base({ 0: 'cOsmsXsm', 7: 'VVsVsmsm' }) }); // the Worry keeps the battle going
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    const under = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => at(r.state, x, y)!));
    const blessed = under.filter((t) => t.kind === 'blessing');
    expect(blessed.map((t) => t.id).sort()).toEqual(['community', 'stone']);
    r = place(r.state, { x: 0, y: 0 }, c);
    for (const t of blessed) expect(r.state.board.cells.find((x) => x?.uid === t.uid)).toMatchObject({ hp: t.hp });
  });

  it('is a Support tool', () => {
    expect(c.tools.worship.role).toBe('support');
  });
});

describe('per-fight tile speed', () => {
  it('Harder Choices: Worries take 2 steps per enemy turn; other fights keep speed 1', () => {
    expect(enemyTileSpeed(content, 'harder_choices', 'worry')).toBe(2);
    expect(enemyTileSpeed(content, 'financial_stress', 'worry')).toBe(1);
    const s = makeBattle({ rows: base({ 1: 'sXsmsmsm' }) });
    const hc = endTurn(s, content).state; // real content: the Harder Choices override applies
    expect(hc.board.cells.findIndex((t, i) => t?.id === 'worry' && i % 8 === 1)).toBe(3 * 8 + 1); // y=1 → y=3
  });
});

describe('refill damping', () => {
  const withP = (p: number) => ({ ...c, config: { ...c.config, refillNoMatchChance: p } });
  const matchedWaves = (r: { events: { event: { type: string } }[] }) => r.events.filter((e) => e.event.type === 'matched').length;
  // Swapping (6,0) and (7,0) makes Fasting ×3 on the top row; three new tiles drop in from Mud, Space and Time.
  const topRowSet = (seed: number) => makeBattle({
    rows: base({ 0: 'XsmsFFsF' }),
    state: (s) => { s.rng = seed; s.pool = ['mud', 'space', 'time'].map((id) => ({ kind: 'junk' as const, id, weight: 1 })); },
  });

  it('at 1, new tiles from above the board never complete a set', () => {
    for (let seed = 1; seed <= 30; seed++) expect(matchedWaves(playerMove(topRowSet(seed), { x: 6, y: 0 }, { x: 7, y: 0 }, withP(1)))).toBe(1);
  });

  it('at 0, they sometimes do (the sanity check for the test above)', () => {
    const waves = Array.from({ length: 30 }, (_, i) => matchedWaves(playerMove(topRowSet(i + 1), { x: 6, y: 0 }, { x: 7, y: 0 }, withP(0))));
    expect(waves.some((n) => n > 1)).toBe(true);
  });

  it('at 1, tiles already on the board that fall into a set still go off (strategic cascades)', () => {
    // Swap (0,4) and (0,5): Fasting ×3 down column 0. The Mud above falls to (0,7) and lines up with two more.
    const s = makeBattle({ rows: base({ 4: 'Fsmsmsms', 5: 'mmsmsmsm', 6: 'Fsmsmsms', 7: 'Fmmsmsms' }) });
    const mud = [1, 2].map((x) => at(s, x, 7)!.uid);
    const r = playerMove(s, { x: 0, y: 4 }, { x: 0, y: 5 }, withP(1));
    expect(matchedWaves(r)).toBeGreaterThanOrEqual(2);
    expect(r.state.board.cells.some((t) => t && mud.includes(t.uid))).toBe(false); // the Mud line went off
  });
});

describe('incomingHits: the enemy tiles that will hit you this enemy turn', () => {
  const uidAt = (st: ReturnType<typeof makeBattle>, x: number, y: number) => at(st, x, y)!.uid;

  it('a Speed 2 Grief one row up will hit (not only the bottom row); the Worry far up will not', () => {
    const s = makeBattle({ rows: base({ 6: 'smsYsmsm' }) });
    expect([...incomingHits(s, c)]).toEqual([uidAt(s, 3, 6)]);
  });

  it('a Stone below holds it, so it will not hit', () => {
    const s = makeBattle({ rows: base({ 5: 'smsYsmsm', 6: 'msmOmsms' }) });
    expect(incomingHits(s, c).size).toBe(0);
  });

  it('a Locked tile on the bottom row will not hit', () => {
    const s = makeBattle({ rows: base({ 7: 'smsYsmsm' }), state: (st) => { st.board.cells[7 * 8 + 3]!.lockedUntil = st.round; } });
    expect(incomingHits(s, c).size).toBe(0);
  });

  it('it matches what endTurn actually does, and changes nothing', () => {
    const s = makeBattle({ rows: base({ 6: 'smsYsmsm' }) });
    const before = JSON.stringify(s);
    incomingHits(s, c);
    expect(JSON.stringify(s)).toBe(before);
    expect(endTurn(s, c).state.player.hp).toBe(s.player.hp - 4);
  });
});

describe('Grief and The Long Night', () => {
  it('The Long Night: one row of Grief across the top of the board, a second row of 8 to come', () => {
    const p = createPlayer(content);
    const { state } = createBattle({ player: p, enemyId: 'long_night', loadout: ['t1', 't2', 't3'], seed: 7 }, content);
    const grief = state.board.cells.map((t, i) => (t?.id === 'grief' ? i : -1)).filter((i) => i >= 0);
    expect(grief).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(state.board.cells.filter((t) => t?.kind === 'enemy')).toHaveLength(8);
    expect(enemyToCome(state, content)).toBe(8);
    expect(content.enemies.long_night.tier).toBe('elite');
  });

  it('Grief takes 2 steps, breaking what is below; from the bottom row it hits you for 4 and leaves', () => {
    const s = makeBattle({ rows: base({ 6: 'smsYsmsm' }) });
    const r = endTurn(s, c);
    expect(r.state.player.hp).toBe(s.player.hp - 4);
    expect(r.state.board.cells.some((t) => t?.id === 'grief')).toBe(false);
    expect(r.events.some((e) => e.event.type === 'removed')).toBe(true);
    expect(r.state.outcome).toBeNull(); // the Worry top-left is still there
  });

  it('Block absorbs the Grief hit, and Grief still leaves', () => {
    const s = makeBattle({ rows: base({ 7: 'smsYsmsm' }), state: (st) => { st.player.block = 1; } });
    const r = endTurn(s, c);
    expect(r.state.player.hp).toBe(s.player.hp - 3);
    expect(r.state.board.cells.some((t) => t?.id === 'grief')).toBe(false);
  });

  it('a Stone holds Grief for a turn (it cracks, Grief stays put)', () => {
    const s = makeBattle({ rows: base({ 4: 'smsYsmsm', 5: 'msmOmsms' }) });
    const r = endTurn(s, c);
    expect(at(r.state, 3, 4)?.id).toBe('grief');
    expect(at(r.state, 3, 5)?.hp).toBe(2);
  });

  it('the last Grief leaving wins the battle', () => {
    const rows = Array.from({ length: 8 }, (_, y) => (y === 7 ? 'smsYsmsm' : y % 2 ? F2 : F1));
    const r = endTurn(makeBattle({ rows }), c);
    expect(r.state.outcome).toBe('victory');
    expect(r.state.player.hp).toBe(r.state.player.maxHp - 4);
  });
});

describe('Momentum', () => {
  const withMomentum = (row: string, m: number) => makeBattle({ rows: base({ 7: row }), state: (x) => { x.player.momentum = m; } });

  it('unspent Block becomes Momentum at the start of your turn, adding to what you have', () => {
    const s = makeBattle({ rows: base({}), state: (x) => { x.player.block = 4; x.player.momentum = 2; } });
    const r = endTurn(s, c); // nothing reaches you
    expect(r.state.player.block).toBe(0);
    expect(r.state.player.momentum).toBe(6);
  });

  it('Block spent on a hit is not Momentum', () => {
    const s = makeBattle({ rows: base({ 7: 'smsmXmsm' }), state: (x) => { x.player.block = 3; } });
    const r = endTurn(s, c); // the Worry on the bottom row hits for 1
    expect(r.state.player.momentum).toBe(2);
  });

  it('every 3 gives the next damage set +1 Dmg on every hit, and it spends all of it', () => {
    const r = playerMove(withMomentum('PPsPsmsm', 3), { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].damage).toBe(4);
    expect(r.state.player.momentum).toBe(0);
  });

  it('Time with 6 Momentum deals 1 + 2', () => {
    const r = playerMove(withMomentum('iisismsm', 6), { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].damage).toBe(3);
    expect(r.state.player.momentum).toBe(0);
  });

  it('less than 3 adds nothing but is still all spent', () => {
    const r = playerMove(withMomentum('PPsPsmsm', 2), { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.pending[0].damage).toBe(3);
    expect(r.state.player.momentum).toBe(0);
  });

  it('sets that deal no damage (Anoint, Thanksgiving) leave it alone', () => {
    expect(playerMove(withMomentum('AAsAsmsm', 5), { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.player.momentum).toBe(5);
    expect(playerMove(withMomentum('TTsTsmsm', 5), { x: 2, y: 7 }, { x: 3, y: 7 }, c).state.player.momentum).toBe(5);
  });

  it('abilities neither use nor spend it', () => {
    const s = makeBattle({ rows: base({}), player: (p) => (p.abilities = [{ id: 'abstain', uses: 3 }]), state: (x) => { x.player.momentum = 6; } });
    const r = useAbility(s, 0, c);
    expect(r.state.pending[0].damage).toBe(10);
    expect(r.state.player.momentum).toBe(6);
  });
});

describe('Stone', () => {
  it('never forms sets: three Stones in a line stay on the board', () => {
    const s = makeBattle({ rows: base({ 7: 'OOsOsmsm' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect([0, 1, 2].map((x) => at(r.state, x, 7)?.kind)).toEqual(['blessing', 'blessing', 'blessing']);
    expect(findSets(r.state)).toEqual([]);
  });
});

describe('win conditions', () => {
  it('fights default to Clear the Board; Bad Day is Survive 5 turns', () => {
    expect(winConditions(content, 'harder_choices')).toEqual([{ type: 'clearBoard' }]);
    expect(winConditions(content, 'bad_day')).toEqual([{ type: 'survive', turns: 5 }]);
  });

  it('Bad Day: a Worry row on top of the board, 8 more above it', () => {
    const row = (r: (string | null)[]) => (r.every((x) => x === 'worry') ? 'W' : r.every((x) => x === null) ? '.' : '?');
    expect(startingGrid(content, 'bad_day').map(row).join('')).toBe('W.......');
    const p = createPlayer(content);
    const { state } = createBattle({ player: p, enemyId: 'bad_day', loadout: ['t1', 't2', 't3'], seed: 7 }, content);
    expect(state.board.cells.filter((t) => t?.kind === 'enemy')).toHaveLength(8);
    expect(enemyToCome(state, content)).toBe(64);
  });

  it('Survive: you win at the end of turn 5 (after its enemy turn), not before', () => {
    const p = createPlayer(content);
    let s = createBattle({ player: p, enemyId: 'bad_day', loadout: ['t1', 't2', 't3'], seed: 7 }, content).state;
    for (let turn = 1; turn <= 4; turn++) {
      s = endTurn(s, content).state;
      expect(s.outcome).toBeNull();
      expect(s.round).toBe(turn + 1);
    }
    const r = endTurn(s, content);
    expect(r.state.outcome).toBe('victory');
    expect(r.events.some((e) => e.event.type === 'enemyTurn')).toBe(true); // the 5th enemy turn still happened
  });

  it('Survive only: an empty board does not win', () => {
    const surviveOnly = { ...tc, enemies: { ...tc.enemies, harder_choices: { ...tc.enemies.harder_choices, winConditions: [{ type: 'survive' as const, turns: 4 }] } } };
    const s = makeBattle({ rows: base({ 0: F1 }) }); // no enemy tiles
    expect(endTurn(s, surviveOnly).state.outcome).toBeNull();
    expect(endTurn(makeBattle({ rows: base({ 0: F1 }) }), tc).state.outcome).toBe('victory'); // Clear the Board does
  });
});

describe('fight stats', () => {
  it('counts sets by tool and the enemy tiles each set destroyed', () => {
    const s = makeBattle({ rows: base({ 1: 'XXOmsmsm', 7: 'PPsPsmsm' }) });
    let r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    r = place(r.state, { x: 0, y: 2 }, c);
    // Two Worries destroyed by Prayer; the Stone it also broke isn't an enemy tile.
    expect(r.state.stats).toMatchObject({ sets: { 'tool:prayer': 1 }, kills: { 'tool:prayer': 2 } });
  });

  it('counts damage taken by the enemy tile that hit you, and what Block absorbed', () => {
    // Two Worries on the bottom row hit for 1 each; 1 Block absorbs the first.
    const s = makeBattle({ rows: base({ 7: 'XXsmsmsm' }), state: (x) => (x.player.block = 1) });
    const r = endTurn(s, c);
    expect(r.state.stats).toMatchObject({ damageTaken: 1, blocked: 1, hitBy: { 'enemy:worry': 1 } });
    expect(fightSummary(r.state)).toMatchObject({ turns: 2, enemyId: s.enemyId, damageTaken: 1 });
  });

  it("an ability's kills count under its name", () => {
    const s = makeBattle({ rows: base({}), state: (x) => (x.player.abilities = [{ id: 'abstain', uses: 3 }]) });
    let r = useAbility(s, 0, c);
    r = place(r.state, { x: 0, y: 0 }, c);
    expect(r.state.stats?.kills).toEqual({ 'ability:Abstain': 1 });
  });

  it('a save from before stats existed still finishes with a summary', () => {
    const s = makeBattle({ rows: base({ 7: 'XXsmsmsm' }) });
    delete s.stats;
    expect(fightSummary(s)).toMatchObject({ damageTaken: 0, kills: {}, sets: {} });
    expect(endTurn(s, c).state.stats?.damageTaken).toBe(2);
  });
});
