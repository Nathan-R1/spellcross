// Battle preparation (combat § 2.1): see the enemy and its fight modifiers, choose 3 of your tools and the junk.
// Used by runs and quick fights.

import { useState } from 'react';
import { content } from '../../content';
import { PILLAR_NAME, ROLE_NAME } from '../../content/tools';
import { junkCount, junkOptions, suggestedJunk, suggestedLoadout } from '../../engine/run';
import type { TileRef, ToolInstance } from '../../engine/types';
import { useStore } from '../../state/store';
import { AbilityBar, Asset, EffectText, FruitIcon, Modal, openTile, PlayerStats, tileBackground, TopBar, useLongPress, toolTint, WinConditions } from '../components/common';
import { describeTile } from '../../content/describe';
import { EnemyPatternPreview, EnemyTileTotals } from '../components/EnemyPattern';
import { FightModifiers } from '../components/FightModifiers';
import { useUiScale } from '../scale';

export function BattlePrepScreen() {
  const run = useStore((s) => s.run);
  const quick = useStore((s) => s.quick);
  const startBattle = useStore((s) => s.startBattle);
  const s = useUiScale();
  const player = quick?.player ?? run!.player;
  const enemyId = quick?.enemyId ?? run!.prep!.enemyId;
  const boss = run?.prep?.source === 'boss';
  const size = Math.min(content.config.loadoutSize, player.tools.length);
  const [loadout, setLoadout] = useState<string[]>(() => suggestedLoadout(player, quick?.lastLoadout ?? run?.lastLoadout, size));
  const [info, setInfo] = useState<ToolInstance | null>(null);
  const enemy = content.enemies[enemyId];
  const modifiers = quick ? quick.modifiers : run?.prep?.modifiers;
  const options = junkOptions(content, modifiers);
  const junkSize = junkCount(content, options, modifiers);
  // With no more options than slots, all are taken and the choice is locked.
  const junkLocked = options.length <= junkSize;
  const [junk, setJunk] = useState<string[]>(() => suggestedJunk(options, quick?.lastJunk ?? run?.lastJunk, content, modifiers));

  const toggle = (uid: string) => {
    if (loadout.includes(uid)) setLoadout(loadout.filter((u) => u !== uid));
    else if (loadout.length < size) setLoadout([...loadout, uid]);
  };
  const toggleJunk = (id: string) => {
    if (junkLocked) return;
    if (junk.includes(id)) setJunk(junk.filter((j) => j !== id));
    else if (junk.length < junkSize) setJunk([...junk, id]);
  };
  // Keep the options' order, whatever order they were tapped in.
  const chosenJunk = options.filter((j) => junk.includes(j));

  return (
    <div className="screen">
      <TopBar>
        {!quick && <PlayerStats />}
        <span className="spacer" />
        {!quick && <AbilityBar />}
      </TopBar>
      <div className="prep-body">
        <div className="panel prep-enemy">
          <div className="banner">{boss ? 'The final battle' : enemy.tier === 'elite' ? 'A dangerous foe!' : 'Enemy Encounter!'}</div>
          <div className="row">
            <Asset path={enemy.portrait} alt={enemy.name} size={Math.round(56 * s)} color="#5a2a2a" />
            <h2 style={{ margin: 0 }}>{enemy.name}</h2>
          </div>
          <WinConditions enemyId={enemyId} />
          <EnemyPatternPreview enemyId={enemyId} cell={Math.round(9 * s)} />
          <EnemyTileTotals enemyId={enemyId} size={Math.round(30 * s)} />
          <FightModifiers ids={modifiers} />
        </div>
        <div className="panel prep-col">
          <b className="prep-heading">Choose {size} tools ({loadout.length}/{size}). Hold one for details.</b>
          <div className="tool-grid">
            {player.tools.map((t) => (
              <ToolCard key={t.uid} tool={t} selected={loadout.includes(t.uid)} onTap={() => toggle(t.uid)} onLong={() => setInfo(t)} />
            ))}
          </div>
          <b className="prep-heading">
            Choose {junkSize} Junk ({chosenJunk.length}/{junkSize}).{' '}
            {junkLocked ? <span className="dim junk-locked">No other options.</span> : 'Hold one for details.'}
          </b>
          <div className="tool-grid junk-grid">
            {options.map((id) => (
              <JunkCard key={id} id={id} selected={chosenJunk.includes(id)} locked={junkLocked} onTap={() => toggleJunk(id)} />
            ))}
          </div>
        </div>
        <button className="btn primary big" disabled={loadout.length !== size || chosenJunk.length !== junkSize} onClick={() => startBattle(loadout, chosenJunk)}>FIGHT!</button>
      </div>
      {info && <ToolInfo tool={info} onClose={() => setInfo(null)} />}
    </div>
  );
}

export function ToolCard({ tool, selected, onTap, onLong }: { tool: ToolInstance; selected?: boolean; onTap: () => void; onLong: () => void }) {
  const def = content.tools[tool.toolId];
  const press = useLongPress(onTap, onLong);
  const s = useUiScale();
  return (
    <button className={`tool-card ${selected ? 'selected' : ''}`} style={{ background: toolTint(def.color) }} aria-pressed={!!selected} {...press}>
      <span className="lvl">Lv{tool.level}</span>
      <Asset path={def.icon} frame={def.frame} alt={def.name} size={Math.round(36 * s)} color="transparent" />
      <span>{def.name}</span>
      <span className="dim pillar">{PILLAR_NAME[tool.pillar]}</span>
      <span className="fruit-row">{tool.sockets.map((f, i) => (f ? <FruitIcon key={i} fruit={f} size={Math.round(14 * s)} /> : <i key={i} className="socket" />))}</span>
    </button>
  );
}

/** A junk option's tile: a junk id, or a blessing id (Mountainous: Stone). */
const junkRef = (id: string): TileRef => (content.junk[id] ? { kind: 'junk', id } : { kind: 'blessing', id });

function JunkCard({ id, selected, locked, onTap }: { id: string; selected: boolean; locked: boolean; onTap: () => void }) {
  const ref = junkRef(id);
  const def = ref.kind === 'junk' ? content.junk[id] : content.blessings[id];
  const press = useLongPress(onTap, () => openTile(ref));
  const s = useUiScale();
  return (
    <button className={`tool-card junk-card ${selected ? 'selected' : ''} ${locked ? 'locked' : ''}`} aria-pressed={selected} aria-disabled={locked || undefined}
      aria-label={`${def?.name ?? id}: hold for details`} {...press}>
      <span className="tile-icon" style={{ background: tileBackground(ref.kind, def?.color ?? '#555') }}>
        <Asset path={def?.icon} frame={def?.frame} alt={def?.name ?? id} size={Math.round(30 * s)} color="transparent" />
      </span>
      <span>{def?.name ?? id}</span>
    </button>
  );
}

export function ToolInfo({ tool, onClose }: { tool: ToolInstance; onClose: () => void }) {
  const def = content.tools[tool.toolId];
  const fruits = tool.sockets.filter((f): f is NonNullable<typeof f> => !!f);
  return (
    <Modal onClose={onClose}>
      <div className="row">
        <Asset path={def.icon} frame={def.frame} alt={def.name} size={56} color={def.color} />
        <div>
          <h2>{def.name} <span className="dim" style={{ fontSize: 15 }}>Lv {tool.level} · {PILLAR_NAME[tool.pillar]}{def.role && ` · ${ROLE_NAME[def.role]}`}</span></h2>
          <EffectText description={def.description} rows={describeTile({ kind: 'tool', id: tool.toolId, uid: tool.uid }, { instance: tool }).attrs} />
          {fruits.length > 0 && (
            <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
              {fruits.map((f, i) => <li key={i}><b>{content.fruits[f].name}</b> ({content.fruits[f].keyword}): {content.fruits[f].description}</li>)}
            </ul>
          )}
        </div>
      </div>
      <div className="actions"><button className="btn" onClick={onClose}>OK</button></div>
    </Modal>
  );
}
