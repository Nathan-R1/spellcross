// @vitest-environment jsdom
// UI smoke tests: render the real app and click through the main flows (menu → Traveller → map →
// toolbox → battle prep → battle → end turn, and the quick fight). No browser here, so layout and animation aren't checked.

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/ui/App';
import { closeTiles, openTile } from '../../src/ui/components/common';
import { useStore } from '../../src/state/store';
import { SAVE_KEY } from '../../src/state/persistence';

beforeAll(() => {
  // jsdom lacks these.
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Object.defineProperty(window.SVGElement.prototype, 'getTotalLength', { value: () => 100, configurable: true });
  Object.defineProperty(window.SVGElement.prototype, 'getPointAtLength', { value: () => ({ x: 0, y: 0 }), configurable: true });
});

beforeEach(() => {
  localStorage.clear();
  useStore.setState({ run: null, quick: null, hasSave: false, toolboxOpen: false, playback: { queue: [], view: null, current: null, log: '' }, selection: null, debug: false });
});
afterEach(() => { cleanup(); act(() => closeTiles()); });

const tap = (el: Element) => {
  fireEvent.pointerDown(el);
  fireEvent.pointerUp(el);
  fireEvent.click(el);
};

const toPrep = () => {
  act(() => useStore.getState().newRun(42));
  act(() => useStore.getState().chooseOption(0));
  act(() => useStore.getState().debugBattle('harder_choices'));
};

describe('UI smoke', () => {
  it('menu → Traveller → map', async () => {
    render(<App />);
    expect(screen.getByText('Spellcross')).toBeTruthy();
    tap(screen.getByText('Begin your journey'));
    await waitFor(() => screen.getByText('A Fellow Pilgrim'));
    const option = screen.getAllByRole('button').find((b) => b.className.includes('option'))!;
    fireEvent.click(option);
    await waitFor(() => screen.getByText('Legend'));
    expect(screen.getByLabelText('World map')).toBeTruthy();
    expect(localStorage.getItem(SAVE_KEY)).toContain('"screen":"map"');
  });

  it('the toolbox lists the seven starting tools', async () => {
    act(() => useStore.getState().newRun(42));
    act(() => useStore.getState().chooseOption(0));
    render(<App />);
    fireEvent.click(screen.getByText('Toolbox'));
    for (const name of ['Anoint', 'Prayer', 'Thanksgiving', 'The Word', 'Prophecy', 'Worship', 'Preaching']) await waitFor(() => screen.getAllByText(name));
    fireEvent.click(screen.getByLabelText('Close toolbox'));
    await waitFor(() => expect(useStore.getState().toolboxOpen).toBe(false));
  });

  it('battle prep → choose 3 tools → battle: 8×8 board, enemy panel, end turn plays the enemy turn', async () => {
    toPrep();
    render(<App />);
    expect(screen.getByText('Harder Choices')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Coming next and starting board: 32 enemy tiles' })).toBeTruthy();
    // The enemy panel lists every enemy tile it uses, with its total.
    expect([...document.querySelectorAll('.prep-enemy .enemy-tile-count')].map((e) => e.textContent)).toEqual(['× 32']);
    expect(screen.getByLabelText('Worry: hold for details')).toBeTruthy();
    const fight = screen.getByText('FIGHT!') as HTMLButtonElement;
    expect(fight.disabled).toBe(false); // the first three tools are preselected
    fireEvent.click(fight);
    await waitFor(() => screen.getByText('End Turn 1'));
    expect(screen.getAllByRole('gridcell')).toHaveLength(64);
    expect(screen.getAllByLabelText(/^Worry/)).toHaveLength(32);
    expect(screen.getByLabelText('Harder Choices: hold for details')).toBeTruthy();
    // Block → Momentum: both chips show at 0, side by side, with the arrow between them.
    const flow = document.querySelector('.block-flow')!;
    expect(flow.querySelector('.s-block')?.getAttribute('aria-label')).toBe('Block 0: hold for details');
    expect(flow.querySelector('.flow-arrow')?.textContent).toBe('→');
    expect(flow.querySelector('.s-momentum')?.getAttribute('aria-label')).toBe('Momentum 0: hold for details');
    fireEvent.click(screen.getByText('End Turn 1'));
    // The enemy turn ran: either your next turn started, or a set formed during it and is waiting for a placement.
    await waitFor(() => { const b = useStore.getState().run!.battle!; expect(b.round === 2 || b.phase === 'placing').toBe(true); });
    await waitFor(() => expect(useStore.getState().playback.queue).toHaveLength(0), { timeout: 45000 });
    if (useStore.getState().run!.battle!.round === 2) expect(screen.getByText('End Turn 2')).toBeTruthy();
    expect(useStore.getState().run!.player.hp).toBe(20); // run Courage updates only when the battle ends
  }, 60000);

  it('battle prep: tapping a selected tool deselects it and FIGHT needs 3', async () => {
    toPrep();
    render(<App />);
    const prayer = screen.getByText('Prayer').closest('button')!;
    expect(prayer.getAttribute('aria-pressed')).toBe('true');
    tap(prayer);
    await waitFor(() => expect((screen.getByText('FIGHT!') as HTMLButtonElement).disabled).toBe(true));
    tap(screen.getByText('Prophecy').closest('button')!);
    await waitFor(() => expect((screen.getByText('FIGHT!') as HTMLButtonElement).disabled).toBe(false));
  });

  it('battle prep: Choose 2 Junk shows Time and Space, locked, and FIGHT passes them', async () => {
    toPrep();
    render(<App />);
    const heading = [...document.querySelectorAll('.prep-heading')].map((e) => e.textContent).find((t) => t?.startsWith('Choose 2 Junk'));
    expect(heading).toBe('Choose 2 Junk (2/2). No other options.');
    const cards = [...document.querySelectorAll('.junk-card')] as HTMLButtonElement[];
    expect(cards.map((b) => b.textContent)).toEqual(['Time', 'Space']);
    for (const b of cards) expect(b.getAttribute('aria-pressed')).toBe('true');
    tap(cards[0]); // locked: tapping does nothing
    await waitFor(() => expect(cards[0].getAttribute('aria-pressed')).toBe('true'));
    expect(document.querySelector('.prep-enemy .fight-mods')).toBeNull();
    fireEvent.click(screen.getByText('FIGHT!'));
    await waitFor(() => screen.getByText('End Turn 1'));
    expect(useStore.getState().run!.lastJunk).toEqual(['time', 'space']);
  });

  it('battle prep with a fight modifier: shown on the info panel, and Mountainous junk is Space and Stone', async () => {
    act(() => useStore.getState().newRun(42));
    act(() => useStore.getState().chooseOption(0));
    act(() => useStore.getState().debugBattle('harder_choices', ['mountainous', 'windy']));
    render(<App />);
    const mods = document.querySelector('.prep-enemy .fight-mods')!;
    expect(mods.textContent).toContain('Mountainous');
    // Each modifier's icon comes before its name.
    expect([...mods.querySelectorAll('.fight-mod')].map((m) => m.firstElementChild?.getAttribute('src'))).toEqual(['/assets/modifiers/mountainous.svg', '/assets/modifiers/windy.svg']);
    expect(mods.textContent).toContain('Stone replaces Time in the junk options.');
    expect(mods.textContent).toContain('Windy');
    expect([...document.querySelectorAll('.junk-card')].map((b) => b.textContent)).toEqual(['Stone', 'Space']);
    fireEvent.click(screen.getByText('FIGHT!'));
    await waitFor(() => screen.getByText('End Turn 1'));
    expect(useStore.getState().run!.lastJunk).toEqual(['stone', 'space']);
    // The battle shows its modifiers' names on the enemy panel (set here in case the engine doesn't copy them yet).
    act(() => { const r = useStore.getState().run!; useStore.setState({ run: { ...r, battle: { ...r.battle!, modifiers: ['mountainous', 'windy'] } } }); });
    // Compact: icons instead of names, each labelled with its name.
    await waitFor(() => expect([...document.querySelectorAll('.enemy-panel .fight-mod-compact')].map((e) => e.getAttribute('aria-label'))).toEqual(['Mountainous', 'Windy']));
    expect(document.querySelector('.enemy-panel .fight-mods.compact')?.textContent).toBe('');
    expect(document.querySelectorAll('.enemy-panel .fight-mod-compact img')).toHaveLength(2);
  });

  it('the world map writes road modifiers beside their roads', async () => {
    act(() => useStore.getState().newRun(42));
    act(() => useStore.getState().chooseOption(0));
    render(<App />);
    const labels = [...document.querySelectorAll('text.road-mods')];
    const withMods = useStore.getState().run!.map.roads.filter((r) => r.modifiers);
    expect(labels).toHaveLength(withMods.length);
    expect(labels.length).toBeGreaterThan(0);
    // An icon before every modifier name.
    expect(document.querySelectorAll('image.road-mod-icon')).toHaveLength(withMods.reduce((n, r) => n + r.modifiers!.length, 0));
  });

  it('battle prep preselects the tools used last battle', async () => {
    toPrep();
    act(() => useStore.getState().apply((r) => ({ ...r, lastLoadout: ['t3', 't4', 't5'] })));
    render(<App />);
    const selected = screen.getAllByRole('button').filter((b) => b.className.includes('tool-card') && b.className.includes('selected')).map((b) => b.textContent);
    expect(selected.join(' ')).toMatch(/Thanksgiving.*The Word.*Prophecy/);
  });

  it('quick fight: Fight → pick an enemy → choose tools → battle, without touching the run save', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('⚔ Fight'));
    await waitFor(() => screen.getByText('Choose an enemy'));
    fireEvent.click(screen.getByText('Harder Choices'));
    await waitFor(() => screen.getByText('FIGHT!'));
    fireEvent.click(screen.getByText('FIGHT!'));
    await waitFor(() => screen.getByText(/^End Turn \d+$/));
    expect(useStore.getState().quick?.battle).toBeTruthy();
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  });

  it('quick fight: pick any number of modifiers under the enemies; they are active for the fight', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('⚔ Fight'));
    await waitFor(() => screen.getByText('Choose an enemy'));
    const pick = (name: string) => screen.getAllByRole('button').find((b) => b.className.includes('modifier-pick') && b.textContent?.startsWith(name))!;
    fireEvent.click(pick('Mountainous'));
    fireEvent.click(pick('Relentless'));
    fireEvent.click(pick('Windy'));
    fireEvent.click(pick('Windy')); // tapping again turns it off
    await waitFor(() => expect(pick('Mountainous').getAttribute('aria-pressed')).toBe('true'));
    expect(pick('Windy').getAttribute('aria-pressed')).toBe('false');
    expect(useStore.getState().quick?.modifiers).toEqual(['mountainous', 'relentless']);
    fireEvent.click(screen.getByText('Harder Choices'));
    await waitFor(() => screen.getByText('FIGHT!'));
    // Prep: Mountainous junk, and the modifiers on the info panel.
    expect(screen.getByLabelText('Stone: hold for details')).toBeTruthy();
    expect(screen.queryByLabelText('Time: hold for details')).toBeNull();
    expect(document.querySelector('.prep-enemy .fight-mods')?.textContent).toMatch(/Mountainous.*Relentless/);
    fireEvent.click(screen.getByText('FIGHT!'));
    await waitFor(() => screen.getByText(/^End Turn \d+$/));
    const b = useStore.getState().quick!.battle!;
    expect(b.modifiers).toEqual(['mountainous', 'relentless']);
    expect(b.pool.filter((e) => e.kind !== 'tool').map((e) => e.id)).toEqual(['stone', 'space']);
    expect(b.board.cells.filter((t) => t?.kind === 'enemy').every((t) => t!.mods?.includes('unhealthy'))).toBe(true);
  });

  it('the quick fight result shows the fight summary', async () => {
    const fight = { enemyId: 'harder_choices', outcome: 'victory' as const, turns: 6, damageTaken: 3, blocked: 4,
      hitBy: { 'enemy:worry': 3 }, kills: { 'tool:prayer': 20, 'ability:Abstain': 1 }, sets: { 'tool:prayer': 5, 'junk:time': 2 } };
    act(() => useStore.setState({ quick: { screen: 'result', player: useStore.getState().quick?.player ?? ({} as never), enemyId: 'harder_choices', battle: null, seed: 1,
      result: { outcome: 'victory', gold: 10, fruit: null, fight } } }));
    render(<App />);
    const panel = screen.getByLabelText('Fight summary');
    const rows = [...panel.querySelectorAll('.fight-stat')].map((e) => e.textContent);
    expect(rows).toEqual(['Turns taken6', 'Damage taken3', 'Damage blocked4', 'Enemy tiles destroyed21', 'Sets formed7']);
    expect(panel.querySelector('[aria-label="Worry: hold for details"]')).toBeTruthy();
    expect(panel.querySelector('[aria-label="Prayer: hold for details"]')).toBeTruthy();
    expect(panel.querySelector('[aria-label="Time: hold for details"]')).toBeTruthy();
    expect(panel.textContent).toContain('Abstain');
  });

  it('a Prayer set asks where to deal damage: tap a tile, then Continue', async () => {
    toPrep();
    act(() => useStore.getState().startBattle(['t1', 't2', 't3'], ['time', 'space']));
    // Rig the bottom row so swapping columns 2 and 3 makes a Prayer set.
    act(() => {
      const r = useStore.getState().run!;
      const b = structuredClone(r.battle!);
      const mk = (kind: 'tool' | 'junk', id: string) => ({ uid: b.nextUid++, kind, id, hp: 1, maxHp: 1 });
      b.board.cells[56] = mk('tool', 't2'); b.board.cells[57] = mk('tool', 't2'); b.board.cells[58] = mk('junk', 'space'); b.board.cells[59] = mk('tool', 't2');
      useStore.setState({ run: { ...r, battle: b } });
    });
    render(<App />);
    act(() => { useStore.getState().selectTile({ x: 2, y: 7 }); useStore.getState().selectTile({ x: 3, y: 7 }); });
    await waitFor(() => expect(document.querySelector('.instruction')?.textContent).toMatch(/Prayer: Targets: Choose shape \(3 tiles\) · Dmg: 3Tap the board/), { timeout: 8000 });
    tap(screen.getAllByRole('gridcell')[0]);
    await waitFor(() => screen.getByText('Continue'));
    // Centred on the corner, the line of 3 hangs one tile off the board: 2 tiles are aimed at.
    expect(document.querySelectorAll('.tile.aimed')).toHaveLength(2);
    // A line of 3: two rings of selector cells around the 8×8 board ((8 + 4)² − 64 = 80), and the off-board tile is marked.
    expect(screen.getAllByLabelText(/^Aim off the board/)).toHaveLength(80);
    expect(document.querySelectorAll('.aim-selector.ghost')).toHaveLength(1);
    // Centring it one tile left of the board's corner hits only the corner tile; the other two are off the board.
    fireEvent.click(screen.getByLabelText('Aim off the board, row 1 col 0'));
    await waitFor(() => expect(document.querySelectorAll('.tile.aimed')).toHaveLength(1));
    expect(document.querySelectorAll('.aim-selector.ghost')).toHaveLength(2);
    // Two left of it the line would miss the board entirely, so that tap is ignored.
    fireEvent.click(screen.getByLabelText('Aim off the board, row 1 col -1'));
    expect(document.querySelectorAll('.tile.aimed')).toHaveLength(1);
    tap(screen.getAllByRole('gridcell')[0]); // tapping a chosen tile unselects it
    await waitFor(() => expect(document.querySelectorAll('.tile.aimed')).toHaveLength(0));
    tap(screen.getAllByRole('gridcell')[0]);
    await waitFor(() => screen.getByText('Continue'));
    const before = useStore.getState().run!.battle!.nextUid;
    fireEvent.click(screen.getByText('Continue'));
    // The shape was applied: tiles broke and the board refilled (a new set may now be waiting to be placed).
    await waitFor(() => expect(useStore.getState().run!.battle!.nextUid).toBeGreaterThan(before));
    // Placed: the selector cells are gone (unless another set is already waiting to be placed).
    if (useStore.getState().run!.battle!.phase === 'player') await waitFor(() => expect(screen.queryAllByLabelText(/^Aim off the board/)).toHaveLength(0));
  }, 20000);

  it('a Tolerance set asks for a Tool in the instruction panel; the middle tile becomes it', async () => {
    toPrep();
    act(() => useStore.getState().startBattle(['t1', 't2', 't3'], ['time', 'space']));
    // Rig the bottom row so swapping columns 2 and 3 makes a Tolerance set (middle: column 1).
    act(() => {
      const r = useStore.getState().run!;
      const b = structuredClone(r.battle!);
      const mk = (id: string) => ({ uid: b.nextUid++, kind: 'junk' as const, id, hp: 1, maxHp: 1 });
      b.board.cells[56] = mk('tolerance'); b.board.cells[57] = mk('tolerance'); b.board.cells[58] = mk('space'); b.board.cells[59] = mk('tolerance');
      useStore.setState({ run: { ...r, battle: b } });
    });
    render(<App />);
    act(() => { useStore.getState().selectTile({ x: 2, y: 7 }); useStore.getState().selectTile({ x: 3, y: 7 }); });
    await waitFor(() => expect(document.querySelector('.instruction')?.textContent).toMatch(/Tolerance: choose a Tool/), { timeout: 8000 });
    const waiting = useStore.getState().run!.battle!.pending[0].becomes![0];
    expect(useStore.getState().run!.battle!.board.cells[57]?.uid).toBe(waiting);
    // The battle's tools, one button each.
    expect(document.querySelectorAll('.tool-choice-btn')).toHaveLength(3);
    // The waiting tile is marked on the board (lasting, not just a flash): an outline and a "?".
    const marked = [...document.querySelectorAll('.tile.choosing')];
    expect(marked).toHaveLength(1);
    expect(marked[0].getAttribute('aria-label')).toMatch(/row 8 col 2, waiting for your choice of tool/);
    expect(marked[0].querySelector('.choose-mark')?.textContent).toBe('?');
    // Pointing at a tool previews it on the waiting tile; leaving clears it.
    fireEvent.pointerEnter(screen.getByLabelText('Choose Prayer'));
    await waitFor(() => expect(document.querySelector('.tile.choosing .choose-ghost [aria-label="Prayer"]')).toBeTruthy());
    fireEvent.pointerLeave(screen.getByLabelText('Choose Prayer'));
    await waitFor(() => expect(document.querySelector('.tile.choosing .choose-ghost')).toBeNull());
    fireEvent.click(screen.getByLabelText('Choose Prayer'));
    await waitFor(() => expect(useStore.getState().run!.battle!.pending.some((p) => p.target.type === 'chooseTool')).toBe(false));
    expect(useStore.getState().run!.battle!.board.cells.some((t) => t?.uid === waiting)).toBe(false);
  }, 20000);

  it('quick fight with Repetitive: 3 junk options for 2 slots, a real choice', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('⚔ Fight'));
    await waitFor(() => screen.getByText('Choose an enemy'));
    fireEvent.click(screen.getAllByRole('button').find((b) => b.className.includes('modifier-pick') && b.textContent?.startsWith('Repetitive'))!);
    fireEvent.click(screen.getByText('Harder Choices'));
    await waitFor(() => screen.getByText('FIGHT!'));
    const card = (name: string) => screen.getByLabelText(`${name}: hold for details`);
    expect(document.querySelector('.junk-locked')).toBeNull();
    // Time and Space start chosen; Tolerance can't be added until one is let go.
    expect(card('Tolerance').getAttribute('aria-pressed')).toBe('false');
    tap(card('Tolerance'));
    expect(card('Tolerance').getAttribute('aria-pressed')).toBe('false');
    tap(card('Time'));
    await waitFor(() => expect((screen.getByText('FIGHT!') as HTMLButtonElement).disabled).toBe(true));
    tap(card('Tolerance'));
    await waitFor(() => expect(card('Tolerance').getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(screen.getByText('FIGHT!'));
    await waitFor(() => screen.getByText(/^End Turn \d+$/));
    expect(useStore.getState().quick!.battle!.pool.filter((e) => e.kind !== 'tool').map((e) => e.id)).toEqual(['space', 'tolerance']);
  });

  it('tile popups: follow an On destroy icon to its tile and back, as deep as you like', async () => {
    toPrep();
    render(<App />);
    const title = () => document.querySelector('.tile-popup h2')?.textContent ?? '';
    act(() => openTile({ kind: 'tool', id: 'word' }));
    await waitFor(() => expect(title()).toMatch(/^The Word/));
    expect(document.querySelector('.tile-popup')?.textContent).toMatch(/Set formed:\s*Attack\s*Targets: Choose anywhere \(1 tile per tile in the set\)\s*Dmg: 1\s*On destroy: Create/);
    tap(screen.getByLabelText('Stone: hold for details'));
    await waitFor(() => expect(title()).toMatch(/^Stone/));
    expect(document.querySelector('.tile-popup')?.textContent).not.toMatch(/On destroy/);
    expect(document.querySelector('.tile-popup')?.textContent).toMatch(/Never forms sets\. Only damage clears it\./);
    fireEvent.click(screen.getByText('Back'));
    await waitFor(() => expect(title()).toMatch(/^The Word/));
    expect(screen.queryByText('Back')).toBeNull();
    // Prayer creates nothing, so its popup has no On destroy row.
    act(() => openTile({ kind: 'tool', id: 'prayer' }));
    await waitFor(() => expect(title()).toMatch(/^Prayer/));
    expect(document.querySelector('.tile-popup')?.textContent).not.toMatch(/On destroy/);
    // Enemy tiles: Speed in the header, then Each step / On activate / At bottom. Depression's On activate links to itself.
    act(() => openTile({ kind: 'enemy', id: 'depression' }));
    await waitFor(() => expect(title()).toMatch(/^Depression/));
    expect(document.querySelector('.tile-popup')?.textContent).toMatch(/HP 2\/2 · Speed: 0.*On activate:\s*Attack\s*Targets: 1 random adjacent tool, junk or blessing\s*Dmg: 1\s*On destroy: Create\s*At bottom:\s*Attack\s*Targets: You\s*Dmg: 1/);
    expect(document.querySelector('.tile-popup')?.textContent).not.toMatch(/Each step|Move:/);
    tap(screen.getByLabelText('Depression: hold for details'));
    await waitFor(() => expect(screen.getAllByText('Back')).toHaveLength(1));
    expect(title()).toMatch(/^Depression/);
    fireEvent.click(screen.getByText('OK'));
    await waitFor(() => expect(document.querySelector('.tile-popup')).toBeNull());
  });

  it('continue run restores a mid-battle save', async () => {
    toPrep();
    act(() => useStore.getState().startBattle(['t1', 't2', 't3'], ['time', 'space']));
    useStore.setState({ run: null });
    act(() => useStore.getState().continueRun());
    render(<App />);
    await waitFor(() => screen.getByText(/^End Turn \d+$/));
    expect(screen.getAllByRole('gridcell')).toHaveLength(64);
  });

  it('abandon run clears the save', async () => {
    act(() => useStore.getState().newRun(1));
    act(() => useStore.getState().toTitle());
    render(<App />);
    tap(screen.getByText('Abandon run'));
    await waitFor(() => screen.getByText('Abandon this run?'));
    fireEvent.click(screen.getByText('Abandon'));
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
  });
});
