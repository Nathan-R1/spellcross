// Tolerance (junk): Set formed turns the middle of the set into a tool you choose. Repetitive offers it as junk.
import { content } from '../../src/content';
import { chooseTool, placeGroup, playerMove } from '../../src/engine/combat';
import { junkOptions } from '../../src/engine/run';
import { at, F1, F2, makeBattle, tc as c } from '../helpers';
import { chooseToolFor, resolvePlacements } from '../sim/bot';

/**
 * Filler rows on top, then `bottom` rows (the last one is the bottom row of the board). A Worry top-left keeps the
 * fight going (no enemy tiles would be a win).
 */
const rows = (...bottom: string[]) => [...Array.from({ length: 8 - bottom.length }, (_, i) => (i % 2 ? F2 : i === 0 ? `X${F1.slice(1)}` : F1)), ...bottom];

describe('Tolerance', () => {
  it('a set of 3: the middle tile waits for your choice of tool, the ends clear; it becomes that tool', () => {
    const s = makeBattle({ rows: rows('nnmnsmsm') });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    expect(r.state.phase).toBe('placing');
    const pl = r.state.pending[0];
    expect(pl.target.type).toBe('chooseTool');
    expect(pl.becomes).toHaveLength(1);
    expect(at(r.state, 1, 7)).toMatchObject({ id: 'tolerance', choosing: true, uid: pl.becomes![0] });
    expect(at(r.state, 0, 7)?.choosing).toBeUndefined(); // the ends cleared and refilled
    expect(at(r.state, 2, 7)?.choosing).toBeUndefined();
    // It's a choice, not a place on the board.
    expect(() => placeGroup(r.state, [{ x: 1, y: 7 }], c)).toThrow('Choose a tool');
    expect(() => chooseTool(r.state, 'nope', c)).toThrow('Unknown tool');
    const done = chooseTool(r.state, 't2', c).state;
    expect(at(done, 1, 7)).toMatchObject({ kind: 'tool', id: 't2' });
    expect(at(done, 1, 7)?.choosing).toBeUndefined();
    expect(done.pending).toHaveLength(0);
    expect(done.phase).toBe('player');
  });

  it('a set of 4 keeps its middle 2, and a set of 5 its middle 3 (which never re-match while waiting)', () => {
    const four = playerMove(makeBattle({ rows: rows('nnnmnsms') }), { x: 3, y: 7 }, { x: 4, y: 7 }, c).state;
    expect(four.pending[0].becomes).toHaveLength(2);
    expect([1, 2].map((x) => at(four, x, 7)?.choosing)).toEqual([true, true]);
    const five = playerMove(makeBattle({ rows: rows('nnnnmnsm') }), { x: 4, y: 7 }, { x: 5, y: 7 }, c).state;
    expect(five.pending).toHaveLength(1); // the 3 waiting Tolerance in a row don't form a new set
    expect(five.pending[0].becomes).toHaveLength(3);
    expect([1, 2, 3].map((x) => at(five, x, 7)?.choosing)).toEqual([true, true, true]);
    // Three of the chosen tool in a row are a set at once: Thanksgiving goes off (Block 1 per tile).
    const r = chooseTool(five, 't3', c);
    expect(r.events.some((e) => e.event.type === 'created')).toBe(true);
    expect(r.state.player.block).toBe(five.player.block + 3);
  });

  it('the chosen tool can make a set with its neighbours, which then goes off', () => {
    // Prayer above and below the middle: choosing Prayer makes a vertical Prayer set, which asks where to deal damage.
    const s = makeBattle({ rows: rows('msPsmsms', 'snnsnmsm', 'msPsmsms') });
    const r = playerMove(s, { x: 3, y: 6 }, { x: 4, y: 6 }, c).state;
    expect(r.pending[0].target.type).toBe('chooseTool');
    expect(at(r, 2, 6)?.choosing).toBe(true);
    const done = chooseTool(r, 't2', c).state;
    expect(done.phase).toBe('placing');
    expect(done.pending[0]).toMatchObject({ source: 'Prayer', target: { type: 'shape' } });
  });

  it('the sim bot chooses one of the battle tools and carries on', () => {
    const r = playerMove(makeBattle({ rows: rows('nnmnsmsm') }), { x: 2, y: 7 }, { x: 3, y: 7 }, c).state;
    expect(Object.keys(r.tools)).toContain(chooseToolFor(r, c));
    expect(resolvePlacements(r, c).pending.some((p) => p.target.type === 'chooseTool')).toBe(false);
  });
});

describe('Repetitive and modifier ratings', () => {
  it('Repetitive adds Tolerance to the junk options (after any replacement)', () => {
    expect(junkOptions(content, ['repetitive'])).toEqual(['time', 'space', 'tolerance']);
    expect(junkOptions(content, ['mountainous', 'repetitive'])).toEqual(['space', 'stone', 'tolerance']);
    expect(junkOptions(content, [])).toEqual(['time', 'space']);
  });

  it('every fight modifier has a rating: Mountainous 0, Windy +1, Relentless -1, Repetitive +1', () => {
    const r = Object.fromEntries(Object.values(content.fightModifiers).map((m) => [m.id, m.rating]));
    expect(r).toEqual({ mountainous: 0, windy: 1, relentless: -1, repetitive: 1 });
  });
});
