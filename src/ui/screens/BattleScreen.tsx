// Battle screen (combat § 8): portrait. The 8×8 board on top; your panel (left) and the enemy panel (right) below.
// The engine has already resolved each action; this screen plays its events back one at a time.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { content } from '../../content';
import { genCell } from '../../content/enemies';
import { incomingHits, tileSpeed, isLocked, turnEndFiring, pendingGroupSize, placementCells, previewPlacements, snapshot, upcomingGrid } from '../../engine/combat';
import type { BattleState, Placement, Pos, Tile, TimedEvent, ViewSnapshot } from '../../engine/types';
import { activeBattle, useStore } from '../../state/store';
import { AbilityBar, Asset, HpBar, Modal, openStatus, openTile, Parts, TileIcon, TopBar, useLongPress, toolTint, WinConditions } from '../components/common';
import { FightModifiers } from '../components/FightModifiers';
import { describeTile, placementStats, tileRef } from '../../content/describe';
import { PatternGrid } from '../components/EnemyPattern';
import { useUiScale } from '../scale';

const DURATION: Record<TimedEvent['event']['type'], number> = {
  swapped: 200, matched: 280, effect: 420, damaged: 260, removed: 260, collapsed: 260, shining: 320, enemyStep: 160,
  playerHit: 320, locked: 300, strengthened: 300, created: 400, enemyTurn: 0, ability: 200, turnStart: 160, battleEnd: 700,
};

interface Floater { id: number; text: string; cls: string }
let floaterId = 1;
/** Largest tile, in px, so the board doesn't become huge on a big monitor. */
const TILE_MAX = 96;
/** Narrowest side column (instruction and panels) beside the board in the wide layout. */
const SIDE_MIN = 260;

export function BattleScreen() {
  const battle = useStore((s) => activeBattle(s))!;
  const playback = useStore((s) => s.playback);
  const selection = useStore((s) => s.selection);
  const orientation = useStore((s) => s.orientation);
  const { selectTile, confirmPlacement, chooseTool, ability, endTurn, advance, fastForward, setOrientation } = useStore.getState();
  const busy = playback.queue.length > 0 || playback.current !== null;
  // While events play, show their frames; once idle, show the battle as it really is (e.g. waiting for a placement).
  const view = busy && playback.view ? playback.view : snapshot(battle, content);
  const current = playback.current?.event;

  // Playback driver.
  useEffect(() => {
    if (!playback.current) {
      if (playback.queue.length > 0 || battle.outcome) {
        const id = window.setTimeout(advance, battle.outcome && playback.queue.length === 0 ? 400 : 0);
        return () => window.clearTimeout(id);
      }
      return;
    }
    const id = window.setTimeout(advance, DURATION[playback.current.event.type] ?? 200);
    return () => window.clearTimeout(id);
  }, [playback, battle.outcome, advance]);

  // Square tiles sized to the screen. Wider than tall: the board fills the height and the panels sit beside it.
  // Taller than wide: the board fills the width and the panels sit below it.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState({ tile: 44, wide: false });
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      const wide = w > h;
      const room = wide ? Math.min(h - 18, w - SIDE_MIN - 24) : Math.min(w - 16, h - 260);
      setLayout({ tile: Math.max(30, Math.min(TILE_MAX, Math.floor(room / 8))), wide });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { tile, wide } = layout;
  const s = useUiScale();

  // Effect log line (kept by the store) and floaters on the player panel.
  const log = playback.log;
  const [floaters, setFloaters] = useState<Floater[]>([]);
  useEffect(() => {
    const add = (text: string, cls: string) => {
      const f = { id: floaterId++, text, cls };
      setFloaters((fs) => [...fs, f]);
      window.setTimeout(() => setFloaters((fs) => fs.filter((x) => x.id !== f.id)), 950);
    };
    if (current?.type === 'playerHit') add(current.amount > 0 ? `-${current.amount}` : `🛡${current.blocked}`, current.amount > 0 ? 'dmg' : 'block');
  }, [current]);

  // Placement (combat § 5): tap to choose targets — every hit of the group (Prophecy's hits, the Word's Stones, a
  // doubled Prayer) is chosen first — the preview shows the damage and ✕ on tiles that break, then Continue or
  // Select again. The choice is forgotten whenever the pending placements (or the orientation) change.
  const pickKey = `${battle.pending.length}:${battle.nextUid}:${orientation}`;
  const [pickState, setPickState] = useState<{ key: string; taps: Pos[] } | null>(null);
  const taps = pickState?.key === pickKey ? pickState.taps : [];
  const pending = view.phase === 'placing' && !busy ? view.pending : null;
  // Tolerance: a choice of tool (in the instruction panel), not a place on the board.
  const choosing = pending?.target.type === 'chooseTool' ? pending : null;
  const [toolPreview, setToolPreview] = useState<string | null>(null);
  const group = pending ? pendingGroupSize(battle) : 0;
  const targets = pending ? taps.map((t) => anchorFor(pending, t, orientation)) : [];
  // Aiming a big shape: blank selector cells around the board, so its centre can go off the edge. The board shrinks
  // to keep the same footprint; the margin goes once the placement is made.
  const margin = pending && !choosing ? aimMargin(pending) : 0;
  const boardTile = Math.floor((tile * content.config.board.width) / (content.config.board.width + 2 * margin));
  const preview = pending && targets.length ? previewPlacements(battle, targets, orientation) : null;
  const onTap = (x: number, y: number) => {
    if (busy) return;
    if (battle.phase === 'placing') {
      if (choosing) return; // choose the tool in the instruction panel
      const tap = { x, y };
      // An aim with no part on the board does nothing.
      if (pending && !placementCells(battle, pending, anchorFor(pending, tap, orientation), orientation, true)) return;
      // Tapping a tile that's already chosen (or inside a chosen shape or line) unselects that choice.
      let hitIndex = -1;
      targets.forEach((t, i) => {
        if (pending && (placementCells(battle, pending, t, orientation) ?? []).some((c) => c.x === x && c.y === y)) hitIndex = i;
      });
      const next = hitIndex >= 0 ? taps.filter((_, i) => i !== hitIndex)
        : group <= 1 ? [tap] : taps.length < group ? [...taps, tap] : [...taps.slice(0, -1), tap];
      setPickState({ key: pickKey, taps: next });
      return;
    }
    selectTile({ x, y });
  };
  const confirm = () => {
    if (targets.length === group) confirmPlacement(targets);
  };

  const highlight = new Set<number>(current?.type === 'matched' || current?.type === 'shining' || current?.type === 'created' || current?.type === 'locked' || current?.type === 'strengthened' ? current.uids : []);
  const hurt = new Set<number>(current?.type === 'damaged' || current?.type === 'removed' ? current.uids : []);
  const [enemyInfo, setEnemyInfo] = useState(false);
  const enemy = content.enemies[battle.enemyId];
  const maxMoves = Math.max(battle.player.movesPerTurn, view.movesLeft);
  const enemyPress = useLongPress(() => setEnemyInfo(true), () => setEnemyInfo(true));
  // Enemy tiles that will hit you this enemy turn (from any row), once the board has settled on your turn.
  const danger = useMemo(() => (busy ? new Set<number>() : incomingHits(battle, content)), [battle, busy]);

  const board = (
    <BoardView view={view} battle={battle} tile={boardTile} margin={margin} choosePreview={choosing ? toolPreview : null}
      offBoard={pending && !choosing ? targets.flatMap((t) => shapeCells(pending, t, orientation)) : []} selection={selection} preview={preview} ghost={pending?.onDestroy ? describeTile(pending.onDestroy).icon : null} placing={!!pending && !choosing} buff={!!pending && pending.damage === 0 && pending.apply === 'strengthen'} applyMark={pending?.apply === 'locked' ? '🔒' : pending?.apply === 'strengthen' ? `+${pending.applyAmount ?? 1}` : ''} highlight={highlight} hurt={hurt} danger={danger}
      onTap={onTap} onLong={(t) => openTile(tileRef(t, battle), t)} />
  );

  return (
    <div className="screen battle" onPointerDownCapture={() => busy && playback.queue.length > 2 && fastForward()}>
      <TopBar>
        <span className="chip">Turn {view.round}</span>
        <span className="spacer" />
        <span className="dim log">{log}</span>
      </TopBar>
      <div className={`battle-body ${wide ? 'wide' : 'tall'}`} ref={bodyRef}>
        {wide && board}
        <div className="battle-side">
          <div className={`instruction panel ${pending ? 'active' : ''}`}>
            <span className="instruction-icon" aria-hidden={!pending?.sourceTile}>
              {pending?.sourceTile && <TileIcon tile={pending.sourceTile} size={34} battle={battle} />}
            </span>
            {choosing ? (
              <ToolChoice battle={battle} source={choosing.source} n={choosing.becomes?.length ?? 1} onChoose={(uid) => { setToolPreview(null); chooseTool(uid); }} onPreview={setToolPreview} />
            ) : pending ? (
              <PlacingBanner pending={pending} group={group} chosen={targets.length} orientation={orientation} onOrientation={setOrientation}
                onContinue={confirm} onAgain={() => setPickState(null)} />
            ) : (
              <span className="dim instruction-text">{busy ? '…' : battle.phase === 'player' ? (selection ? 'Tap a neighbouring tile to swap' : 'Tap a tile, then a neighbour to swap them') : ''}</span>
            )}
          </div>
          {!wide && board}
          <div className="battle-panels">
            <div className="panel player-panel">
              <b>You</b>
              <HpBar hp={view.player.hp} max={view.player.maxHp} green />
              <div className="stat-row">
                {/* Block → Momentum: unspent Block becomes Momentum at the start of your turn. Both always show, and stay together. */}
                <span className="block-flow">
                  <StatusChip id="block" text={`${view.player.block}`} value={view.player.block} />
                  <span className="flow-arrow" aria-hidden="true">→</span>
                  <StatusChip id="momentum" value={view.player.momentum}
                    text={`${view.player.momentum} (+${Math.floor(view.player.momentum / content.config.momentumPerBonus)})`} />
                </span>
                {view.player.critical > 0 && <StatusChip id="critical" text={`×${view.player.critical}`} value={view.player.critical} />}
                {view.player.foresight > 0 && (
                  <StatusChip id="foresight" value={view.player.foresight}
                    text={`${view.player.foresight} (+${Math.floor(view.player.foresight / content.config.foresightPerBonus)})`} />
                )}
              </div>
              <div className="pips" aria-label={`${view.movesLeft} moves left`}>
                {Array.from({ length: maxMoves }, (_, i) => <i key={i} className={i < view.movesLeft ? '' : 'used'} />)}
              </div>
              <AbilityBar onTrigger={(i) => ability(i)} />
              <button className="btn end-turn" disabled={busy || battle.phase !== 'player'} onClick={endTurn}>End Turn {view.round}</button>
              {floaters.map((f) => <div key={f.id} className={`floater ${f.cls}`}>{f.text}</div>)}
            </div>
            <div className="panel enemy-panel" role="button" aria-label={`${enemy.name}: hold for details`} {...enemyPress}>
              <b>{enemy.name}</b>
              <WinConditions enemyId={battle.enemyId} />
              <FightModifiers ids={battle.modifiers} compact />
              <PatternGrid rows={upcomingGrid(content, battle.enemyId, view.genPos, 8, view.above)} cell={Math.max(6, Math.round(Math.min(tile / 4, 11 * s)))} label="Coming next" />
              <div className="enemy-counts">On board <b>{view.enemyOnBoard}</b> · To come <b>{view.enemyToCome}</b></div>
              <div className="dim enemy-hint">(hold for info)</div>
            </div>
          </div>
        </div>
      </div>
      {enemyInfo && <EnemyInfo enemyId={battle.enemyId} view={view} modifiers={battle.modifiers} onClose={() => setEnemyInfo(false)} />}
      {battle.outcome && !busy && (
        <div className="modal-back" style={{ background: 'rgba(0,0,0,0.4)' }}>
          <h1 className="title outcome-title">{battle.outcome === 'victory' ? 'Victory!' : 'Defeated'}</h1>
        </div>
      )}
    </div>
  );
}

/** A status chip on your panel: its icon and amount. Tap or hold it for the status popup. */
function StatusChip({ id, text, value }: { id: string; text: string; value: number }) {
  const def = content.statuses[id];
  const open = () => openStatus(id, value);
  const press = useLongPress(open, open);
  return (
    <span className={`chip status-chip s-${id}`} role="button" aria-label={`${def.name} ${value}: hold for details`} {...press}>
      <Asset path={def.icon} alt={def.name} size={18} color="#333" /> {text}
    </span>
  );
}

/** "Prayer: Targets: Choose shape (3 tiles) · Dmg: 3", plus "· On destroy: Create [icon]" when it creates a tile. */
function PlacingText({ p, n }: { p: Placement; n: number }) {
  const d = placementStats(p, n);
  return (
    <>
      {p.source}: Targets: {d.targets} · Dmg: {d.dmg}
      {d.onDestroy && <> · On destroy: Create <TileIcon tile={d.onDestroy} size={18} /></>}
      {d.apply && <> · Apply: <Parts parts={d.apply} size={18} /></>}
    </>
  );
}

/**
 * Where a placement goes for a tapped cell: shapes and lines are centred on it. Near an edge part of it hangs off the
 * board (only the cells on the board are hit); the tapped cell is always one of them.
 */
/** Selector cells around the board while aiming: the shape's longest side less one (3 → 2 … 5 → 4), at most 4. */
export function aimMargin(p: Placement): number {
  const t = p.target;
  const side = t.type === 'shape' ? Math.max(...t.cells.map((c) => c.x), ...t.cells.map((c) => c.y)) + 1 : t.type === 'line' ? t.length : 1;
  return Math.min(4, Math.max(0, side - 1));
}

/** Every cell an aim covers, on the board or not (placementCells keeps only the ones on it). */
function shapeCells(p: Placement, at: Pos, orientation: 'h' | 'v'): Pos[] {
  const t = p.target;
  if (t.type === 'shape') return t.cells.map((o) => ({ x: at.x + o.x, y: at.y + o.y }));
  if (t.type === 'line') return Array.from({ length: t.length }, (_, i) => (orientation === 'h' ? { x: at.x + i, y: at.y } : { x: at.x, y: at.y + i }));
  return [at];
}

export function anchorFor(p: Placement, tap: Pos, orientation: 'h' | 'v'): Pos {
  const t = p.target;
  if (t.type === 'shape') {
    const mid = t.cells[Math.floor(t.cells.length / 2)];
    return { x: tap.x - mid.x, y: tap.y - mid.y };
  }
  if (t.type === 'line') {
    const back = Math.floor(t.length / 2);
    return orientation === 'h' ? { x: tap.x - back, y: tap.y } : { x: tap.x, y: tap.y - back };
  }
  return tap;
}

/** Tolerance: pick the tool the waiting middle of the set becomes, from this battle's tools. */
function ToolChoice({ battle, source, n, onChoose, onPreview }: {
  battle: BattleState; source: string; n: number; onChoose: (uid: string) => void;
  /** The tool a button is pointed at (hover or focus), previewed on the waiting tiles; null when none. */
  onPreview: (uid: string | null) => void;
}) {
  return (
    <div className="placing instruction-text">
      <span><b>{source}: choose a Tool</b> <span className="dim">(the {n === 1 ? 'tile' : `${n} tiles`} marked <b className="choose-mark-text">?</b> on the board become{n === 1 ? 's' : ''} it)</span></span>
      <span className="tool-choice">
        {Object.values(battle.tools).map((t) => (
          <button key={t.uid} className="btn tool-choice-btn" onClick={() => onChoose(t.uid)} aria-label={`Choose ${t.name}`}
            onPointerEnter={() => onPreview(t.uid)} onPointerLeave={() => onPreview(null)} onFocus={() => onPreview(t.uid)} onBlur={() => onPreview(null)}>
            <TileIcon tile={{ kind: 'tool', id: t.toolId, uid: t.uid }} size={28} battle={battle} />
            <span>{t.name}</span>
          </button>
        ))}
      </span>
    </div>
  );
}

function PlacingBanner({ pending, group, chosen, orientation, onOrientation, onContinue, onAgain }: {
  pending: Placement; group: number; chosen: number; orientation: 'h' | 'v'; onOrientation: (o: 'h' | 'v') => void; onContinue: () => void; onAgain: () => void;
}) {
  const ready = chosen === group;
  return (
    <div className="placing instruction-text">
      <span><b><PlacingText p={pending} n={group} /></b></span>
      {pending.target.type === 'line' && (
        <button className="btn" onClick={() => onOrientation(orientation === 'h' ? 'v' : 'h')}>{orientation === 'h' ? '↔ Horizontal' : '↕ Vertical'}</button>
      )}
      {chosen === 0 ? (
        <span className="dim">Tap the board to choose where. Tap a chosen tile again to unselect it.</span>
      ) : (
        <span className="placing-actions">
          {group > 1 && <span className={ready ? '' : 'dim'}>{chosen} / {group} chosen</span>}
          <button className="btn" onClick={onAgain}>Select again</button>
          <button className="btn primary" disabled={!ready} onClick={onContinue}>Continue</button>
        </span>
      )}
    </div>
  );
}

function BoardView({ view, battle, tile, margin, offBoard, selection, preview, ghost, placing, buff, applyMark, highlight, hurt, danger, choosePreview, onTap, onLong }: {
  view: ViewSnapshot; battle: BattleState; tile: number;
  /** Tolerance: the battle tool (uid) being pointed at in the choice, shown faintly on the waiting tiles. */
  choosePreview?: string | null;
  /** Selector cells around the board while aiming a big shape (not real cells: only for tapping). */
  margin: number; offBoard: Pos[]; selection: Pos | null; preview: ReturnType<typeof previewPlacements> | null; ghost: string | null;
  /** A buff (Anoint: Strengthen, no damage) aims in green; a debuff (damage, Locked) in red. */
  placing: boolean; buff: boolean; applyMark: string; highlight: Set<number>; hurt: Set<number>; danger: Set<number>;
  onTap: (x: number, y: number) => void; onLong: (t: Tile) => void;
}) {
  const b = view.board;
  // Tiles whose End of turn will fire glow (Community in a line of 3+); ones it will only remove fade (loose Community).
  const firing = turnEndFiring(b, view.round, battle, content);
  const leavesOnly = (i: number) => (firing.get(i) ?? []).every((e) => e.type === 'removeSelf');
  // Every cell under the aimed shape(s), hit or not (Worship's square only hits Junk), so its edge can be outlined.
  const area = new Set((preview?.cells ?? []).map((p) => p.y * b.width + p.x));
  const edge = (x: number, y: number) => !(x >= 0 && y >= 0 && x < b.width && y < b.height && area.has(y * b.width + x));
  const line = '3px solid var(--aim)';
  // The aimed cells beyond the board edge, shown faintly on the selector cells.
  const ghosts = new Set(offBoard.filter((p) => p.x < 0 || p.y < 0 || p.x >= b.width || p.y >= b.height).map((p) => `${p.x},${p.y}`));
  const selectors: Pos[] = [];
  for (let y = -margin; y < b.height + margin; y++) for (let x = -margin; x < b.width + margin; x++) {
    if (x < 0 || y < 0 || x >= b.width || y >= b.height) selectors.push({ x, y });
  }
  // Selector cells line up with the tiles: those sit inside the board's 3px border, then 3px in (see TileView).
  const board = (
    <div className={`board ${placing ? 'placing-mode' : ''} ${preview ? 'has-aim' : ''} ${buff ? 'aim-buff' : ''}`}
      style={{ width: b.width * tile + 6, height: b.height * tile + 6, ...(margin && { position: 'absolute', left: margin * tile, top: margin * tile }) }} role="grid" aria-label="Tool board">
      {b.cells.map((t, i) => {
        if (!t) return null;
        const x = i % b.width;
        const y = Math.floor(i / b.width);
        const sel = selection && selection.x === x && selection.y === y;
        return (
          <TileView key={t.uid} t={t} inAim={area.has(i)} battle={battle} x={x} y={y} tile={tile} selected={!!sel}
            aimed={!!preview?.damage.has(t.uid)} applyMark={applyMark} locked={isLocked(t, view.round)}
            incoming={preview?.damage.get(t.uid) ?? 0} breaks={!!preview?.deleted.has(t.uid)} ghost={preview?.deleted.has(t.uid) ? ghost : null}
            matched={highlight.has(t.uid)} hurt={hurt.has(t.uid)} danger={danger.has(t.uid)} active={firing.has(i) && !leavesOnly(i)} leaving={firing.has(i) && leavesOnly(i)}
            chooseAs={t.choosing && choosePreview ? battle.tools[choosePreview]?.toolId ?? null : null} onTap={() => onTap(x, y)} onLong={() => onLong(t)} />
        );
      })}
      {[...area].map((i) => {
        const x = i % b.width;
        const y = Math.floor(i / b.width);
        return (
          <div key={`aoe-${i}`} className="aoe-edge" style={{ width: tile, height: tile, transform: `translate(${x * tile + 3}px, ${y * tile + 3}px)`,
            borderTop: edge(x, y - 1) ? line : undefined, borderBottom: edge(x, y + 1) ? line : undefined,
            borderLeft: edge(x - 1, y) ? line : undefined, borderRight: edge(x + 1, y) ? line : undefined }} />
        );
      })}
    </div>
  );
  return (
    <div className={`board-wrap ${buff ? 'aim-buff' : ''}`} style={{ width: (b.width + 2 * margin) * tile + 6, height: (b.height + 2 * margin) * tile + 6 }}>
      {selectors.map((p) => (
        <button key={`sel-${p.x},${p.y}`} className={`aim-selector ${ghosts.has(`${p.x},${p.y}`) ? 'ghost' : ''}`}
          style={{ width: tile, height: tile, transform: `translate(${(p.x + margin) * tile + 6}px, ${(p.y + margin) * tile + 6}px)` }}
          aria-label={`Aim off the board, row ${p.y + 1} col ${p.x + 1}`} onClick={() => onTap(p.x, p.y)} />
      ))}
      {board}
    </div>
  );
}

/** A board tile's name, icon and colour (the popup itself is common.tsx's TilePopup). */
export function tileLook(t: Tile, battle: BattleState) {
  return describeTile(tileRef(t, battle), { battle });
}

function TileView({ t, inAim, battle, x, y, tile, selected, aimed, applyMark, locked, incoming, breaks, ghost, matched, hurt, danger, active, leaving, chooseAs, onTap, onLong }: {
  t: Tile; inAim: boolean; battle: BattleState; x: number; y: number; tile: number; selected: boolean; aimed: boolean; applyMark: string; locked: boolean;
  incoming: number; breaks: boolean; ghost: string | null; matched: boolean; hurt: boolean; danger: boolean; active: boolean; leaving: boolean;
  /** Tolerance: the tool (its id) this waiting tile would become, while you point at it in the choice. */
  chooseAs?: string | null;
  onTap: () => void; onLong: () => void;
}) {
  const becomes = chooseAs ? content.tools[chooseAs] : null;
  const press = useLongPress(onTap, onLong);
  const look = tileLook(t, battle);
  const enemy = t.kind === 'enemy' ? content.enemyTiles[t.id] : null;
  const supportive = t.kind === 'tool' && (battle.tools[t.id]?.fruit.kindness ?? 0) > 0;
  const shining = t.kind === 'tool' && (battle.tools[t.id]?.fruit.joy ?? 0) > 0;
  return (
    <div className={`tile ${t.kind} ${selected ? 'selected' : ''} ${matched ? 'matched' : ''} ${aimed ? 'aimed' : ''} ${inAim ? 'in-aim' : ''} ${hurt ? 'hurt' : ''} ${danger ? 'danger' : ''} ${active ? 'active' : ''} ${leaving ? 'leaving' : ''} ${t.choosing ? 'choosing' : ''}`}
      style={{ width: tile, height: tile, transform: `translate(${x * tile + 3}px, ${y * tile + 3}px)` }}
      role="gridcell" aria-label={`${look.name}, row ${y + 1} col ${x + 1}${t.hp < t.maxHp ? ', damaged' : ''}${locked ? ', locked' : ''}${danger ? ', will hit you this enemy turn' : ''}${active ? ', activates at end of turn' : ''}${leaving ? ', leaves at end of turn' : ''}${t.strength ? `, strengthened +${t.strength}` : ''}${t.choosing ? ', waiting for your choice of tool' : ''}`} {...press}>
      <div style={{ background: t.kind === 'tool' ? toolTint(look.color) : `linear-gradient(160deg, ${look.color}, ${shade(look.color)})` }}>
        <Asset path={look.icon} frame={look.frame} alt={look.name} color="transparent" />
        {supportive && <span className="linked" />}
        {shining && <span className="shine" />}
        {t.kind === 'blessing' && t.hp < t.maxHp && <span className="crack" />}
        {(enemy || (t.kind !== 'blessing' && t.maxHp > 1)) && <span className="hp">{t.hp}</span>}
        {enemy && <span className="speed">{'↓'.repeat(tileSpeed(content, battle.enemyId, t))}</span>}
        {ghost && <span className="stone-ghost" style={{ backgroundImage: `url(/assets/${ghost})` }} />}
        {breaks && <span className="breaks">✕</span>}
        {locked && <span className="locked" />}
        {(t.strength ?? 0) > 0 && <><span className="anointed" /><span className="strength"><img src={`/assets/${content.statuses.strengthen.icon}`} alt="" draggable={false} />+{t.strength}</span></>}
        {aimed && <span className="incoming">{incoming > 0 ? `−${incoming}` : ''}{applyMark}</span>}
        {becomes && <span className="choose-ghost"><Asset path={becomes.icon} frame={becomes.frame} alt={becomes.name} color="transparent" /></span>}
        {t.choosing && <span className="choose-mark">?</span>}
      </div>
    </div>
  );
}

function shade(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.floor(v * 0.55));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

/**
 * Enemy popup: the picture of what's coming, then each enemy tile type as its icon with how many are left
 * (on the board + still to come) out of the total. Hold or tap an icon for that tile's description.
 */
export function EnemyInfo({ enemyId, view, modifiers, onClose }: { enemyId: string; view: ViewSnapshot; modifiers?: string[]; onClose: () => void }) {
  const def = content.enemies[enemyId];
  const width = content.config.board.width;
  const total = new Map<string, number>();
  const toCome = new Map<string, number>();
  def.generator.forEach((r, row) => {
    for (let x = 0; x < width; x++) {
      const id = genCell(r, x);
      if (!id) continue;
      total.set(id, (total.get(id) ?? 0) + 1);
      if (row >= view.genPos[x]) toCome.set(id, (toCome.get(id) ?? 0) + 1);
    }
  });
  // Enemy tiles generated early above the board (Depression and its spread) are still to come; the generator counts
  // above only cover rows not yet generated.
  for (const id of (view.above ?? []).flat()) if (id) toCome.set(id, (toCome.get(id) ?? 0) + 1);
  const onBoard = (id: string) => view.board.cells.filter((t) => t?.kind === 'enemy' && t.id === id).length;
  return (
    <Modal onClose={onClose}>
      <div className="row">
        <Asset path={def.portrait} alt={def.name} size={64} color="#5a2a2a" />
        <div style={{ flex: 1 }}>
          <h2>{def.name} <span className="dim" style={{ fontSize: 14 }}>{def.tier}</span></h2>
          <WinConditions enemyId={enemyId} />
          <div className="dim pattern-cap">Coming next (the bottom row drops in first)</div>
          <PatternGrid rows={upcomingGrid(content, enemyId, view.genPos, 8, view.above)} cell={18} label="Coming next" />
          <div className="enemy-tile-counts">
            {[...total].map(([id, n]) => (
              <EnemyTileCount key={id} id={id} left={onBoard(id) + (toCome.get(id) ?? 0)} total={n} />
            ))}
          </div>
          <FightModifiers ids={modifiers} />
        </div>
      </div>
      <div className="actions"><button className="btn" onClick={onClose}>OK</button></div>
    </Modal>
  );
}

function EnemyTileCount({ id, left, total }: { id: string; left: number; total: number }) {
  return (
    <div className="enemy-tile-count">
      <TileIcon tile={{ kind: 'enemy', id }} size={30} />
      <span>× <b>{left}</b> of {total} left</span>
    </div>
  );
}

