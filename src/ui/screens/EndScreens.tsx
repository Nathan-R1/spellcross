import { content } from '../../content';
import { ModifierIcon } from '../components/FightModifiers';
import { useStore } from '../../state/store';
import { Asset, FruitIcon } from '../components/common';
import { EnemyPatternPreview } from '../components/EnemyPattern';
import { FightStats } from '../components/FightStats';
import { useUiScale } from '../scale';

export function ResultScreen() {
  const run = useStore((s) => s.run)!;
  const continueResult = useStore((s) => s.continueResult);
  const s = useUiScale();
  const r = run.result!;
  return (
    <div className="screen">
      <div className="centered">
        <h1 className="title">Victory!</h1>
        <div className="panel" style={{ padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="reward">+{r.gold} Talents</div>
          {r.fruit && <div className="reward"><FruitIcon fruit={r.fruit} /> {content.fruits[r.fruit].name} fruit</div>}
          <div className="dim">Courage {run.player.hp}/{run.player.maxHp}</div>
        </div>
        {run.lastFight && <FightStats fight={run.lastFight} iconSize={Math.round(24 * s)} />}
        <button className="btn primary big" onClick={continueResult}>{r.boss ? 'Finish the journey' : 'Continue'}</button>
      </div>
    </div>
  );
}

export function EndScreen() {
  const run = useStore((s) => s.run)!;
  const toTitle = useStore((s) => s.toTitle);
  const won = run.screen === 'victory';
  const s = useUiScale();
  return (
    <div className="screen">
      <div className="centered">
        <h1 className="title">{won ? 'Journey complete' : 'Your journey ends'}</h1>
        <div className="dim">{run.endMessage}</div>
        {!won && run.lastFight && <FightStats fight={run.lastFight} iconSize={Math.round(24 * s)} />}
        <button className="btn primary big" onClick={toTitle}>Return to title</button>
      </div>
    </div>
  );
}

/** Quick fight result: back to the main menu. Rewards are shown but not kept. */
export function QuickResultScreen() {
  const quick = useStore((s) => s.quick)!;
  const toTitle = useStore((s) => s.toTitle);
  const r = quick.result!;
  const s = useUiScale();
  return (
    <div className="screen">
      <div className="centered">
        <h1 className="title">{r.outcome === 'victory' ? 'Victory!' : 'Defeated'}</h1>
        <div className="dim">{content.enemies[quick.enemyId!].name}</div>
        {r.outcome === 'victory' && (
          <div className="panel" style={{ padding: '12px 20px' }}>
            <div className="reward">+{r.gold} Talents</div>
            {r.fruit && <div className="reward"><FruitIcon fruit={r.fruit} /> {content.fruits[r.fruit].name} fruit</div>}
            <div className="dim" style={{ fontSize: 12 }}>(quick fight: rewards aren't kept)</div>
          </div>
        )}
        {r.fight && <FightStats fight={r.fight} iconSize={Math.round(24 * s)} />}
        <button className="btn primary big" onClick={toTitle}>Main menu</button>
      </div>
    </div>
  );
}

/** Quick fight: pick the enemy (combat § 9), and any fight modifiers to fight it with. */
export function EnemyPickerScreen() {
  const { quickPick, quickToggleModifier, toTitle } = useStore.getState();
  const active = useStore((st) => st.quick?.modifiers) ?? [];
  const s = useUiScale();
  return (
    <div className="screen">
      <div className="topbar"><button className="btn icon" onClick={toTitle} aria-label="Back">←</button><span className="title topbar-title">Fight</span></div>
      <div className="enemy-picker">
        <div className="dim enemy-picker-title">Choose an enemy</div>
        <div className="enemy-picker-grid">
          {Object.values(content.enemies).map((e) => (
            <button key={e.id} className="btn enemy-pick" onClick={() => quickPick(e.id)}>
              <Asset path={e.portrait} alt={e.name} size={Math.round(72 * s)} color="#5a2a2a" />
              <span style={{ textAlign: 'left' }}><b className="enemy-pick-name">{e.name}</b><EnemyPatternPreview enemyId={e.id} cell={Math.round(7 * s)} /></span>
            </button>
          ))}
        </div>
        <div className="dim enemy-picker-title">Modifiers <span className="modifier-pick-hint">(any number; active for the fight you pick)</span></div>
        <div className="modifier-picker-grid">
          {Object.values(content.fightModifiers).map((m) => (
            <button key={m.id} className={`btn modifier-pick ${active.includes(m.id) ? 'selected' : ''}`} aria-pressed={active.includes(m.id)}
              onClick={() => quickToggleModifier(m.id)}>
              <span className="modifier-pick-name"><ModifierIcon mod={m} size={Math.round(20 * s)} /><b className="fight-mod-name">{m.name}</b></span>
              <span className="dim">{m.description}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
