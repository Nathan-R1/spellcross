// Fight modifiers on roads and trails (generateMap): rolled from their own RNG stream, so the map is otherwise the same.

import { createHash } from 'node:crypto';
import { content } from '../../src/content';
import { generateMap, roadMidpoint, type WorldMap } from '../../src/engine/world';

const W = 4670;
const H = 1080;
const ids = Object.keys(content.fightModifiers);
const withoutModifiers = (m: WorldMap) => ({ ...m, roads: m.roads.map(({ modifiers: _, ...r }) => r) });

describe('road modifiers', () => {
  it('leave the stops, roads, types and curves exactly as before modifiers existed', () => {
    // sha256 of JSON.stringify of seeds 1–100 at 4670×1080, from generateMap at d792f32 (before road modifiers).
    const maps = Array.from({ length: 100 }, (_, i) => withoutModifiers(generateMap(i + 1, W, H)));
    expect(createHash('sha256').update(JSON.stringify(maps)).digest('hex')).toBe('c9e1e10491b6ec524f49b0c480863c0f02254104e8f1f85e60b310efa9bf9e06');
  });

  it('are deterministic per seed', () => {
    for (const seed of [3, 77, 1234]) expect(generateMap(seed, W, H).roads).toEqual(generateMap(seed, W, H).roads);
    const mods = (seed: number) => generateMap(seed, W, H).roads.map((r) => r.modifiers);
    expect(mods(1)).not.toEqual(mods(2));
  });

  it('highways have none, trails at least 1, and the ids are distinct known modifiers', () => {
    let roads = 0;
    let roadsWithMods = 0;
    for (let seed = 1; seed <= 200; seed++) {
      for (const r of generateMap(seed, W, H).roads) {
        if (r.type === 'highway') expect(r.modifiers).toBeUndefined();
        if (r.type === 'trail') expect(r.modifiers!.length).toBeGreaterThanOrEqual(1);
        if (r.modifiers) {
          expect(r.modifiers.length).toBeGreaterThan(0);
          expect(r.modifiers.length).toBeLessThanOrEqual(3);
          expect(new Set(r.modifiers).size).toBe(r.modifiers.length);
          for (const id of r.modifiers) expect(ids).toContain(id);
        }
        if (r.type === 'road') { roads++; if (r.modifiers) roadsWithMods++; }
      }
    }
    // Roads: 50% chance of at least one.
    expect(roadsWithMods / roads).toBeGreaterThan(0.4);
    expect(roadsWithMods / roads).toBeLessThan(0.6);
  });

  it('can be limited to given ids', () => {
    for (const r of generateMap(9, W, H, ['windy']).roads) if (r.modifiers) expect(r.modifiers).toEqual(['windy']);
  });

  it('roadMidpoint lies between the stops with a unit normal', () => {
    const m = generateMap(5, W, H);
    for (const r of m.roads) {
      const p = roadMidpoint(m, r);
      const [a, b] = [m.stops[r.a], m.stops[r.b]];
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1);
      expect(Math.hypot(p.x - (a.x + b.x) / 2, p.y - (a.y + b.y) / 2)).toBeLessThanOrEqual(Math.hypot(b.x - a.x, b.y - a.y) * 0.08);
    }
  });
});
