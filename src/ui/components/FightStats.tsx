// A finished fight's totals on the result screens: turns, damage taken (and from what), Block, enemy tiles
// destroyed (and by what), and sets formed by each tool or junk.

import type { FightSummary, TileRef } from '../../engine/types';
import { TileIcon } from './common';

const TILE_KINDS = new Set(['tool', 'junk', 'enemy', 'blessing']);

/** One source: its tile icon (hold for details) or, for abilities and Shining, its name. */
function Source({ id, n, size }: { id: string; n: number; size: number }) {
  const [kind, ...rest] = id.split(':');
  const name = rest.join(':');
  return (
    <span className="fight-stat-source">
      {TILE_KINDS.has(kind) ? <TileIcon tile={{ kind, id: name } as TileRef} size={size} /> : <span className="fight-stat-name">{name}</span>}
      <span>× <b>{n}</b></span>
    </span>
  );
}

/** Sources, most first. */
function Sources({ rec, size }: { rec: Record<string, number>; size: number }) {
  const entries = Object.entries(rec).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return <div className="fight-stat-sources">{entries.map(([id, n]) => <Source key={id} id={id} n={n} size={size} />)}</div>;
}

const total = (rec: Record<string, number>) => Object.values(rec).reduce((a, n) => a + n, 0);

export function FightStats({ fight, iconSize = 24 }: { fight: FightSummary; iconSize?: number }) {
  return (
    <div className="panel fight-stats" aria-label="Fight summary">
      <div className="fight-stat"><span>Turns taken</span><b>{fight.turns}</b></div>
      <div className="fight-stat"><span>Damage taken</span><b>{fight.damageTaken}</b></div>
      <Sources rec={fight.hitBy} size={iconSize} />
      <div className="fight-stat"><span>Damage blocked</span><b>{fight.blocked}</b></div>
      <div className="fight-stat"><span>Enemy tiles destroyed</span><b>{total(fight.kills)}</b></div>
      <Sources rec={fight.kills} size={iconSize} />
      <div className="fight-stat"><span>Sets formed</span><b>{total(fight.sets)}</b></div>
      <Sources rec={fight.sets} size={iconSize} />
    </div>
  );
}
