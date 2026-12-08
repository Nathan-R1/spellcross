// A fight's modifiers (content.fightModifiers): in full (icon, name and description) on the prep info panel and the
// enemy popup, or as icons alone on the battle's enemy panel (each with its name as its label and tooltip). Nothing is
// drawn when there are none.

import { content } from '../../content';
import type { FightModifierDef } from '../../engine/types';
import { useUiScale } from '../scale';
import { Asset } from './common';

const defs = (ids: readonly string[] | undefined) => (ids ?? []).map((id) => content.fightModifiers[id]).filter((d) => !!d);

/** A fight modifier's small icon. */
export function ModifierIcon({ mod, size }: { mod: FightModifierDef; size: number }) {
  return <Asset path={mod.icon} alt={mod.name} size={size} color="transparent" className="fight-mod-icon" />;
}

export function FightModifiers({ ids, compact }: { ids?: readonly string[]; compact?: boolean }) {
  const s = useUiScale();
  const list = defs(ids);
  if (list.length === 0) return null;
  if (compact) {
    return (
      <div className="fight-mods compact" aria-label="Fight modifiers">
        {list.map((m) => (
          <span key={m.id} className="fight-mod-compact" title={m.name} aria-label={m.name} role="img">
            <ModifierIcon mod={m} size={Math.round(20 * s)} />
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="fight-mods" aria-label="Fight modifiers">
      {list.map((m) => (
        <div key={m.id} className="fight-mod">
          <ModifierIcon mod={m} size={Math.round(18 * s)} /> <b className="fight-mod-name">{m.name}</b> <span className="dim">{m.description}</span>
        </div>
      ))}
    </div>
  );
}
