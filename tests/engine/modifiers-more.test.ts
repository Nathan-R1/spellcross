// Energy (a linked blessing), and the Rested, Hasty, Worldly and Exhausting fight modifiers.
import { content } from '../../src/content';
import { createBattle, endTurn, findSets, playerMove, tileSpeed } from '../../src/engine/combat';
import { createPlayer, junkOptions } from '../../src/engine/run';
import { at, F1, F2, makeBattle, tc as c } from '../helpers';

/** Filler rows (a Worry top-left keeps the fight going), with `over` replacing rows by index (0 = top). */
const board = (over: Record<number, string> = {}) =>
  Array.from({ length: 8 }, (_, y) => over[y] ?? (y === 0 ? `X${F1.slice(1)}` : y % 2 ? F2 : F1));

describe('Energy (linked)', () => {
  it('. . E P P P . : the Energy next to the set counts as a Prayer, so the set is 4 (the shape too)', () => {
    const s = makeBattle({ rows: board({ 7: 'msePPsPm' }) });
    const r = playerMove(s, { x: 5, y: 7 }, { x: 6, y: 7 }, c).state;
    const pl = r.pending[0];
    expect(pl).toMatchObject({ source: 'Prayer', target: { type: 'shape' } });
    expect(pl.target.type === 'shape' && pl.target.cells).toHaveLength(4);
    expect(r.board.cells.some((t) => t?.id === 'energy')).toBe(false); // it cleared with the set
  });

  it('Energy never forms sets by itself', () => {
    const s = makeBattle({ rows: board({ 7: 'eeemsmsm' }) });
    expect(findSets(s).some((st) => st.cells.some((p) => at(s, p.x, p.y)?.id === 'energy'))).toBe(false);
  });

  it('it links any set next to it, junk included, from any side', () => {
    // Time set in row 7, Energy above its middle.
    const s = makeBattle({ rows: board({ 6: 'msesmsms', 7: 'iiminsmn' }) });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.events.some((e) => e.event.type === 'matched' && e.event.uids.includes(s.board.cells[6 * 8 + 2]!.uid))).toBe(true);
  });
});

describe('Rested', () => {
  it('3 junk taken in (Time, Space, Energy); the junk share of the pool stays 30% however many junk types', () => {
    const p = createPlayer(content);
    const mk = (junk: string[], modifiers: string[] = []) => createBattle({ player: p, enemyId: 'harder_choices', loadout: p.tools.slice(0, 3).map((t) => t.uid), seed: 3, junk, modifiers }, content).state;
    const share = (s: ReturnType<typeof mk>) => s.pool.filter((e) => e.kind !== 'tool').reduce((n, e) => n + e.weight, 0);
    const three = mk(junkOptions(content, ['rested']), ['rested']);
    expect(three.pool.filter((e) => e.kind !== 'tool').map((e) => [e.id, e.kind])).toEqual([['time', 'junk'], ['space', 'junk'], ['energy', 'blessing']]);
    expect(share(three)).toBeCloseTo(0.3);
    expect(share(mk(['time', 'space']))).toBeCloseTo(0.3);
  });
});

describe('Hasty', () => {
  it('enemy tiles are Hasty: +1 Speed, so a Worry takes 2 steps', () => {
    const rows = board({ 5: `X${F2.slice(1)}` });
    const plain = endTurn(makeBattle({ rows }), c).state;
    const hasty = makeBattle({ rows, modifiers: ['hasty'] });
    expect(at(hasty, 0, 5)?.mods).toEqual(['hasty']);
    expect(tileSpeed(c, hasty.enemyId, at(hasty, 0, 5)!)).toBe(2);
    const moved = endTurn(hasty, c).state;
    const yOf = (st: typeof plain, uid: number) => Math.floor(st.board.cells.findIndex((t) => t?.uid === uid) / 8);
    expect(yOf(plain, at(makeBattle({ rows }), 0, 5)!.uid)).toBe(6);
    expect(yOf(moved, at(hasty, 0, 5)!.uid)).toBe(7);
  });
});

describe('Worldly', () => {
  it('enemy tiles are Burning: swapping one deals 1 damage to you, swapping two deals 2', () => {
    const s = makeBattle({ rows: board({ 5: `XX${F2.slice(2)}` }), modifiers: ['worldly'] });
    expect(at(s, 0, 5)?.mods).toEqual(['burning']);
    const one = playerMove(s, { x: 1, y: 5 }, { x: 2, y: 5 }, c).state;
    expect(one.player.hp).toBe(s.player.hp - 1);
    const two = playerMove(s, { x: 0, y: 5 }, { x: 1, y: 5 }, c).state;
    expect(two.player.hp).toBe(s.player.hp - 2);
  });
});

describe('Exhausting', () => {
  it('1 fewer move each turn: 3 becomes 2, from the first turn and every turn after; tiles get no modifier', () => {
    const p = createPlayer(content);
    const mk = (modifiers: string[]) => createBattle({ player: p, enemyId: 'harder_choices', loadout: p.tools.slice(0, 3).map((t) => t.uid), seed: 3, modifiers }, content).state;
    const plain = mk([]);
    const s = mk(['exhausting']);
    expect(plain.movesLeft).toBe(3);
    expect(s.player.movesPerTurn).toBe(2);
    expect(s.movesLeft).toBe(2);
    expect(s.board.cells.some((t) => t?.mods?.length)).toBe(false);
    const next = endTurn(s, content).state;
    if (!next.outcome && next.phase === 'player') expect(next.movesLeft).toBe(2);
  });
});
