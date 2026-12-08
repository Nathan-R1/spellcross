// The balance bot: a human-like player shared by the sims. It picks swaps by the sets they make right away (it
// can't see random refills) and doesn't plan ahead.
//
// It knows the fight's win conditions. With Clear the Board it wants enemy HP gone. In a Survive-only fight it is
// stalling: damage to enemy tiles is worth nothing in itself, only the hits it stops; kills that don't stop a hit
// cost a little when they drop the enemy tiles above closer; and looking ahead stops at the last turn to survive.
//
// Every swap is scored in one currency:
// - Damage (Clear the Board only): DMG_W per HP of damage actually dealt to enemy tiles. Overkill counts for nothing, so 9 damage on three
//   1 HP tiles is 3 HP, the same as one 3 HP tile. Shapes are tried at every spot they fit, so a horizontal set that
//   lines up with one enemy tile is worth less than a vertical one that lines up with three.
// - Defence: BLOCK_W per point of this enemy turn's damage that would get past your Block and is avoided, whether by
//   Block, Community, killing the tile that would hit or Locking it. Block beyond that becomes Momentum, which is only
//   worth something while your hits can't kill enemy tiles outright.
// - Junk clearing (Worship): JUNK_W per junk tile broken, less for tiles under an enemy (it drops closer).
// - Strengthen (Anoint): your tool tiles likely to clear soon, and Community in a line (+1 Block per point).
// - Community (Fellowship): only worth it when hits are coming on two or more turns; a swap that breaks a Community
//   line you needed this turn loses that Block.
// - Rush fights (RUSH_FIGHTS: the Depression fights, where the enemy scales faster than stalling can hold): clearing
//   tiles under columns with enemy tiles waiting above comes first, then killing them; stalling scores nothing.
// - Forecast (BLOCK_W per hit): each column's enemy tiles are stepped forward turn by turn over the coming enemy
//   turns by the real rules (Speed, pushing the tile below, Stones holding, hitting you from the bottom row every
//   turn, Grief leaving, the generator refilling from above), counting the hits that get past your Block and
//   Community, and the Community tiles broken (they stop giving Block). A swap is scored by the forecast of the
//   board after its sets clear and everything falls, against the board now: a set that drops enemy tiles into reach
//   costs what they'll hit for. Survive fights only: in Clear the Board fights the sims play worse with it.
//   A hit is aimed by the forecast with it, against without: a kill or a Lock that stops hits, a Stone (The Word) that holds a column back or shields Community, breaking a tile that lets a column fall.
//   It looks HORIZON turns ahead; turns count as in turnWeights: 0.7 per turn further off, or fully up to the last
//   turn of a Survive fight.
// The same scores aim the placements, so the bot plays where it scored.
import { content, type Content } from '../../src/content';
import { chooseTool, endTurn, enemyTileSpeed, winConditions, findSets, inLineCells, isLocked, pendingGroupSize, placeGroup, placementCells, playerMove, tileAt, turnEndFiring } from '../../src/engine/combat';
import { genCell } from '../../src/content/enemies';
import type { BattleState, Board, Placement, Pos, Tile, TimedEvent } from '../../src/engine/types';

type FoundSet = ReturnType<typeof findSets>[number];

const W = 8, H = 8;
/** 1 HP of damage to an enemy tile. */
const DMG_W = 3;
/** 1 point of incoming damage avoided this enemy turn. */
const BLOCK_W = 4;
/** 1 junk tile broken. */
const JUNK_W = 1.5;
/** How many coming enemy turns Fellowship looks ahead. */
const LOOKAHEAD = 4;
/** Rush fights: 1 tile cleared in a column with enemy tiles waiting above it, per such enemy tile (up to RUSH_CAP). */
const PULL_W = 4;
const RUSH_CAP = 3;

/**
 * Rush fights: the enemy scales faster than the bot can stall (Depression multiplies, above the board too), so the
 * bot's first priority is to get enemy tiles onto the board and kill them. It clears tiles under the columns enemy
 * tiles wait above, and drops stalling: no Locks just to delay, no Fellowship for the long game, no pushing enemy
 * tiles back up, and no avoiding clearing under them.
 */
export const RUSH_FIGHTS: Record<string, boolean> = { all_quiet: true, success_of_others: true };
const isRush = (s: BattleState) => !!RUSH_FIGHTS[s.enemyId];

/** Whether you win by killing enemy tiles (Clear the Board or Clear Everything), rather than only by surviving. */
const killToWin = (c: Content, enemyId: string) => winConditions(c, enemyId).some((w) => w.type === 'clearBoard' || w.type === 'clearAll');

/** Per column: enemy tiles that act above the board (Depression) waiting in the rows above it, capped at RUSH_CAP. */
function pullByColumn(s: BattleState, c: Content): number[] {
  return Array.from({ length: W }, (_, x) =>
    Math.min(RUSH_CAP, (s.above?.[x] ?? []).filter((t) => t.kind === 'enemy' && c.enemyTiles[t.id]?.actsAboveBoard).length));
}

/**
 * How much Block on each coming enemy turn after this one is worth to Fellowship, [the next, …]: 0.7 per turn
 * further off, or, in a Survive-only fight, fully up to the last turn you must survive and nothing after it.
 */
function laterWeights(s: BattleState, c: Content): number[] {
  const wins = winConditions(c, s.enemyId);
  const survive = wins.filter((w) => w.type === 'survive').map((w) => w.turns);
  const left = !killToWin(c, s.enemyId) && survive.length ? Math.min(...survive) - s.round : Infinity;
  return Array.from({ length: LOOKAHEAD - 1 }, (_, k) => (k >= left ? 0 : Number.isFinite(left) ? 1 : 0.7 ** (k + 1)));
}

type SetEffect = NonNullable<Content['tools'][string]['triggers']['setFormed']>[number];
/** Whether an Attack can hurt enemy tiles: no filter, or one that includes them (Worship's square is Junk only). */
export const hitsEnemies = (e: SetEffect) => e.type === 'attack' && (!('filter' in e.targets) || !e.targets.filter || e.targets.filter.includes('enemy'));

/** Damage an enemy tile deals you from the bottom row (its At bottom Attacks on You). */
function bottomDamage(c: Content, id: string): number {
  return (c.enemyTiles[id].triggers.atBottom ?? []).reduce((n, e) => n + (e.type === 'attack' && e.targets.type === 'you' ? e.dmg : 0), 0);
}

/**
 * Which coming enemy turn an enemy tile hits you on (1 = this one), or Infinity. It moves Speed steps a turn and a
 * step from the bottom row hits; Locked tiles wait a turn. Tiles in the way are ignored, so this is the worst case.
 */
function turnOfHit(s: BattleState, c: Content, t: Tile, y: number): number {
  if (bottomDamage(c, t.id) <= 0) return Infinity;
  const wait = isLocked(t, s.round) ? 1 : 0;
  if (y === H - 1) return 1 + wait;
  const speed = enemyTileSpeed(c, s.enemyId, t.id);
  return speed > 0 ? Math.ceil((H - y) / speed) + wait : Infinity;
}

/** How many coming enemy turns the forecast steps through. */
const HORIZON = 6;

/**
 * How much each coming enemy turn's hits count in the forecast, [this one, the next, …]: 0.7 per turn further off, or,
 * in a Survive-only fight, fully up to the last turn you must survive and nothing after it.
 */
function turnWeights(s: BattleState, c: Content): number[] {
  const wins = winConditions(c, s.enemyId);
  const survive = wins.filter((w) => w.type === 'survive').map((w) => w.turns);
  const turns = !killToWin(c, s.enemyId) && survive.length ? Math.min(...survive) - s.round + 1 : Infinity;
  return Array.from({ length: HORIZON }, (_, k) => (k >= turns ? 0 : Number.isFinite(turns) ? 1 : 0.7 ** k));
}

type Col = (Tile | null)[];

/** The tile that refills column x from generator row `row`: its enemy tile, or a 1 HP stand-in for a random one. */
function refill(s: BattleState, c: Content, x: number, row: number): Tile {
  const id = genCell(c.enemies[s.enemyId].generator[row], x);
  return id ? { uid: -1, kind: 'enemy', id, hp: c.enemyTiles[id].hp, maxHp: c.enemyTiles[id].hp } : { uid: -1, kind: 'junk', id: '?', hp: 1, maxHp: 1 };
}

/**
 * Gravity in one column: tiles fall, and the gaps at the top refill like the engine's: tiles already generated above
 * the board (`early`, nearest first, used up) and then the generator. Returns the next generator row.
 */
function fall(s: BattleState, c: Content, col: Col, x: number, gen: number, early: Tile[]): number {
  const kept = col.filter((t): t is Tile => !!t);
  const gaps = H - kept.length;
  for (let y = 0; y < H; y++) col[y] = y < gaps ? null : kept[y - gaps];
  for (let y = gaps - 1; y >= 0; y--) col[y] = early.shift() ?? refill(s, c, x, gen++);
  return gen;
}

/**
 * One column's coming enemy turns: hits you take and Community tiles broken, per turn. The column is copied; the
 * tiles in it are copied as they're damaged. On-activate effects (Greed's junk, Depression spreading) are left out.
 */
function forecastColumn(s: BattleState, c: Content, b: Board, x: number): { hits: number[]; lost: number[] } {
  const hits = Array<number>(HORIZON).fill(0), lost = Array<number>(HORIZON).fill(0);
  const col: Col = Array.from({ length: H }, (_, y) => b.cells[y * W + x]);
  const early = [...(s.above?.[x] ?? [])];
  let gen = fall(s, c, col, x, s.genPos[x], early);
  for (let k = 0; k < HORIZON; k++) {
    const round = s.round + k;
    const moved = new Set<Tile>();
    for (let y = H - 1; y >= 0; y--) {
      const t = col[y];
      if (t?.kind !== 'enemy' || moved.has(t) || isLocked(t, round)) continue;
      moved.add(t);
      const def = c.enemyTiles[t.id];
      const dmg = bottomDamage(c, t.id);
      const leaves = (def.triggers.atBottom ?? []).some((e) => e.type === 'removeSelf');
      const push = (def.triggers.eachStep ?? []).reduce((n, e) => n + (e.type === 'attack' && e.targets.type === 'below' ? e.dmg : 0), 0);
      const speed = enemyTileSpeed(c, s.enemyId, t.id);
      let p = y;
      if (speed === 0 && p === H - 1) {
        hits[k] += dmg;
        if (leaves) col[p] = null;
        continue;
      }
      for (let step = 0; step < speed; step++) {
        if (p === H - 1) {
          hits[k] += dmg;
          if (leaves) col[p] = null;
          break;
        }
        const below = col[p + 1];
        if (below?.kind === 'enemy') break;
        if (below) {
          if (push <= 0) break;
          if (below.hp > push) { col[p + 1] = { ...below, hp: below.hp - push }; break; }
          if (below.kind === 'blessing' && below.id === 'community') lost[k]++;
        }
        col[p + 1] = t;
        col[p] = null;
        p++;
      }
    }
    gen = fall(s, c, col, x, gen, early);
  }
  return { hits, lost };
}

/** Every column's forecast on board `b`. */
const forecast = (s: BattleState, c: Content, b: Board) => Array.from({ length: W }, (_, x) => forecastColumn(s, c, b, x));

/**
 * The forecast's cost in hits: per coming enemy turn, the hits that get past your cover, weighted by turn. This turn's
 * cover is your Block plus Community's; later turns', Community's less 3 per Community tile broken by then (a broken
 * tile usually breaks its line of 3, and the rest of it leaves at the end of the turn).
 */
function forecastCost(o: Outlook, cols: { hits: number[]; lost: number[] }[]): number {
  let cost = 0, lost = 0;
  for (let k = 0; k < HORIZON; k++) {
    const hits = cols.reduce((n, col) => n + col.hits[k], 0);
    const cover = k === 0 ? o.cover : Math.max(0, o.communityNow - 3 * lost);
    cost += o.weights[k] * Math.max(0, hits - cover);
    lost += cols.reduce((n, col) => n + col.lost[k], 0);
  }
  return cost;
}

/** Incoming damage per coming enemy turn: [this one, the next, …]. */
function incomingByTurn(s: BattleState, c: Content, turns = LOOKAHEAD): number[] {
  const out = Array<number>(turns).fill(0);
  s.board.cells.forEach((t, i) => {
    if (t?.kind !== 'enemy') return;
    const k = turnOfHit(s, c, t, Math.floor(i / W));
    if (k <= turns) out[k - 1] += bottomDamage(c, t.id);
  });
  return out;
}

/** Damage the coming enemy turn will deal you if nothing changes (worst case). */
export function incomingDamage(s: BattleState, c: Content = content): number {
  return incomingByTurn(s, c, 1)[0];
}

/** Block Community will give at the end of this turn on board `b` (the engine's own count). */
function communityBlock(s: BattleState, b: Board, c: Content): number {
  let v = 0;
  for (const [i, effects] of turnEndFiring(b, s.round, s, c)) {
    for (const e of effects) if (e.type === 'gain' && e.what === 'block' && typeof e.amount === 'number') v += e.amount * (e.inLine ? 1 + (b.cells[i]!.strength ?? 0) : 1);
  }
  return v;
}

/** The board after `cleared` cells empty and everything above falls (refills unknown: left empty). */
function settled(b: Board, cleared: Set<number>, replace: Map<number, Tile>): Board {
  const cells: (Tile | null)[] = Array(W * H).fill(null);
  for (let x = 0; x < W; x++) {
    const col: Tile[] = [];
    for (let y = 0; y < H; y++) {
      const i = y * W + x;
      const t = replace.get(i) ?? (cleared.has(i) ? null : b.cells[i]);
      if (t) col.push(t);
    }
    col.forEach((t, k) => { cells[(H - col.length + k) * W + x] = t; });
  }
  return { ...b, cells };
}

/**
 * How useful Momentum is now (0 to 1): it only helps when an enemy tile has more HP than a hit deals. Over every
 * damage tool in the loadout (Junk-only hits like Worship's don't count), the share of enemy tiles that one hit
 * of it doesn't kill.
 */
export function momentumShare(s: BattleState, c: Content = content): number {
  const enemies = s.board.cells.filter((t) => t?.kind === 'enemy');
  const hits: number[] = [];
  for (const tool of Object.values(s.tools)) {
    for (const e of c.tools[tool.toolId].triggers.setFormed ?? []) {
      if (e.type !== 'attack' || e.dmg <= 0 || e.targets.type === 'you' || !hitsEnemies(e)) continue;
      const truth = tool.pillar === 'truth' ? Math.floor(s.player.foresight / c.config.foresightPerBonus) : 0;
      hits.push(e.dmg + tool.fruit.faithfulness + truth);
    }
  }
  if (!hits.length || !enemies.length) return 0;
  return hits.reduce((sum, dmg) => sum + enemies.filter((t) => t!.hp > dmg).length / enemies.length, 0) / hits.length;
}

/** What the bot knows about the turn: who hits this enemy turn, how much gets past Block, what Block is worth. */
interface Outlook {
  c: Content;
  /** Enemy tile uid → damage it deals you this enemy turn. */
  threat: Map<number, number>;
  /** Enemy tile uid → damage it deals you the turn after (Locking it now delays it). */
  soon: Map<number, number>;
  incoming: number;
  /** Block you'll have when the enemy turn starts: Block now plus Community's. */
  cover: number;
  /** Incoming damage not covered (≥ 0). */
  need: number;
  /** Value of 1 Block point beyond what's needed: it becomes Momentum. */
  momentumPoint: number;
  /** Value of 1 HP of damage to an enemy tile in itself: DMG_W, or 0 when only Survive wins (stalling). */
  dmgW: number;
  /** Rush fight (RUSH_FIGHTS): get enemy tiles onto the board and kill them, don't stall. */
  rush: boolean;
  /** Rush fights: value of clearing 1 tile in each column (PULL_W per enemy tile waiting above it). */
  pull: number[];
  /** Block Community gives at the end of this turn on the board as it is. */
  communityNow: number;
  /** How much each coming enemy turn counts (turnWeights). */
  weights: number[];
  /** The forecast's cost on the board as it is (forecastCost). */
  costNow: number;
  /** Whether swaps are scored by the forecast: only when the fight ends on a turn (see botMove). */
  swapForecast: boolean;
}

function outlook(s: BattleState, c: Content): Outlook {
  const threat = new Map<number, number>(), soon = new Map<number, number>();
  s.board.cells.forEach((t, i) => {
    if (t?.kind !== 'enemy') return;
    const k = turnOfHit(s, c, t, Math.floor(i / W));
    if (k === 1) threat.set(t.uid, bottomDamage(c, t.id));
    if (k === 2) soon.set(t.uid, bottomDamage(c, t.id));
  });
  const incoming = [...threat.values()].reduce((a, b) => a + b, 0);
  const communityNow = communityBlock(s, s.board, c);
  const cover = s.player.block + communityNow;
  const share = momentumShare(s, c);
  const dmgW = killToWin(c, s.enemyId) ? DMG_W : 0;
  const rush = isRush(s);
  const pull = rush ? pullByColumn(s, c).map((n) => PULL_W * n) : Array<number>(W).fill(0);
  // Momentum: a damage set's DMG_W per point of bonus, scaled by how often the bonus matters. Worthless (a small cost
  // for spending the tiles) when every hit already kills, or when damage is worthless in itself (stalling).
  const momentumPoint = share > 0 && dmgW > 0 ? (dmgW / c.config.momentumPerBonus) * share : -0.5;
  const o: Outlook = {
    c, threat, soon, incoming, cover, need: Math.max(0, incoming - cover), momentumPoint, dmgW, rush, pull, communityNow,
    // Rush fights don't stall: only this enemy turn's hits count.
    weights: rush ? turnWeights(s, c).map((w, k) => (k === 0 ? w : 0)) : turnWeights(s, c), costNow: 0, swapForecast: dmgW === 0,
  };
  o.costNow = forecastCost(o, forecast(s, c, s.board));
  return o;
}

/** Value of gaining `n` Block when `need` of the coming hit isn't covered yet. */
const blockValue = (o: Outlook, n: number, need = o.need) => BLOCK_W * Math.min(n, need) + o.momentumPoint * Math.max(0, n - need);

/** Strengthen worth of one tile (Anoint): per `amount` points. */
function strengthenWorth(o: Outlook, s: BattleState, t: Tile, x: number, y: number, amount: number, lines: Set<number>): number {
  if (t.kind === 'blessing' && t.id === 'community') {
    // +1 Block per point at end of turn while it's in a line.
    return lines.has(y * W + x) ? blockValue(o, amount) : 0;
  }
  if (t.kind !== 'tool') return 0;
  // Your tool tiles likely to clear soon (next to one of the same tool): damage tools first.
  const effects = o.c.tools[s.tools[t.id].toolId].triggers.setFormed ?? [];
  const worth = effects.some((e) => e.type === 'attack' && e.dmg > 0 && hitsEnemies(e)) ? 1 : effects.some((e) => e.type === 'gain') ? 0.5 : 0.2;
  const pairs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => tileAt(s.board, x + dx, y + dy)?.id === t.id).length;
  return worth * (1 + pairs);
}

/**
 * The best targets for `n` copies of placement `pl` on `base` (default: `s`'s board), and what they're worth. A hit is
 * worth its damage (Clear the Board), the junk it breaks (Worship), its Strengthen, and what it changes in the
 * forecast: kills and Locks that stop hits, Stones that hold a column back, tiles broken under enemy tiles. Choose
 * anywhere hits finish tiles off when they can (stacking hits on one tile); shapes try every spot they fit,
 * including hanging off the edge.
 */
function aim(o: Outlook, s: BattleState, pl: Placement, n: number, base: Board = s.board): { targets: Pos[]; v: number } {
  const c = o.c;
  const cur: Board = { ...base, cells: [...base.cells] }; // with the hits chosen so far
  const cols = forecast(s, c, cur);
  let cost = forecastCost(o, cols);
  const allowed = (t: Tile | null): t is Tile => !!t && (!pl.target.filter || pl.target.filter.includes(t.kind));
  const lines = inLineCells(base);
  const strengthenOnly = pl.apply === 'strengthen' && pl.damage === 0;
  const brokenInto = pl.onDestroy && (pl.onDestroyHp ?? (pl.onDestroy.kind === 'blessing' ? c.blessings[pl.onDestroy.id]?.hp : 1) ?? 1);

  /** `hits` hits on cell i of `cells`: damaged (and Locked) if it survives, else broken, or turned into a Stone. */
  const hitCell = (cells: (Tile | null)[], i: number, hits: number) => {
    const t = cells[i];
    if (!t) return;
    const left = t.hp - pl.damage * hits;
    if (left > 0) cells[i] = { ...t, hp: left, ...(pl.apply === 'locked' && { lockedUntil: s.round }) };
    else cells[i] = pl.onDestroy ? { uid: -2, kind: pl.onDestroy.kind, id: pl.onDestroy.id, hp: brokenInto!, maxHp: brokenInto! } : null;
  };
  /** The forecast's gain if the board's cells became `cells` (only columns `xs` changed). */
  const gain = (cells: (Tile | null)[], xs: Iterable<number>) => {
    const next = [...cols];
    for (const x of xs) next[x] = forecastColumn(s, c, { ...cur, cells }, x);
    return { v: BLOCK_W * (cost - forecastCost(o, next)), next };
  };
  /** A hit's own worth on one tile, before the forecast. */
  const own = (t: Tile, x: number, y: number, hits: number): number => {
    if (strengthenOnly) return strengthenWorth(o, s, t, x, y, (pl.applyAmount ?? 1) * hits, lines);
    const dmg = pl.damage * hits;
    if (t.kind === 'enemy') return o.dmgW * Math.min(dmg, t.hp) + (dmg >= t.hp ? o.pull[x] : 0); // Rush: a kill also pulls the column down
    // Rush: breaking any other tile pulls its column down, towards the enemy tiles waiting above.
    const pullV = dmg >= t.hp ? o.pull[x] : 0;
    if (t.kind === 'junk' && pl.target.filter && dmg >= t.hp) return JUNK_W + pullV;
    return pullV;
  };
  const commit = (cells: (Tile | null)[], next: typeof cols) => {
    cur.cells = cells;
    cols.splice(0, W, ...next);
    cost = forecastCost(o, cols);
  };

  const targets: Pos[] = [];
  let total = 0;
  if (pl.target.type === 'anywhere') {
    let left = n;
    while (left > 0) {
      // Best value per hit: finish a tile off in k hits (if there are k left), or one hit on it.
      let best: { p: Pos; k: number; per: number; cells: (Tile | null)[]; next: typeof cols } | null = null;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const t = tileAt(cur, x, y);
        if (!allowed(t)) continue;
        const options = [1];
        if (pl.damage > 0 && t.hp > pl.damage) {
          const k = Math.ceil(t.hp / pl.damage);
          if (k <= left) options.push(k);
        }
        for (const k of options) {
          const cells = [...cur.cells];
          let v = own(t, x, y, k), next = cols;
          if (!strengthenOnly) {
            hitCell(cells, y * W + x, k);
            const g = gain(cells, [x]);
            v += g.v;
            next = g.next;
          }
          const per = v / k;
          if (!best || per > best.per) best = { p: { x, y }, k, per, cells, next };
        }
      }
      if (!best) break;
      commit(best.cells, best.next);
      for (let i = 0; i < best.k; i++) targets.push(best.p);
      total += best.per * best.k;
      left -= best.k;
    }
    // Nothing it can hit: any valid tile, so the placement still resolves.
    const any = targets[0] ?? base.cells.map((t, i) => (allowed(t) ? { x: i % W, y: Math.floor(i / W) } : null)).find(Boolean) ?? { x: 0, y: H - 1 };
    while (targets.length < n) targets.push(any);
    return { targets, v: total };
  }

  // Shapes (and lines, laid horizontally): the best spot for each copy in turn.
  const offs = pl.target.type === 'shape' ? pl.target.cells : pl.target.type === 'line' ? Array.from({ length: pl.target.length }, (_, i) => ({ x: i, y: 0 })) : [{ x: 0, y: 0 }];
  const spanX = Math.max(...offs.map((p) => p.x)), spanY = Math.max(...offs.map((p) => p.y));
  for (let k = 0; k < n; k++) {
    let best: Pos = { x: 0, y: 0 }, bestV = -Infinity, bestCells = cur.cells, bestNext = cols;
    for (let y = -spanY; y < H; y++) for (let x = -spanX; x < W; x++) {
      const spots = placementCells(s, pl, { x, y });
      if (!spots) continue;
      const cells = [...cur.cells];
      const xs = new Set<number>();
      let v = 0;
      for (const p of spots) {
        const t = tileAt(cur, p.x, p.y);
        if (!allowed(t)) continue;
        v += own(t, p.x, p.y, 1);
        if (!strengthenOnly) { hitCell(cells, p.y * W + p.x, 1); xs.add(p.x); }
      }
      let next = cols;
      if (xs.size) { const g = gain(cells, xs); v += g.v; next = g.next; }
      if (v > bestV) { bestV = v; best = { x, y }; bestCells = cells; bestNext = next; }
    }
    commit(bestCells, bestNext);
    targets.push(best);
    total += Math.max(0, bestV);
  }
  return { targets, v: total };
}

/** Targets for the pending group: the same scoring the bot used to pick its swap. */
export function chooseTargets(s: BattleState, c: Content = content): Pos[] {
  return aim(outlook(s, c), s, s.pending[0], pendingGroupSize(s)).targets;
}

/** The bot's targeting. Sims can swap in another (e.g. one that stacks hits) with setTargeting. */
let targeting: (s: BattleState) => Pos[] = (s) => chooseTargets(s);
export function setTargeting(fn: ((s: BattleState) => Pos[]) | null) {
  targeting = fn ?? ((s) => chooseTargets(s));
}

/**
 * Tolerance: the tool the waiting tiles become. The one with the most of its own tiles next to them (likely to make a
 * set), damage tools breaking ties, then the first.
 */
export function chooseToolFor(s: BattleState, c: Content = content): string {
  const waiting = new Set(s.pending[0]?.becomes ?? []);
  const near = new Map<string, number>();
  s.board.cells.forEach((t, i) => {
    if (!t || !waiting.has(t.uid)) return;
    const x = i % W, y = Math.floor(i / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = tileAt(s.board, x + dx, y + dy);
      if (n?.kind === 'tool') near.set(n.id, (near.get(n.id) ?? 0) + 1);
    }
  });
  const damages = (uid: string) => (c.tools[s.tools[uid].toolId].triggers.setFormed ?? []).some((e) => e.type === 'attack' && e.dmg > 0 && hitsEnemies(e));
  const uids = Object.keys(s.tools);
  return uids.reduce((best, uid) => {
    const v = (near.get(uid) ?? 0) * 2 + (damages(uid) ? 1 : 0);
    const bv = (near.get(best) ?? 0) * 2 + (damages(best) ? 1 : 0);
    return v > bv ? uid : best;
  }, uids[0]);
}

export function resolvePlacements(s: BattleState, c: Content = content, events?: TimedEvent[]): BattleState {
  let st = s;
  for (let g = 0; g < 50 && st.phase === 'placing'; g++) {
    if (st.pending[0]?.target.type === 'chooseTool') {
      const r = chooseTool(st, chooseToolFor(st, c), c);
      events?.push(...r.events);
      st = r.state;
      continue;
    }
    const t = targeting(st);
    try { const r = placeGroup(st, t, c); events?.push(...r.events); st = r.state; } catch (e) {
      throw new Error(`${e} pending=${JSON.stringify(st.pending.slice(0, 4))} targets=${JSON.stringify(t)}`, { cause: e });
    }
  }
  return st;
}

/** A set's shape as offsets from its top-left. */
const shapeOf = (cells: Pos[]) => {
  const x0 = Math.min(...cells.map((p) => p.x)), y0 = Math.min(...cells.map((p) => p.y));
  return cells.map((p) => ({ x: p.x - x0, y: p.y - y0 }));
};

/**
 * What one set would do on board `t` (after the swap): damage, junk cleared and Strengthen via its Attacks (aimed as
 * the bot would aim them), plus the Block it gains and the tiles it turns into Community. Momentum is spent by the
 * first damaging set (`spend.momentum`).
 */
function setValue(o: Outlook, t: BattleState, set: FoundSet, spend: { momentum: number }, after: Board): { v: number; block: number; community: number } {
  const c = o.c;
  const n = set.cells.length + set.bonus;
  const tool = set.key.startsWith('tool:') ? t.tools[set.key.slice(5)] : null;
  const effects: SetEffect[] = tool ? (c.tools[tool.toolId].triggers.setFormed ?? []) : set.key.startsWith('junk:') ? (c.junk[set.key.slice(5)].triggers.setFormed ?? []) : [];
  let v = 0, block = 0, community = 0;
  const bonus = effects.some((e) => e.type === 'attack' && e.dmg > 0 && hitsEnemies(e)) ? spend.momentum : 0;
  if (bonus) spend.momentum = 0;
  for (const e of effects) {
    if (e.type === 'gain') {
      const amount = typeof e.amount === 'number' ? e.amount : 'perTiles' in e.amount ? Math.ceil(n / e.amount.perTiles) : e.amount.perSetTile * n;
      if (e.what === 'block') block += amount;
      if (e.what === 'moves') v += 2.5 * amount; // a free swap: about one more set
      continue;
    }
    if (e.type === 'becomes') { community += set.cells.length; continue; }
    if (e.type !== 'attack' || e.targets.type === 'you') continue;
    const truth = tool?.pillar === 'truth' ? Math.floor(t.player.foresight / c.config.foresightPerBonus) : 0;
    const base = e.dmgPerTiles ? e.dmg * Math.ceil(n / e.dmgPerTiles) : e.dmg;
    const damage = base + (tool && e.dmg > 0 ? tool.fruit.faithfulness + truth : 0) + (e.dmg > 0 ? bonus : 0);
    const filter = 'filter' in e.targets ? e.targets.filter : undefined;
    let target: Placement['target'];
    let count = 1;
    if (e.targets.type === 'chooseAnywhere') {
      target = { type: 'anywhere', ...(filter && { filter }) };
      const a = e.targets.count;
      count = typeof a === 'number' ? a : 'perTiles' in a ? Math.ceil(n / a.perTiles) : a.perSetTile * n;
    } else if (e.targets.type === 'chooseShape') {
      const cells = e.targets.shape === 'set' ? shapeOf(set.cells)
        : e.targets.shape === 'square' ? Array.from({ length: Math.min(n, W) ** 2 }, (_, i) => ({ x: i % Math.min(n, W), y: Math.floor(i / Math.min(n, W)) }))
          : Array.from({ length: e.targets.length }, (_, i) => ({ x: i, y: 0 }));
      target = { type: 'shape', cells, ...(filter && { filter }) };
    } else continue;
    const onDestroy = e.onDestroy && { onDestroy: e.onDestroy, ...(tool?.fruit.patience ? { onDestroyHp: (c.blessings[e.onDestroy.id]?.hp ?? 1) + tool.fruit.patience } : {}) };
    v += aim(o, t, { target, damage, source: '', apply: e.apply, applyAmount: e.applyAmount, ...onDestroy }, count, after).v;
  }
  return { v, block, community };
}

/**
 * A human-like move: judge each swap only by the sets it makes right away (no peeking at random refills), then
 * play the best one. Swapping a low enemy tile upward also counts.
 */
export function botMove(s: BattleState, rnd: () => number, c: Content = content, events?: TimedEvent[]): BattleState {
  const o = outlook(s, c);
  const byTurn = incomingByTurn(s, c);
  // Fellowship: Community gives Block every turn its line holds, so it's only worth the board space when hits are
  // coming on two or more turns.
  const later = laterWeights(s, c);
  const longHaul = byTurn.filter((d, k) => d > 0 && (k === 0 || later[k - 1] > 0)).length >= 2;
  const communityNow = communityBlock(s, s.board, c);
  let best: [Pos, Pos] | null = null, bestV = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    if (x + dx >= W || y + dy >= H) continue;
    const a = tileAt(s.board, x, y), b = tileAt(s.board, x + dx, y + dy);
    if (!a || !b) continue;
    const t = structuredClone(s);
    const ia = y * W + x, ib = (y + dy) * W + x + dx;
    [t.board.cells[ia], t.board.cells[ib]] = [t.board.cells[ib], t.board.cells[ia]];
    const sets = findSets(t);
    let v = 0, block = 0, newCommunity = 0;
    const spend = { momentum: Math.floor(s.player.momentum / c.config.momentumPerBonus) };
    // The board once the sets clear and everything falls (Fellowship's set cells stay, as Community).
    const cleared = new Set<number>(), replace = new Map<number, Tile>();
    for (const set of sets) {
      for (const p of [...set.cells, ...set.support]) cleared.add(p.y * W + p.x);
      const tool = set.key.startsWith('tool:') ? t.tools[set.key.slice(5)] : null;
      if (tool && (c.tools[tool.toolId].triggers.setFormed ?? []).some((e) => e.type === 'becomes')) {
        for (const p of set.cells) replace.set(p.y * W + p.x, { uid: -1 - replace.size, kind: 'blessing', id: 'community', hp: 1, maxHp: 1 });
      }
    }
    const after = sets.length ? settled(t.board, cleared, replace) : t.board;
    for (const set of sets) {
      const r = setValue(o, t, set, spend, after);
      v += r.v;
      block += r.block;
    }
    // New Community counts only where it ends up in a line of 3+: a loose one leaves at the end of the turn.
    if (replace.size) {
      const lines = inLineCells(after);
      newCommunity = after.cells.filter((tl, i) => tl && tl.uid < 0 && tl.id === 'community' && lines.has(i)).length;
    }
    // Defence this enemy turn: Block gained, and Community gained or lost (a set clearing under a Community line can
    // break it). Only the part of the hit that gets past Block counts; extra Block becomes Momentum.
    const community = sets.length ? communityBlock(s, after, c) : communityNow;
    const needAfter = Math.max(0, o.incoming - (o.cover - communityNow + community));
    v += BLOCK_W * (o.need - needAfter) + blockValue(o, block, needAfter);
    // Rush: every tile a set clears pulls its column down, towards the enemy tiles waiting above.
    if (o.rush) for (const i of cleared) if (!replace.has(i)) v += o.pull[i % W];
    // Community's later turns (lined-up Community only): worth Block each turn hits come, less the further off;
    // clutter otherwise (and in rush fights, where stalling loses).
    if (newCommunity) {
      v += longHaul && !o.rush ? byTurn.slice(1).reduce((sum, d, k) => sum + BLOCK_W * Math.min(newCommunity, d) * later[k], 0) : -0.5 * newCommunity;
    }
    // Survive: enemy tiles moved by the swap, or falling when its sets clear, change the hits over the coming turns.
    // Clear the Board: every enemy tile must reach you or die before you win, so meeting them sooner isn't a cost in
    // itself (ending the fight sooner is what saves damage); the sims play worse scoring it, even for this turn only.
    // There, pushing an enemy tile up (it was below its partner) is a small bonus; rush fights don't want time.
    if (o.swapForecast) v += BLOCK_W * (o.costNow - forecastCost(o, forecast(s, c, after)));
    else if (!o.rush && dy === 1 && b.kind === 'enemy' && a.kind !== 'enemy') v += (y + 2) / 3;
    v += rnd() * 0.01;
    if (v > bestV) { bestV = v; best = [{ x, y }, { x: x + dx, y: y + dy }]; }
  }
  if (!best) {
    // Nothing useful: a random legal swap.
    const x = Math.floor(rnd() * 7), y = Math.floor(rnd() * H);
    best = [{ x, y }, { x: x + 1, y }];
  }
  try {
    const r = playerMove(s, best[0], best[1], c);
    events?.push(...r.events);
    return resolvePlacements(r.state, c, events);
  } catch {
    const r = endTurn(s, c);
    events?.push(...r.events);
    return r.state;
  }
}
