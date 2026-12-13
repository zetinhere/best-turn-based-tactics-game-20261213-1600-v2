// panels.js — HUD, order cards, previews and overlay screens (DOM).
// The board is canvas; everything readable at a glance lives here so text
// stays crisp in screenshots. Buttons carry data-action for main.js.

import { RIGS, HOSTILES } from './config.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function headerHtml(game, muted) {
  const m = game.mission;
  const extra = m.kind === 'hold' ? ` · UPLINK ${game.charges}/3` : '';
  return `
  <div class="brand">IRON&nbsp;CONVOY</div>
  <div class="mission-title">${esc(m.title)}</div>
  <div class="objective">${esc(m.objectiveShort)}${extra}</div>
  <div class="round-badge">ROUND ${game.round}</div>
  <div class="phase-badge ${game.phase}">${game.phase === 'plan' ? 'PLAN — queue orders' : game.phase === 'execute' ? 'EXECUTING…' : 'MISSION OVER'}</div>
  <button class="icon-btn" data-action="help" title="Help (H)">?</button>
  <button class="icon-btn" data-action="mute" title="Sound (M)">${muted ? '🔇' : '🔊'}</button>`;
}

// Resolution order strip: who acts first when plans execute.
export function orderStripHtml(order, activeId) {
  const chips = order.map((u) => {
    const cls = u.side === 'player' ? 'rig' : 'foe';
    const active = u.id === activeId ? ' active' : '';
    const dead = u.alive ? '' : ' dead';
    return `<span class="chip ${cls}${active}${dead}" title="${esc(u.name)} speed ${u.speed}">${esc(u.name)}<b>${u.speed}</b></span>`;
  }).join('<span class="chip-arrow">›</span>');
  return `<div class="strip-label">RESOLUTION ORDER (speed)</div><div class="strip">${chips}</div>`;
}

export function rigCardHtml(unit, order, selected, threatened) {
  const spec = RIGS[unit.kind];
  const orderText = !unit.alive ? 'WRECKED — towed back after the mission'
    : unit.shutdown ? 'SHUT DOWN — venting this round'
    : orderSummary(unit, order);
  const warn = threatened && unit.alive
    ? '<span class="warn">⚠ ENDS IN TELEGRAPH</span>' : '';
  const heatPips = Array.from({ length: unit.heatCap }, (_, i) =>
    `<i class="${i < unit.heat ? 'hot' : ''}"></i>`).join('');
  return `
  <button class="rig-card ${selected ? 'selected' : ''} ${unit.alive ? '' : 'dead'}"
          data-action="select" data-id="${unit.id}" style="--rig:${unit.color}">
    <span class="rig-head"><b>${esc(unit.name)}</b><span>${esc(spec.role)}</span>
      <span class="rig-hp">${unit.hp}/${unit.maxHp} hull${unit.shield ? ' +' + unit.shield + ' shield' : ''}</span></span>
    <span class="rig-order">${esc(orderText)} ${warn}</span>
    <span class="heat-row">HEAT ${heatPips}<span class="heat-num">${unit.heat}/${unit.heatCap}</span></span>
  </button>`;
}

export function orderSummary(unit, order) {
  if (!order) return 'No order — click rig, click a blue dot to move';
  const move = order.dest && (order.dest.x !== unit.x || order.dest.y !== unit.y)
    ? `Move → (${order.dest.x + 1},${order.dest.y + 1})` : 'Hold position';
  const act = {
    wait: 'wait', brace: 'BRACE (half dmg, −3 heat)', vent: 'VENT (−5 heat)',
    fire: 'FIRE ' + (order.targetName || '— pick a target'),
    ability: RIGS[unit.kind].ability.toUpperCase() + (order.targetName ? ' → ' + order.targetName : ''),
  }[order.action || 'wait'];
  return move + ' · ' + act;
}

export function actionBarHtml(unit, mode) {
  if (!unit || !unit.alive) return '';
  const spec = RIGS[unit.kind];
  const btn = (action, label, sub) =>
    `<button class="act-btn ${mode === action ? 'on' : ''}" data-action="mode" data-mode="${action}">
       <b>${label}</b><span>${sub}</span></button>`;
  return `<div class="action-bar">
    ${btn('move', 'MOVE', 'blue dots · ' + unit.move + ' tiles')}
    ${btn('fire', 'FIRE', spec.gun + ' · rng ' + unit.range + ' · ' + unit.dmg + ' dmg · +2 heat')}
    ${btn('ability', spec.ability.toUpperCase(), '+3 heat')}
    ${btn('brace', 'BRACE', 'half dmg · −3 heat')}
    ${btn('vent', 'VENT', '−5 heat')}
  </div>
  <div class="ability-text">${esc(spec.abilityText)}</div>`;
}

export function previewHtml(preview) {
  if (!preview) {
    return `<div class="preview empty">Select a rig, set its move, then FIRE / ability and click a target.
      Red marks = where hostiles WILL strike. Step off them.</div>`;
  }
  const lines = preview.lines.map((l) => `<div class="pv-line ${l.cls || ''}">${esc(l.text)}</div>`).join('');
  return `<div class="preview"><div class="pv-title">${esc(preview.title)}</div>${lines}</div>`;
}

export function logHtml(lines) {
  const items = lines.slice(-5).map((l) => `<div>${esc(l)}</div>`).join('');
  return `<div class="log">${items || '<div>Queue orders for all four rigs, then EXECUTE.</div>'}</div>`;
}

export function titleHtml() {
  return `<div class="overlay">
    <div class="title-card">
      <div class="game-title">IRON CONVOY</div>
      <div class="game-sub">Simultaneous-planning mech tactics</div>
      <p class="title-how">Hostiles <b class="red">telegraph</b> exactly where they will strike.
      You queue one order for <b>each of your four rigs</b> — move, fire, ability, brace, vent —
      then hit <b>EXECUTE</b> and everyone resolves in <b>speed order</b>.</p>
      <div class="title-rules">
        <span>⬢ <b>Armor arcs</b> — front ×0.55, side ×1, <b>rear ×1.6</b>. Facing wedges show the front.</span>
        <span>⬢ <b>Heat</b> — firing heats rigs; over the cap = shutdown next round. Brace/vent/coolant cool.</span>
        <span>⬢ <b>Telegraphs strike tiles</b>, not units — bait mortar crosses into their own lines.</span>
        <span>⬢ <b>3 missions</b> — escort the hauler, hold both relays, demolish the signal tower.</span>
      </div>
      <button class="big-btn" data-action="begin">BEGIN MISSION 1 — COLD FREIGHT</button>
      <div class="title-keys">Mouse: select rig → blue dot = move → FIRE/ability → click target · Space = EXECUTE · Tab/1–4 select · H help · M mute</div>
    </div>
  </div>`;
}

export function helpHtml() {
  const rigRows = Object.values(RIGS).map((r) =>
    `<div class="help-row"><b style="color:${r.color}">${esc(r.name)} — ${esc(r.role)}</b>
     <span>${esc(r.blurb)} <i>${esc(r.ability)}: ${esc(r.abilityText)}</i></span></div>`).join('');
  const foeRows = Object.values(HOSTILES).map((h) =>
    `<div class="help-row"><b style="color:${h.color}">${esc(h.name)}</b><span>${esc(h.blurb)}</span></div>`).join('');
  return `<div class="overlay"><div class="help-card">
    <div class="help-title">HOW IRON CONVOY WORKS</div>
    <div class="help-cols">
      <div>
        <h3>The loop</h3>
        <p>1. Hostiles commit: red marks show the tiles they will strike, dashed ghosts where they will stand.</p>
        <p>2. Queue one order per rig: a move (blue dots) plus FIRE, ability, BRACE or VENT. Previews are exact — damage never rolls dice.</p>
        <p>3. EXECUTE: everyone acts in speed order (strip, top right). Fast rigs can kill a hostile before its telegraphed shot — or vacate its mark.</p>
        <h3>Positioning</h3>
        <p>Front armor ×0.55, side ×1, rear ×1.6. Crates/bulkheads beside you toward the shooter give cover −2 and block sight. Barrels explode for 5 in a cross and chain. Coolant pools cost 2 to enter and vent 3 heat.</p>
        <h3>Heat</h3>
        <p>Fire +2, ability +3, moving 4+ tiles +1. End a round over your cap and you shut down next round. Brace halves damage and vents 3; venting sheds 5.</p>
        <h3>Keys</h3>
        <p>Tab / 1–4 select rig · F fire · Q ability · B brace · V vent · U undo order · Space execute · H help · M mute · Esc close</p>
      </div>
      <div><h3>Your rigs</h3>${rigRows}<h3>Hostiles</h3>${foeRows}</div>
    </div>
    <button class="big-btn" data-action="close-help">BACK TO THE PLAN</button>
  </div></div>`;
}

export function refitHtml(choices, missionTitle) {
  const cards = choices.map((r, i) => `
    <button class="refit-card" data-action="refit" data-id="${r.id}">
      <span class="refit-num">${i + 1}</span>
      <b>${esc(r.name)}</b><span>${esc(r.text)}</span>
    </button>`).join('');
  return `<div class="overlay"><div class="refit-wrap">
    <div class="overlay-title">MISSION COMPLETE</div>
    <div class="overlay-sub">${esc(missionTitle)} — survivors mend half their damage. Pick ONE refit for the convoy:</div>
    <div class="refit-row">${cards}</div>
  </div></div>`;
}

export function endHtml(won, stats) {
  return `<div class="overlay"><div class="title-card">
    <div class="game-title ${won ? 'win' : 'lose'}">${won ? 'SIGNAL DEAD' : 'CONVOY LOST'}</div>
    <div class="game-sub">${won
      ? 'The tower falls silent. The freight road is yours.'
      : 'The rigs go dark on the deck. Replan, reposition, retry.'}</div>
    <p class="title-how">${esc(stats)}</p>
    <button class="big-btn" data-action="restart">${won ? 'RUN THE CONVOY AGAIN' : 'RETRY FROM MISSION 1'}</button>
  </div></div>`;
}

export function missionIntroHtml(mission) {
  return `<div class="intro-banner">
    <b>${esc(mission.title)}</b><span>${esc(mission.objective)}</span>
    <span class="intro-tip">${esc(mission.intro)}</span>
    <button class="big-btn small" data-action="dismiss-intro">PLAN THE ROUND</button>
  </div>`;
}
