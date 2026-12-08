# Modifiers: Fight Modifiers and Tile Modifiers

Two kinds of modifier, one feeding the other:

- A **fight modifier** changes one fight. It's rolled onto a road or trail when the map is made
  (`config.roadModifierChance`) and carried into the fight that road leads to (`BattleSetup.modifiers`). **Any fight
  can take any fight modifier.** It's shown next to the road and on the fight info panel (prep and battle).
- A **tile modifier** is something extra on one tile (`Tile.mods`). Fight modifiers give them to every matching tile
  made in the fight. A tile modifier is built from the same triggers and effects as tiles
  ([tile-effects.md](tile-effects.md) § 3.4), plus an HP bonus. Tap a tile in battle: its modifiers show at the bottom
  of its popup.

Content: `src/content/modifiers.ts`. Types: `FightModifierDef` and `TileModifierDef` in `src/engine/types.ts`.

## 1. Fight modifiers

| Fight modifier | Rating | What it does |
|---|---|---|
| **Mountainous** | 0 | **Stone replaces Time** in the junk options (`replaceJunk`), so it stacks with modifiers that add junk or slots. Stone is a blessing (3 HP, never forms sets), not junk, but it counts as a junk option here. (Until 2026-12-08: the options were only Space and Stone) |
| **Windy** | +1 | Space tiles are **Temporary** |
| **Relentless** | -1 | Every enemy tile is **Unhealthy** |
| **Repetitive** | +1 | **Tolerance** is one of the junk options (with Time and Space: 3 options for 2 slots, so a real choice) |
| **Rested** | +2 | Take **1 more junk** into the fight (3 instead of 2), and **Energy** is one of the junk options |
| **Hasty** | -1 | Every enemy tile is **Hasty** |
| **Worldly** | -2 | Every enemy tile is **Burning** |
| **Exhausting** | -1 | Every tile that isn't a tool (junk, blessings, enemy tiles) is **Exhausting** |

**Rating** (`rating`): how good or bad the modifier makes the fight for you. Positive helps, negative hurts, and they
add up, so a -10 fight is far worse than a 0 one. Nothing uses it yet.

Where they come from: rolled onto roads and trails on the map (docs/spec.md § 3.1), or picked by hand in the main
menu's **Fight** (quick fight): under the enemies, a **Modifiers** grid toggles any number of them on, and they're
active for the enemy you then pick.

A fight modifier can:

- **`junk`**: replace the fight's junk options (§3);
- **`replaceJunk`**: swap single options (Mountainous: `{ time: 'stone' }`);
- **`junkSlots`**: take more junk into the fight (Rested: +1);
- **`addJunk`**: add to them, after any replacement (Repetitive: Tolerance);
- **`tileMods`**: give a tile modifier to every tile of a kind (`{ kind: 'enemy', mod: 'unhealthy' }`), or only to
  one tile of that kind (`{ kind: 'junk', id: 'space', mod: 'temporary' }`; for tools, `id` is the tool's id).

## 2. Tile modifiers

| Tile modifier | What it does |
|---|---|
| **Temporary** | End of turn: Remove self. The tile leaves at the end of your turn (not damage, so nothing breaks it and no On destroy), the tiles above fall and the column refills before the enemy turn moves anything. Locked tiles skip it |
| **Unhealthy** | +1 HP (HP and max HP) |
| **Hasty** | +1 Speed (`speedBonus`): one more step each enemy turn. The board's arrows and the sim bot use it (`tileSpeed`) |
| **Burning** | On swap: Attack (You, Dmg 1). Swapping it hurts you at once; swapping two Burning tiles, 2 (Block absorbs it) |
| **Exhausting** | On swap: Gain Moves -1. Swapping it costs 1 more move; two Exhausting tiles, 2 more. Moves never go below 0, and running out ends your turn |

Rules (`src/engine/combat.ts`):

- **Every tile made in the fight** gets the tile modifiers its fight's modifiers give it: the starting board, refills
  from the pool and the generator, tiles generated above the board, and tiles that effects create (On destroy,
  Becomes, Create: the Word's Stones, Depression spreading, Greed's junk). `tileModsFor` lists them; a tile gets
  `mods` only when there are some, so a fight without modifiers is exactly as before.
- **Triggers** run as if they were the tile's own, added after them, trigger by trigger. `tileTriggers` is the one
  place that merges them: End of turn, Each step, At bottom and On activate all read it. Set formed isn't merged.
- **HP bonus** is added to HP and max HP when the tile is made (on top of Patience and the like).
- Modifiers stay on the tile for the rest of the fight.

## 3. Junk options

The junk in a fight's pool is `BattleSetup.junk` (the junk chosen on battle prep, `config.junkSlots` of them), else
`config.junk` (Time, Space). A fight modifier's `junk` replaces the options the player chooses from; the run flow
passes the chosen ones in `BattleSetup.junk` (the engine doesn't read the modifier's `junk` itself). The options are
`junkOptions` in `src/engine/run.ts`: the union of the modifiers' `junk` lists (or `config.junk` when none replaces
them), then every modifier's `addJunk`. With more options than slots, battle prep lets you choose; otherwise they're
all taken and locked.

- An option is a **junk id**, or a **blessing id** (Mountainous: Stone): looked up in `content.junk` first, then
  `content.blessings`. An unknown id throws, as does an unknown fight modifier.
- The options share the pool's junk share (`config.pool.junk`, 0.3) evenly.
- A blessing in the pool is made with its own HP (Stone: 3) and is still a blessing: it never forms sets and junk-only
  effects skip it.
- "Random junk" (Greed's Create) picks only real junk from the pool, never a blessing.

### Junk share

However many junk types a fight takes, junk is the same share of new tiles: `config.pool.junk` (30%) split evenly
between them (2 types: 15% each; 3 with Rested: 10% each).

## 4. Adding one

**A tile modifier:** add it to `tileModifiers` in `src/content/modifiers.ts` with an `id`, `name`, `description`
(free text for anything the triggers don't say; normally empty), and any of `hpBonus` and `triggers`. Triggers use the
tile-effects vocabulary; game-picked targets only (there's no Set formed or On use for a tile modifier). The popup
text is generated from it.

**A fight modifier:** add it to `fightModifiers` with an `id`, `name`, a one-line `description`, and `junk` and/or
`tileMods`. It can be rolled onto roads straight away. Something a fight modifier needs that isn't junk or tile
modifiers is a new field on `FightModifierDef`, read by `createBattle`.

Then add a test in `tests/engine/modifiers.test.ts`.
