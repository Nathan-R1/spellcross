// Core engine types (docs/combat.md, docs/tools.md, docs/enemies.md). Everything here is plain serialisable data.

import type { RngState } from './rng';

export type Pillar = 'faith' | 'truth' | 'love' | 'unity' | 'spirit' | 'discipline';
export const PILLARS: readonly Pillar[] = ['faith', 'truth', 'love', 'unity', 'spirit', 'discipline'];

export type ToolId = string;
export type AbilityId = string;
export type EnemyId = string;
export type FruitId =
  | 'love' | 'joy' | 'peace' | 'patience' | 'kindness' | 'goodness' | 'faithfulness' | 'gentleness' | 'self_control';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';
export type Tier = 'normal' | 'elite' | 'boss';

// ---------------------------------------------------------------- content definitions

// ---------------------------------------------------------------- triggers and effects (docs/tile-effects.md)
// Every tile is stats plus triggers; each trigger holds an ordered list of effects. New tiles combine these in
// data. Something genuinely new is a new trigger or effect type here, usable by every tile.

/** Any tile, by kind and content id (a tool's id is its ToolId, e.g. 'word'; `uid` picks an instance when known). */
export interface TileRef {
  kind: TileKind;
  id: string;
  uid?: string;
}

/** A number, or "N per tile in the set" (Set formed only). */
/** A number, "N per tile in the set", or "1 per N tiles in the set, rounded up" (Set formed only). */
export type Amount = number | { perSetTile: number } | { perTiles: number };

/**
 * A shape you place: the set's own shape, a square as wide as the set is big (a set of 3: 3×3), or a straight line
 * (you choose horizontal or vertical). New shapes go here and in combat.ts's shapeTarget.
 */
export type Shape = { shape: 'set' } | { shape: 'square' } | { shape: 'line'; length: number };

/** Which tiles an effect hits. Chosen by you (anywhere, shape), or by the game (below, adjacent, you). */
export type Targets =
  /** You pick `count` single tiles anywhere (only tiles of the `filter` kinds, when given). */
  | { type: 'chooseAnywhere'; count: Amount; filter?: TileKind[] }
  /** You place a shape (see Shape). With `filter`, only tiles of those kinds under it are hit (Worship: Junk only). */
  | ({ type: 'chooseShape'; filter?: TileKind[] } & Shape)
  /** The tile directly below this one (Each step). */
  | { type: 'below' }
  /** Orthogonally adjacent tiles of these kinds (and only these ids, when given): every one, or `pick` at random. */
  | { type: 'adjacent'; pick: 'every' | number; filter: TileKind[]; ids?: string[] }
  /** The player. */
  | { type: 'you' };

/** A status or resource the player gains. */
export type Gainable = 'block' | 'critical' | 'foresight' | 'moves' | 'courage';

/**
 * A status put on a tile. Locked: it doesn't move, activate or deal damage through the next enemy turn.
 * Strengthen: +1 per point, stacking; when the tile clears in a set, the set counts 1 tile bigger per point.
 */
export type TileStatus = 'locked' | 'strengthen';

/** The tile an effect creates: a specific tile, or a random one of the junk in play. */
export type CreateWhat = TileRef | { kind: 'randomJunk' };

export type Effect =
  /**
   * Damage to the targets. A target this breaks is replaced by `onDestroy` in place (so nothing falls). Targets that
   * survive get the `apply` status.
   */
  | { type: 'attack'; targets: Targets; dmg: number; /** Set formed only: Dmg is per this many tiles in the set, rounded up (Time: 1 per 3). */ dmgPerTiles?: number; onDestroy?: TileRef; apply?: TileStatus; /** Strengthen points per tile (default 1). */ applyAmount?: number }
  /** Turn the targets into a new tile. */
  | { type: 'create'; what: CreateWhat; targets: Targets }
  /**
   * The player gains an amount of something. `oncePerTurn`: only the first time this source fires each turn.
   * `inLine`: only while this tile is in a straight line of 3+ tiles of its own kind (Community, which never forms sets).
   */
  | { type: 'gain'; what: Gainable; amount: Amount; oncePerTurn?: boolean; source?: string; inLine?: boolean }
  /** Set formed only: the set's tiles turn into this tile in place instead of clearing, so nothing falls (Fellowship). */
  | { type: 'becomes'; what: TileRef }
  /**
   * Set formed only: the middle of the set (every tile but its two ends: 1 of 3, 2 of 4, 3 of 5) becomes a tool you
   * choose from this battle's tools; the ends clear as usual (Tolerance). The middle tiles wait in place, unable to
   * match, until you choose.
   */
  | { type: 'becomesChosenTool' }
  /**
   * On link only: this tile counts as a tile of the set it's linked to, joining it (it clears with the set and counts
   * towards its size and shape). A set links the linked tiles next to its own tiles (Energy).
   */
  | { type: 'joinLinkedSet' }
  /** Nothing else happens: the set just clears. */
  | { type: 'clearsSelf' }
  /**
   * The tile leaves the board (not damage, so nothing breaks it): Grief after it hits you. Game-picked triggers only.
   * `unlessInLine`: only while this tile is NOT in a straight line of 3+ tiles of its own kind (loose Community).
   */
  | { type: 'removeSelf'; unlessInLine?: boolean };

export type TriggerId = 'setFormed' | 'turnEnd' | 'eachStep' | 'onActivate' | 'atBottom' | 'onUse' | 'onLink' | 'onSwap';
/** Display and resolve order. */
export const TRIGGERS: readonly TriggerId[] = ['setFormed', 'onLink', 'onSwap', 'turnEnd', 'eachStep', 'onActivate', 'atBottom', 'onUse'];

/**
 * When something happens, and what it does. A tile forms sets only if it has `setFormed`.
 *   setFormed:  3+ of it clear as a set
 *   turnEnd:    end of your turn (before the enemy turn), while on the board (Community)
 *   eachStep:   each step down (Speed > 0); an Attack on 'below' is the push, and it moves in if that breaks the tile
 *   onActivate: end of every enemy turn, while on the board
 *   atBottom:   each enemy turn on the bottom row
 *   onUse:      an ability is used
 *   onLink:     a set forms next to it (a linked tile: Energy)
 *   onSwap:     you swap it (each swapped tile with it fires: Burning, Exhausting)
 */
export type Triggers = Partial<Record<TriggerId, Effect[]>>;

/** What every tile definition has (tools, junk, blessings, enemy tiles). */
export interface TileDef {
  id: string;
  name: string;
  /** Free text for anything the triggers don't say. Normally empty. */
  description: string;
  icon: string;
  /** A frame drawn around the icon (tools: their pillar's frame, with an SVG glyph as the icon). */
  frame?: string;
  color: string;
  /** Base HP (tools: 1, plus Gentleness). */
  hp: number;
  /** Steps down per enemy turn; 0 for anything that doesn't move by itself. */
  speed: number;
  triggers: Triggers;
}

// ---------------------------------------------------------------- modifiers (fights and tiles)

/**
 * A tile modifier: something extra on one tile, shown at the bottom of its popup. Its triggers run as if they were the
 * tile's own (added after them); `hpBonus` raises HP and max HP when the tile is made.
 */
export interface TileModifierDef {
  id: string;
  name: string;
  /** Free text for anything the triggers don't say. */
  description: string;
  hpBonus?: number;
  /** Extra steps per enemy turn (Hasty). */
  speedBonus?: number;
  triggers?: Triggers;
}

/**
 * A fight modifier: rolled onto a road or trail on the map and carried into the fight it leads to. Any fight can take
 * any modifier. Shown next to the road, and on the fight info panel (prep and battle).
 */
export interface FightModifierDef {
  id: string;
  name: string;
  description: string;
  /** A small icon shown before its name (map, fight panels), and instead of it where space is tight. */
  icon: string;
  /**
   * How good or bad it makes the fight for you: positive helps, negative hurts (a -10 fight is far worse than a 0).
   * Not used by the game yet.
   */
  rating: number;
  /** Replaces the junk options for this fight (default: config.junk). Junk ids, or blessing ids (Stone). */
  junk?: string[];
  /** Adds these to the junk options, after any replacement (Repetitive: Tolerance). */
  addJunk?: string[];
  /** Swaps junk options: each key, if offered, is replaced by its value (Mountainous: Time → Stone). */
  replaceJunk?: Record<string, string>;
  /** More junk taken into the fight: config.junkSlots + this (Rested: +1). */
  junkSlots?: number;
  /** Moves per turn this fight, added to yours (Exhausting: -1, so 3 becomes 2). Never below 1. */
  movesPerTurn?: number;
  /** Tile modifiers given to every matching tile in this fight, whenever it's made (`id` omitted: every tile of that kind). */
  tileMods?: { kind: TileKind; id?: string; mod: string }[];
}

/** What a tool is for; it also sets the tool's tile colour (docs/tools.md § 1.3). */
export type ToolRole = 'attack' | 'defense' | 'control' | 'support';

export interface ToolDef extends TileDef {
  pillar: Pillar;
  /** Parked tools have none. */
  role?: ToolRole;
  /** Parked tools exist as data but can't be owned yet. */
  parked?: boolean;
}

export type JunkDef = TileDef;
/** A tile only your tools create (Stone, Community): never in the pool, never forms sets, skipped by junk-only effects. */
export type BlessingDef = TileDef;

export interface FruitDef {
  id: FruitId;
  name: string;
  keyword: string;
  description: string;
  icon: string;
  dropWeight: number;
}

export interface AbilityDef {
  id: AbilityId;
  name: string;
  description: string;
  rarity: Rarity;
  icon: string;
  maxUses: number;
  /** Its effects (the onUse trigger). */
  onUse: Effect[];
}

export interface AbilityInstance {
  id: AbilityId;
  uses: number;
}

export interface StatusDef {
  id: string;
  name: string;
  description: string;
  icon: string;
}

/** An enemy tile type (enemies.md §1). */
export interface EnemyTileDef extends TileDef {
  /**
   * Its On activate also runs in the 8 rows above the board (Depression): once the generator brings it within those
   * rows it is generated, and it acts there like on the board, reaching neighbours above, beside and below it
   * (from the lowest row above, that's the board's top row).
   */
  actsAboveBoard?: boolean;
}

/**
 * One generated row (enemies.md §2): normal (from the tile pool), a full row of one enemy tile, or a row given cell
 * by cell (an enemy tile id, or null for a normal cell).
 */
export type GeneratedRow = 'normal' | { tile: string } | { cells: (string | null)[] };

/**
 * How a fight is won (docs/combat.md § 6). A fight can have several: meeting any one of them wins it.
 *   clearBoard: no enemy tiles remain on the board.
 *   survive: you are still standing at the end of turn `turns` (after that turn's enemy turn).
 */
/** clearAll: like clearBoard, but nothing may be still to come either (for fights that start with an empty board). */
export type WinCondition = { type: 'clearBoard' } | { type: 'clearAll' } | { type: 'survive'; turns: number };

export interface EnemyDef {
  id: EnemyId;
  name: string;
  tier: Tier;
  /** Setup description: the generation pattern and its totals. */
  description: string;
  portrait?: string;
  /** From the bottom row of the board upwards; normal forever after the end. */
  generator: GeneratedRow[];
  /** Speed overrides for this fight's enemy tiles (steps per enemy turn), e.g. faster Worries. */
  tileSpeed?: Partial<Record<string, number>>;
  /** How this fight is won; any one is enough. Default: Clear the Board. */
  winConditions?: WinCondition[];
  talents: [number, number];
}

// ---------------------------------------------------------------- player state

export type Socket = FruitId | null;

export interface ToolInstance {
  uid: string;
  toolId: ToolId;
  pillar: Pillar;
  level: 1 | 2 | 3 | 4 | 5;
  sockets: [Socket, Socket, Socket];
}

export interface Player {
  /** Courage. */
  hp: number;
  maxHp: number;
  movesPerTurn: number;
  tools: ToolInstance[];
  /** Talents. */
  gold: number;
  fruits: FruitId[];
  upgrades: number;
  abilities: AbilityInstance[];
  maxAbilities: number;
  nextToolUid: number;
}

/** A tool instance with its fruit counted, as a battle uses it. */
export interface BattleTool {
  uid: string;
  toolId: ToolId;
  name: string;
  pillar: Pillar;
  icon: string;
  color: string;
  weight: number;
  fruit: Record<FruitId, number>;
}

// ---------------------------------------------------------------- board & battle

export type TileKind = 'tool' | 'junk' | 'blessing' | 'enemy';

export interface Tile {
  uid: number;
  kind: TileKind;
  /** Tool instance uid, junk id ('time' | 'space'), blessing id ('stone' | 'community'), or enemy tile id ('worry'). */
  id: string;
  hp: number;
  maxHp: number;
  /** Locked through the enemy turn of this round (combat § 4.4). */
  lockedUntil?: number;
  /** Strengthen points (Anoint): the set this tile clears in counts this many tiles bigger. */
  strength?: number;
  /** Tile modifier ids (content.tileModifiers), e.g. a fight modifier's. Shown at the bottom of the tile popup. */
  mods?: string[];
  /** Waiting to become the tool you choose (Tolerance): it never matches until then. */
  choosing?: boolean;
}

export interface Board {
  width: number;
  height: number;
  /** Row-major, y = 0 is the top row. null = empty (only mid-resolution). */
  cells: (Tile | null)[];
}

export interface Pos {
  x: number;
  y: number;
}

/**
 * Where a placed Attack lands: one tile, a shape (offsets from its top-left), or a line (orientation chosen). With
 * `filter`, only tiles of those kinds are hit (for one tile, it must be one to be chosen).
 */
export type PlacementTarget = ({ type: 'anywhere' } | { type: 'shape'; cells: Pos[] } | { type: 'line'; length: number } | { type: 'chooseTool' }) & { filter?: TileKind[] };

/**
 * One Attack waiting for you to choose where (Choose anywhere / Choose shape). Every tile under it takes `damage`;
 * a tile it breaks becomes `onDestroy` in place (with `onDestroyHp` HP when given, e.g. Patience's sturdier Stones).
 */
export interface Placement {
  target: PlacementTarget;
  damage: number;
  source: string;
  /** The tile whose set queued it (its icon shows on the instruction panel while you choose). */
  sourceTile?: TileRef;
  onDestroy?: TileRef;
  onDestroyHp?: number;
  /** A status put on every tile under it that survives (Preaching: Locked; Anoint: +2 Strengthen). */
  apply?: TileStatus;
  /** Strengthen points per tile (default 1). */
  applyAmount?: number;
  /** chooseTool (Tolerance): the uids of the waiting tiles that become the tool you choose. */
  becomes?: number[];
}

export type Stage = 'player' | 'endTurn' | 'enemy' | 'newTurn';
export type Phase = 'player' | 'placing' | 'over';

export interface BattlePlayer {
  hp: number;
  maxHp: number;
  block: number;
  critical: number;
  foresight: number;
  /** Unspent Block carried into your turn; every 3 gives your next damage set +1 Dmg, then it's all spent. */
  momentum: number;
  movesPerTurn: number;
  abilities: AbilityInstance[];
}

export interface BattleState {
  board: Board;
  enemyId: EnemyId;
  /** Next generated-row index for each column (starts at the board height). */
  genPos: number[];
  tools: Record<string, BattleTool>;
  /** Weighted pool for normal cells. A junk option can be a blessing (Mountainous: Stone). */
  pool: { kind: 'tool' | 'junk' | 'blessing'; id: string; weight: number }[];
  /** Fight modifier ids (content.fightModifiers) this battle was started with. Missing in old saves: none. */
  modifiers?: string[];
  player: BattlePlayer;
  movesLeft: number;
  round: number;
  phase: Phase;
  stage: Stage;
  pending: Placement[];
  /** Tool uids whose Focus fired this turn. */
  focusUsed: string[];
  outcome: null | 'victory' | 'defeat';
  nextUid: number;
  rng: RngState;
  /** Fight totals for the result screen. Missing in saves from before it existed. */
  stats?: BattleStats;
  /**
   * Tiles generated early in the rows above the board, per column, nearest first: `above[x][0]` is the next tile to
   * drop into column x. Rows are generated (in order, from the nearest up) when something reaches them: an attack
   * from a neighbour, or an actsAboveBoard tile coming within the rows above the board. Refills use these first.
   */
  above?: Tile[][];
  /** Old saves (before `above`): at most one early tile per column. Read once, then moved into `above`. */
  ahead?: (Tile | null)[];
}

/** A finished fight's totals, for the result screen. */
export interface FightSummary extends BattleStats {
  enemyId: EnemyId;
  outcome: 'victory' | 'defeat';
  /** The turn the fight ended on. */
  turns: number;
}

/**
 * Fight totals. Sources are keyed `kind:id`: `tool:prayer`, `junk:time`, `enemy:worry`, or `ability:<name>` /
 * `other:<name>` for things without a tile (abilities, Shining).
 */
export interface BattleStats {
  /** Courage lost (after Block). */
  damageTaken: number;
  /** Damage Block absorbed. */
  blocked: number;
  /** Courage lost, by the enemy tile that hit you. */
  hitBy: Record<string, number>;
  /** Enemy tiles destroyed, by what destroyed them. */
  kills: Record<string, number>;
  /** Sets formed, by tool or junk. */
  sets: Record<string, number>;
}

// ---------------------------------------------------------------- battle events (UI playback)

export interface ViewSnapshot {
  board: Board;
  player: { hp: number; maxHp: number; block: number; critical: number; foresight: number; momentum: number };
  movesLeft: number;
  round: number;
  phase: Phase;
  pending: Placement | null;
  enemyOnBoard: number;
  enemyToCome: number;
  /** Each column's next generated-row index (for the pattern picture). */
  genPos: number[];
  /** Tiles already generated above the board (BattleState.above), per column, nearest first: enemy tile ids, null for others. */
  above: (string | null)[][];
}

export type BattleEvent =
  | { type: 'swapped'; a: Pos; b: Pos }
  | { type: 'matched'; uids: number[] }
  | { type: 'effect'; source: string; text: string }
  | { type: 'damaged'; uids: number[]; deleted: number[] }
  /** These tiles left the board by Remove self (Grief after it hits you). */
  | { type: 'removed'; uids: number[] }
  | { type: 'collapsed' }
  | { type: 'shining'; uids: number[] }
  /** The enemy turn begins (before any enemy tile acts). */
  | { type: 'enemyTurn' }
  | { type: 'enemyStep'; uid: number }
  /** These tiles were Locked. */
  | { type: 'locked'; uids: number[] }
  /** These tiles gained 1 Strengthen. */
  | { type: 'strengthened'; uids: number[] }
  | { type: 'playerHit'; amount: number; blocked: number }
  /** A Create effect turned tiles into these new tiles (Greed's junk, Depression's spread). */
  | { type: 'created'; uids: number[] }
  | { type: 'ability'; id: AbilityId }
  | { type: 'turnStart'; round: number }
  | { type: 'battleEnd'; outcome: 'victory' | 'defeat' };

export interface TimedEvent {
  event: BattleEvent;
  /** State to show once this event has played. */
  after: ViewSnapshot;
}

export interface BattleResult {
  state: BattleState;
  events: TimedEvent[];
}
