// A fight's modifiers (content.fightModifiers): in full (name and description) on the prep info panel and the enemy
// popup, or just the names on the battle's enemy panel. Nothing is drawn when there are none.

import { content } from '../../content';

const defs = (ids: readonly string[] | undefined) => (ids ?? []).map((id) => content.fightModifiers[id]).filter((d) => !!d);

export function FightModifiers({ ids, compact }: { ids?: readonly string[]; compact?: boolean }) {
  const list = defs(ids);
  if (list.length === 0) return null;
  if (compact) {
    return (
      <div className="fight-mods compact" aria-label="Fight modifiers">
        {list.map((m) => <span key={m.id} className="fight-mod-name">{m.name}</span>)}
      </div>
    );
  }
  return (
    <div className="fight-mods" aria-label="Fight modifiers">
      {list.map((m) => (
        <div key={m.id} className="fight-mod">
          <b className="fight-mod-name">{m.name}</b> <span className="dim">{m.description}</span>
        </div>
      ))}
    </div>
  );
}
