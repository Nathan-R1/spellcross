// Fight modifiers in the run: a road's modifiers reach battle prep and the battle setup; the junk choice.

import { vi } from 'vitest';
import { content } from '../../src/content';
import * as combat from '../../src/engine/combat';
import * as run from '../../src/engine/run';
import type { RunState } from '../../src/engine/run';

vi.mock('../../src/engine/combat', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/engine/combat')>();
  return { ...orig, createBattle: vi.fn(orig.createBattle) };
});

const c = content;
const loadout = ['t1', 't2', 't3'];
const pastTraveller = (seed = 11) => run.chooseOption(run.newRun(seed, c), 0, c);

/** A run on the map, part way along a trail, about to hit its battle. */
function onTrail(): { r: RunState; roadId: number } {
  const r = pastTraveller();
  const road = r.map.roads.find((x) => x.type === 'trail')!;
  return { r: { ...r, screen: 'map', currentStopId: road.a, travel: { from: road.a, to: road.b, roadId: road.id, battleAt: 0.5, battleDone: false } }, roadId: road.id };
}

describe('junkOptions', () => {
  it('no modifiers: Time and Space', () => {
    expect(run.junkOptions(c)).toEqual(['time', 'space']);
    expect(run.junkOptions(c, [])).toEqual(['time', 'space']);
    expect(run.junkOptions(c, ['windy', 'relentless'])).toEqual(['time', 'space']);
  });
  it('Mountainous: Stone replaces Time', () => {
    expect(run.junkOptions(c, ['mountainous'])).toEqual(['stone', 'space']);
    expect(run.junkOptions(c, ['windy', 'mountainous'])).toEqual(['stone', 'space']);
  });

  it('Rested: 1 more junk slot, and Energy on offer; it stacks with Mountainous and Repetitive', () => {
    expect(run.junkOptions(c, ['rested'])).toEqual(['time', 'space', 'energy']);
    expect(run.junkCount(c, run.junkOptions(c, ['rested']), ['rested'])).toBe(3);
    expect(run.junkOptions(c, ['mountainous', 'rested'])).toEqual(['stone', 'space', 'energy']);
    const all = run.junkOptions(c, ['mountainous', 'rested', 'repetitive']);
    expect(all).toEqual(['stone', 'space', 'energy', 'tolerance']);
    expect(run.junkCount(c, all, ['mountainous', 'rested', 'repetitive'])).toBe(3);
    expect(() => run.validateJunk(['stone', 'space'], all, c, ['rested'])).toThrow('Choose 3 junk');
    expect(() => run.validateJunk(['stone', 'space', 'energy'], all, c, ['rested'])).not.toThrow();
  });
  it('suggestedJunk keeps the last choice when still offered, else the first options', () => {
    expect(run.suggestedJunk(['a', 'b', 'c'], undefined, c)).toEqual(['a', 'b']);
    expect(run.suggestedJunk(['a', 'b', 'c'], ['c', 'x'], c)).toEqual(['c', 'a']);
    expect(run.suggestedJunk(['space'], undefined, c)).toEqual(['space']);
  });
});

describe('road modifiers in the run', () => {
  beforeEach(() => { vi.mocked(combat.createBattle).mockClear(); });

  it("a trail battle's prep carries the road's modifiers into the battle setup", () => {
    const { r, roadId } = onTrail();
    const mods = r.map.roads[roadId].modifiers!;
    expect(mods.length).toBeGreaterThan(0);
    const prepped = run.triggerRoadBattle(r, c);
    expect(prepped.prep).toMatchObject({ source: 'road', modifiers: mods });
    const junk = run.suggestedJunk(run.junkOptions(c, mods), undefined, c, mods);
    const started = run.startBattle(prepped, loadout, junk, c).run;
    expect(started.lastJunk).toEqual(junk);
    expect(vi.mocked(combat.createBattle).mock.calls[0][0]).toMatchObject({ modifiers: mods, junk });
  });

  it('a road battle without modifiers, events, the boss and debug pass none', () => {
    const { r, roadId } = onTrail();
    const plain = structuredClone(r);
    delete plain.map.roads[roadId].modifiers;
    const prepped = run.triggerRoadBattle(plain, c);
    expect(prepped.prep!.modifiers).toBeUndefined();
    run.startBattle(prepped, loadout, ['time', 'space'], c);
    expect(vi.mocked(combat.createBattle).mock.calls[0][0]).toMatchObject({ modifiers: [], junk: ['time', 'space'] });
    expect(run.debugBattle(pastTraveller(), 'harder_choices', c).prep!.modifiers).toBeUndefined();
  });

  it('debugBattle takes modifiers; startBattle checks the junk against them', () => {
    const p = run.debugBattle(pastTraveller(), 'harder_choices', c, ['mountainous']);
    expect(p.prep!.modifiers).toEqual(['mountainous']);
    expect(() => run.debugBattle(pastTraveller(), 'harder_choices', c, ['nope'])).toThrow();
    expect(() => run.startBattle(p, loadout, ['time', 'space'], c)).toThrow(/not on offer/);
    expect(() => run.startBattle(p, loadout, ['space'], c)).toThrow(/Choose 2 junk/);
    expect(() => run.startBattle(p, loadout, ['space', 'space'], c)).toThrow(/Duplicate/);
    run.startBattle(p, loadout, ['stone', 'space'], c);
    expect(vi.mocked(combat.createBattle).mock.calls[0][0]).toMatchObject({ modifiers: ['mountainous'], junk: ['stone', 'space'] });
  });
});
