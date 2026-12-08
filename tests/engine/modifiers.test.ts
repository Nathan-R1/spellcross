// Fight modifiers and the tile modifiers they give tiles (docs/modifiers.md).

import { content } from '../../src/content';
import { createBattle, endTurn, playerMove, tileModsFor, tileTriggers, turnEndFiring } from '../../src/engine/combat';
import { createPlayer, junkOptions } from '../../src/engine/run';
import type { BattleState, Tile } from '../../src/engine/types';
import { at, F1, F2, makeBattle, tc } from '../helpers';

const c = tc;
const base = (rows: Partial<Record<number, string>>) =>
  Array.from({ length: 8 }, (_, y) => rows[y] ?? (y === 0 ? 'X' + F1.slice(1) : y % 2 ? F2 : F1));

const battle = (opts: { modifiers?: string[]; junk?: string[]; seed?: number; enemyId?: string } = {}) => {
  const p = createPlayer(content);
  return createBattle({ player: p, enemyId: opts.enemyId ?? 'harder_choices', loadout: ['t1', 't2', 't3'], seed: opts.seed ?? 7,
    ...(opts.modifiers && { modifiers: opts.modifiers }), ...(opts.junk && { junk: opts.junk }) }, content).state;
};
const tiles = (s: BattleState) => s.board.cells.filter((t): t is Tile => !!t);

describe('no modifiers', () => {
  it('the pool is the tools plus Time and Space at 0.15 each; no tile has mods', () => {
    const s = battle();
    expect(s.modifiers).toEqual([]);
    expect(s.pool.filter((e) => e.kind !== 'tool')).toEqual([{ kind: 'junk', id: 'time', weight: 0.15 }, { kind: 'junk', id: 'space', weight: 0.15 }]);
    expect(tiles(s).every((t) => !('mods' in t))).toBe(true);
    expect(tiles(s).filter((t) => t.kind === 'junk').every((t) => t.hp === 1 && t.maxHp === 1)).toBe(true);
  });

  it('an empty modifier list and the default junk give exactly the same battle', () => {
    expect(battle({ modifiers: [], junk: [...content.config.junk] })).toEqual(battle());
  });
});

describe('Mountainous', () => {
  it('Stone replaces Time: the pool is Stone and Space; Stone from the pool has Stone HP and is a blessing', () => {
    const s = battle({ modifiers: ['mountainous'], junk: junkOptions(content, ['mountainous']) });
    expect(s.pool.filter((e) => e.kind !== 'tool')).toEqual([{ kind: 'blessing', id: 'stone', weight: 0.15 }, { kind: 'junk', id: 'space', weight: 0.15 }]);
    const stones = tiles(s).filter((t) => t.id === 'stone');
    expect(stones.length).toBeGreaterThan(0);
    for (const t of stones) expect(t).toMatchObject({ kind: 'blessing', hp: content.blessings.stone.hp, maxHp: content.blessings.stone.hp });
    expect(tiles(s).some((t) => t.id === 'time')).toBe(false);
  });

  it("Greed's random junk is only ever real junk, never a Stone from the pool", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = makeBattle({ rows: base({ 7: 'smsPGPsm' }), state: (x) => {
        x.rng = seed;
        x.pool = [{ kind: 'junk', id: 'space', weight: 1 }, { kind: 'blessing', id: 'stone', weight: 1 }];
      } });
      const r = endTurn(s, c);
      const made = r.events.flatMap(({ event, after }) => (event.type === 'created' ? event.uids.map((uid) => after.board.cells.find((t) => t?.uid === uid)) : []));
      expect(made.map((t) => t?.id)).toEqual(['space', 'space']);
    }
  });
});

describe('Windy', () => {
  it('Space carries Temporary; Time and the rest do not', () => {
    const s = battle({ modifiers: ['windy'] });
    const space = tiles(s).filter((t) => t.id === 'space');
    expect(space.length).toBeGreaterThan(0);
    for (const t of space) expect(t.mods).toEqual(['temporary']);
    expect(tiles(s).filter((t) => t.id !== 'space').every((t) => !('mods' in t))).toBe(true);
    expect(tileModsFor(c, ['windy'], 'junk', 'time')).toEqual([]);
  });

  it("a Temporary Space's End of turn is Remove self, after its own triggers", () => {
    const s = makeBattle({ rows: base({}), modifiers: ['windy'] });
    expect(tileTriggers(c, s, at(s, 1, 2)!)).toEqual({ turnEnd: [{ type: 'removeSelf' }] });
    expect(tileTriggers(c, s, at(s, 0, 2)!)).toEqual(c.junk.mud.triggers);
    expect(turnEndFiring(s.board, s.round, s, c).get(2 * 8 + 1)).toEqual([{ type: 'removeSelf' }]);
  });

  it('Space disappears at the end of your turn and its column refills before the enemy turn; Time stays', () => {
    const s = makeBattle({ rows: base({ 7: 'msmsmsmi' }), modifiers: ['windy'] });
    const spaces = tiles(s).filter((t) => t.id === 'space').map((t) => t.uid);
    const time = at(s, 7, 7)!.uid;
    const r = endTurn(s, c);
    const ev = r.events.map((e) => e.event);
    const removed = ev.flatMap((e) => (e.type === 'removed' ? e.uids : []));
    expect(removed.sort()).toEqual([...spaces].sort());
    const firstRemoved = ev.findIndex((e) => e.type === 'removed');
    const enemyTurn = ev.findIndex((e) => e.type === 'enemyTurn');
    expect(ev.findIndex((e, i) => i > firstRemoved && e.type === 'collapsed')).toBeLessThan(enemyTurn);
    // The board after the removal and refill, just before the enemy turn: full.
    expect(r.events[enemyTurn - 1].after.board.cells.every(Boolean)).toBe(true);
    expect(r.state.board.cells.every(Boolean)).toBe(true);
    expect(r.state.board.cells.some((t) => t && spaces.includes(t.uid))).toBe(false);
    expect(at(r.state, 7, 7)?.uid).toBe(time);
    // New Space from the refill is Temporary too.
    for (const t of tiles(r.state).filter((x) => x.id === 'space')) expect(t.mods).toEqual(['temporary']);
  });

  it('a Locked Temporary Space stays (Locked tiles skip End of turn)', () => {
    const s = makeBattle({ rows: base({ 7: 'msmsmsms' }), modifiers: ['windy'], state: (x) => { x.board.cells[7 * 8 + 7]!.lockedUntil = 1; } });
    const uid = at(s, 7, 7)!.uid;
    expect(endTurn(s, c).state.board.cells.some((t) => t?.uid === uid)).toBe(true);
  });
});

describe('Relentless', () => {
  it('enemy tiles on the starting board have +1 HP and max HP and are Unhealthy; the rest are unchanged', () => {
    const s = battle({ modifiers: ['relentless'] });
    const enemies = tiles(s).filter((t) => t.kind === 'enemy');
    expect(enemies).toHaveLength(32);
    for (const t of enemies) expect(t).toMatchObject({ hp: 2, maxHp: 2, mods: ['unhealthy'] });
    expect(tiles(s).filter((t) => t.kind !== 'enemy').every((t) => !('mods' in t))).toBe(true);
  });

  it('enemy tiles that arrive later are Unhealthy too', () => {
    // Harder Choices' generator rows 6 and 7 are Worry rows: a set on the bottom row pulls 3 of them in.
    const s = makeBattle({ rows: base({ 7: 'TTsTsmsm' }), modifiers: ['relentless'], state: (x) => { x.genPos = x.genPos.map(() => 6); } });
    expect(at(s, 0, 0)).toMatchObject({ id: 'worry', hp: 2, maxHp: 2, mods: ['unhealthy'] });
    const r = playerMove(s, { x: 2, y: 7 }, { x: 3, y: 7 }, c);
    const fresh = [0, 1, 2].map((x) => at(r.state, x, 0)!);
    for (const t of fresh) expect(t).toMatchObject({ kind: 'enemy', id: 'worry', hp: 2, maxHp: 2, mods: ['unhealthy'] });
  });

  it('Depression spreading makes an Unhealthy Depression', () => {
    const s = makeBattle({ rows: base({ 4: 'msmsDsms' }), modifiers: ['relentless'] });
    expect(at(s, 4, 4)).toMatchObject({ hp: 3, maxHp: 3 });
    const r = endTurn(s, c);
    const ds = tiles(r.state).filter((t) => t.id === 'depression');
    expect(ds.length).toBe(2);
    for (const t of ds) expect(t).toMatchObject({ hp: 3, maxHp: 3, mods: ['unhealthy'] });
  });
});

describe('setup errors', () => {
  it('an unknown fight modifier throws', () => {
    expect(() => battle({ modifiers: ['nope'] })).toThrow(/Unknown fight modifier nope/);
  });
  it('an unknown junk option throws', () => {
    expect(() => battle({ junk: ['space', 'nope'] })).toThrow(/Unknown junk nope/);
  });
});
