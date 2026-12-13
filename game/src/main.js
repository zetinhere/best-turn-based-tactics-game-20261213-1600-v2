// main.js — flow, input and execution playback for IRON CONVOY.
// Planning is deliberate and previewed; EXECUTE plays the engine's event
// list back as animation (moves, tracers, mortar arcs, explosions).

import {
  createGame, executeRound, reachable, resolutionOrder, threatenedTiles,
  previewDamage, canShoot, byId, unitAt, tileAt, dist, key, orderHeat,
  snapshotCarry, applyRefit, refitChoices, startRound, defaultOrder, DIRS,
} from './engine.js';
import { RIGS, MISSIONS } from './config.js';
import { drawBoard, TILE } from './render.js';
import {
  headerHtml, orderStripHtml, rigCardHtml, actionBarHtml, previewHtml,
  logHtml, titleHtml, helpHtml, refitHtml, endHtml, missionIntroHtml,
} from './panels.js';
import { sfx, setMuted, isMuted, startDrone, stopDrone } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');

let game = createGame(0);
let screen = 'title'; // title | play | help | refit | end
let selectedId = null;
let mode = 'move'; // move | fire | ability
let hover = null;
let visual = new Map();
let effects = [];
let floaters = [];
let activeId = null;
let logLines = [];
let totalRounds = 0;
let wrecks = 0;
let introDismissed = false;

function syncVisual() {
  visual = new Map(game.units.map((u) => [u.id, {
    x: u.x, y: u.y, hp: u.hp, shield: u.shield, heat: u.heat,
    alive: u.alive, facing: u.facing, shutdown: u.shutdown,
  }]));
}

const rigs = () => game.units.filter((u) => u.side === 'player');
const selected = () => byId(game, selectedId);

function selectRig(id, nextMode = 'move') {
  selectedId = id;
  mode = nextMode;
  sfx.select();
  refresh();
}

function ensureOrder(unit) {
  if (!game.orders[unit.id]) game.orders[unit.id] = defaultOrder(unit);
  return game.orders[unit.id];
}

function threatenedDest(unit) {
  const order = game.orders[unit.id];
  const dest = order?.dest || unit;
  return threatenedTiles(game).has(key(dest.x, dest.y));
}

function refresh() {
  $('header').innerHTML = headerHtml(game, isMuted());
  $('strip').innerHTML = orderStripHtml(resolutionOrder(game), activeId);
  $('rigs').innerHTML = rigs().map((u) =>
    rigCardHtml(u, game.orders[u.id], u.id === selectedId, threatenedDest(u))).join('');
  const unit = selected();
  $('actions').innerHTML = game.phase === 'plan' && unit ? actionBarHtml(unit, mode) : '';
  $('preview').innerHTML = previewHtml(computePreview());
  $('log').innerHTML = logHtml(logLines);
  $('execute-btn').disabled = game.phase !== 'plan' || screen !== 'play';
  const planned = rigs().filter((u) => u.alive && game.orders[u.id] &&
    game.orders[u.id].action !== 'wait').length;
  $('execute-btn').textContent = game.phase === 'execute'
    ? 'EXECUTING…' : `▶ EXECUTE PLAN (${planned}/4 orders)`;
  renderOverlay();
}

function renderOverlay() {
  const el = $('overlay');
  if (screen === 'title') el.innerHTML = titleHtml();
  else if (screen === 'help') el.innerHTML = helpHtml();
  else if (screen === 'refit') el.innerHTML = refitHtml(refitChoices(game), game.mission.title);
  else if (screen === 'end') {
    el.innerHTML = endHtml(game.result === 'won',
      `Rounds fought: ${totalRounds} · Hostiles wrecked: ${wrecks} · Refits: ${game.refitsTaken.length || 'none'}`);
  } else if (screen === 'play' && !introDismissed) {
    el.innerHTML = missionIntroHtml(game.mission);
  } else el.innerHTML = '';
}

// ---- Preview ---------------------------------------------------------------
function computePreview() {
  const unit = selected();
  if (!unit || game.phase !== 'plan' || screen !== 'play') return null;
  const order = game.orders[unit.id] || defaultOrder(unit);
  const dest = order.dest || unit;
  const lines = [];
  const threat = threatenedTiles(game).get(key(dest.x, dest.y));
  if (threat) lines.push({ text: `⚠ ${unit.name} ends on a telegraphed tile: −${threat} hull unless the shooter dies or is stunned first.`, cls: 'bad' });
  if (tileAt(game, dest.x, dest.y) === '~') lines.push({ text: 'Coolant pool: −3 heat at round end (costs 2 to enter).', cls: 'good' });
  if (tileAt(game, dest.x, dest.y) === 'R') lines.push({ text: 'Relay pad: hold BOTH pads at round end to charge the uplink.', cls: 'good' });

  const hoverUnit = hover ? unitAt(game, hover.x, hover.y) : null;
  // Hovering a hostile previews the shot from the planned destination.
  if (hoverUnit && hoverUnit.side === 'enemy' && unit.alive) {
    const check = canShoot(game, unit, hoverUnit, dest);
    if (!check.ok) {
      lines.push({ text: `${unit.name} cannot fire on ${hoverUnit.name} from there — ${check.why}.`, cls: 'bad' });
      return { title: `FIRE → ${hoverUnit.name}`, lines };
    }
    const p = previewDamage(game, unit, hoverUnit, unit.dmg, dest);
    lines.push({ text: `${RIGS[unit.kind].gun}: ${p.dmg} damage (${p.reasons.join(', ')}).` });
    if (p.shieldAbsorb) lines.push({ text: `${p.shieldAbsorb} absorbed by shield.` });
    lines.push(p.lethal
      ? { text: `LETHAL — ${hoverUnit.name} (${hoverUnit.hp} hull) is wrecked before it can act if ${unit.name} resolves first.`, cls: 'good' }
      : { text: `${hoverUnit.name} left at ${hoverUnit.hp - Math.max(0, p.dmg - hoverUnit.shield)} hull.` });
    const intent = game.intents[hoverUnit.id];
    if (intent?.tiles?.length && !threat) {
      lines.push({ text: `${hoverUnit.name} telegraphs ${intent.dmg} damage on ${intent.tiles.length} tile(s), speed ${hoverUnit.speed} vs your ${unit.speed}.` });
    }
    lines.push({ text: `Heat after: ${Math.max(0, unit.heat + orderHeat(game, unit, { ...order, action: 'fire' }))}/${unit.heatCap}${unit.heat + 2 > unit.heatCap ? ' — OVERHEAT: shutdown next round!' : ''}` });
    return { title: `FIRE → ${hoverUnit.name} · ${p.dmg} DMG`, lines };
  }
  if (hover && game.structures[key(hover.x, hover.y)] && mode === 'fire') {
    const s = game.structures[key(hover.x, hover.y)];
    const names = { C: 'Cargo crate', B: 'Volatile barrel (explodes: 5 in a cross, chains)', T: 'SIGNAL TOWER — destroy it to win' };
    lines.push({ text: `${names[s.char]}: ${s.hp}/${s.maxHp} hull. ${unit.name} deals ${unit.dmg}. Click to target it.` });
    return { title: 'FIRE → ' + names[s.char].split(' (')[0].toUpperCase(), lines };
  }
  if (mode === 'ability' && unit.kind === 'lancer' && hover) {
    const dir = Math.abs(hover.x - dest.x) >= Math.abs(hover.y - dest.y)
      ? (hover.x >= dest.x ? 0 : 2) : (hover.y >= dest.y ? 1 : 3);
    const [dx, dy] = DIRS[dir];
    const hits = [];
    let x = dest.x + dx, y = dest.y + dy;
    while (x >= 0 && y >= 0 && x < 13 && y < 9 && hits.length < 8) {
      const v = unitAt(game, x, y);
      if (v && v.side === 'enemy') hits.push(v.name);
      if (['#', 'C', 'T'].includes(tileAt(game, x, y))) break;
      x += dx; y += dy;
    }
    lines.push({ text: `Piercing Lance ${['EAST', 'SOUTH', 'WEST', 'NORTH'][dir]}: 10 damage through the line${hits.length ? ' — hits ' + hits.join(', ') : ' — hits nothing yet'}. Click to commit.` });
    return { title: 'PIERCING LANCE', lines };
  }
  if (hoverUnit && hoverUnit.side !== 'enemy') {
    lines.push({ text: `${hoverUnit.name} — ${hoverUnit.hp}/${hoverUnit.maxHp} hull${hoverUnit.side === 'hauler' ? '. It drives itself east each round; keep its road clear.' : ''}` });
    if (unit.kind === 'tender' && mode === 'ability') {
      lines.push({ text: `Repair Beam: +11 hull, −3 heat. Click to commit.`, cls: 'good' });
    }
    return { title: hoverUnit.name, lines };
  }
  if (order.action === 'fire' && order.targetId) {
    const target = byId(game, order.targetId);
    if (target) {
      const p = previewDamage(game, unit, target, unit.dmg, dest);
      lines.push({ text: `Order locked: ${unit.name} fires on ${target.name} for ${p.dmg} (${p.reasons.join(', ')})${p.lethal ? ' — LETHAL' : ''}.` });
      return { title: 'ORDER LOCKED', lines };
    }
  }
  if (!lines.length) return null;
  return { title: unit.name + ' — ' + RIGS[unit.kind].role.toUpperCase(), lines };
}

// ---- Planning input ----------------------------------------------------------
function setAction(unit, action, extra = {}) {
  const order = ensureOrder(unit);
  Object.assign(order, { action, targetId: null, targetTile: null, targetName: null, dir: null }, extra);
  sfx.order();
  // Auto-advance to the next rig still missing an order.
  const next = rigs().find((u) => u.alive && u.id !== unit.id &&
    (!game.orders[u.id] || game.orders[u.id].action === 'wait'));
  if (next && action !== 'wait') { selectedId = next.id; mode = 'move'; }
  refresh();
}

function boardClick(tile) {
  if (screen !== 'play' || game.phase !== 'plan') return;
  introDismissed = true;
  const clicked = unitAt(game, tile.x, tile.y);
  if (clicked && clicked.side === 'player') { selectRig(clicked.id); return; }
  const unit = selected();
  if (!unit || !unit.alive || unit.shutdown) return;
  const order = ensureOrder(unit);
  const dest = order.dest || unit;

  if (mode === 'ability') {
    if (unit.kind === 'lancer') {
      const dir = Math.abs(tile.x - dest.x) >= Math.abs(tile.y - dest.y)
        ? (tile.x >= dest.x ? 0 : 2) : (tile.y >= dest.y ? 1 : 3);
      setAction(unit, 'ability', { dir, targetName: ['east', 'south', 'west', 'north'][dir] });
      return;
    }
    if (unit.kind === 'tender' && clicked && clicked.side === 'player') {
      setAction(unit, 'ability', { targetId: clicked.id, targetName: clicked.name });
      return;
    }
    if (unit.kind === 'bulwark' || unit.kind === 'wasp') {
      setAction(unit, 'ability');
      return;
    }
  }
  if (clicked && clicked.side === 'enemy') {
    setAction(unit, 'fire', { targetId: clicked.id, targetName: clicked.name });
    return;
  }
  if (mode === 'fire' && game.structures[key(tile.x, tile.y)]) {
    const s = game.structures[key(tile.x, tile.y)];
    setAction(unit, 'fire', {
      targetTile: { x: tile.x, y: tile.y },
      targetName: s.char === 'T' ? 'SIGNAL TOWER' : s.char === 'B' ? 'barrel' : 'crate',
    });
    return;
  }
  const reach = reachable(game, unit);
  if (reach.has(key(tile.x, tile.y))) {
    order.dest = { x: tile.x, y: tile.y };
    if (order.action === 'wait') mode = 'fire';
    sfx.order();
    refresh();
  }
}

canvas.addEventListener('click', (ev) => {
  const r = canvas.getBoundingClientRect();
  const tile = {
    x: Math.floor((ev.clientX - r.left) * (canvas.width / r.width) / TILE),
    y: Math.floor((ev.clientY - r.top) * (canvas.height / r.height) / TILE),
  };
  boardClick(tile);
});
canvas.addEventListener('mousemove', (ev) => {
  const r = canvas.getBoundingClientRect();
  const tile = {
    x: Math.floor((ev.clientX - r.left) * (canvas.width / r.width) / TILE),
    y: Math.floor((ev.clientY - r.top) * (canvas.height / r.height) / TILE),
  };
  if (!hover || hover.x !== tile.x || hover.y !== tile.y) { hover = tile; refresh(); }
});
canvas.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  const unit = selected();
  if (unit && game.phase === 'plan') { delete game.orders[unit.id]; mode = 'move'; refresh(); }
});

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'begin') { screen = 'play'; introDismissed = false; startDrone(); sfx.execute(); refresh(); }
  else if (action === 'help') { screen = 'help'; refresh(); }
  else if (action === 'close-help') { screen = 'play'; refresh(); }
  else if (action === 'mute') { setMuted(!isMuted()); if (!isMuted()) startDrone(); refresh(); }
  else if (action === 'dismiss-intro') { introDismissed = true; refresh(); }
  else if (action === 'select') selectRig(Number(btn.dataset.id));
  else if (action === 'mode') {
    const unit = selected(); if (!unit) return;
    const m = btn.dataset.mode;
    if (m === 'brace' || m === 'vent') setAction(unit, m);
    else if (m === 'ability' && (unit.kind === 'bulwark' || unit.kind === 'wasp')) setAction(unit, 'ability');
    else { mode = m; sfx.select(); refresh(); }
  } else if (action === 'undo') {
    const unit = selected();
    if (unit) { delete game.orders[unit.id]; mode = 'move'; refresh(); }
  } else if (action === 'execute') executePlan();
  else if (action === 'refit') chooseRefit(btn.dataset.id);
  else if (action === 'restart') restart();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'h' || ev.key === 'H') { screen = screen === 'help' ? 'play' : 'help'; refresh(); return; }
  if (ev.key === 'm' || ev.key === 'M') { setMuted(!isMuted()); refresh(); return; }
  if (ev.key === 'Escape') { screen = 'play'; introDismissed = true; refresh(); return; }
  if (screen !== 'play') {
    if ((ev.key === ' ' || ev.key === 'Enter') && screen === 'title') {
      screen = 'play'; introDismissed = false; startDrone(); refresh();
    }
    return;
  }
  const list = rigs().filter((u) => u.alive);
  if (ev.key === 'Tab') {
    ev.preventDefault();
    const i = list.findIndex((u) => u.id === selectedId);
    selectRig(list[(i + 1) % list.length].id);
  } else if (['1', '2', '3', '4'].includes(ev.key)) {
    const u = rigs()[Number(ev.key) - 1];
    if (u) selectRig(u.id);
  } else if (ev.key === ' ') { ev.preventDefault(); executePlan(); }
  else if (ev.key === 'f' || ev.key === 'F') { mode = 'fire'; refresh(); }
  else if (ev.key === 'q' || ev.key === 'Q') {
    const unit = selected();
    if (unit && (unit.kind === 'bulwark' || unit.kind === 'wasp')) setAction(unit, 'ability');
    else { mode = 'ability'; refresh(); }
  } else if (ev.key === 'b' || ev.key === 'B') { const u = selected(); if (u) setAction(u, 'brace'); }
  else if (ev.key === 'v' || ev.key === 'V') { const u = selected(); if (u) setAction(u, 'vent'); }
  else if (ev.key === 'u' || ev.key === 'U') {
    const u = selected(); if (u) { delete game.orders[u.id]; mode = 'move'; refresh(); }
  }
});

// ---- Execution playback -------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function addEffect(fx) { effects.push({ ...fx, start: performance.now() }); }
function addFloater(x, y, text, color) {
  floaters.push({ x, y, text, color, start: performance.now() });
}

async function animateMove(id, path) {
  const v = visual.get(id);
  if (!v) return;
  for (const step of path.slice(1)) {
    const from = { x: v.x, y: v.y };
    v.facing = DIRS.findIndex(([dx, dy]) => dx === step.x - from.x && dy === step.y - from.y);
    sfx.step();
    const t0 = performance.now();
    while (performance.now() - t0 < 150) {
      const t = (performance.now() - t0) / 150;
      v.x = from.x + (step.x - from.x) * t;
      v.y = from.y + (step.y - from.y) * t;
      await sleep(16);
    }
    v.x = step.x; v.y = step.y;
  }
}

async function playEvents(events) {
  for (const e of events) {
    if (e.id) activeId = e.id;
    if (e.type === 'log') { logLines.push(e.text); refresh(); continue; }
    if (e.type === 'move') await animateMove(e.id, e.path);
    else if (e.type === 'shot' || e.type === 'enemyShot') {
      const unit = byId(game, e.id);
      sfx[e.type === 'shot' ? 'shot' : 'enemyShot']();
      addEffect({ kind: 'tracer', from: e.from, to: e.to, hit: e.hit !== false, dur: 300,
        color: unit?.side === 'player' ? '#bfeaff' : '#ff9a9a' });
      if (e.hit === false) { sfx.miss(); addFloater(e.to.x, e.to.y, 'MISS — ' + e.why, '#bfeaff'); }
      await sleep(300);
    } else if (e.type === 'mortar') {
      sfx.mortar();
      addEffect({ kind: 'mortarShell', from: e.from, to: e.to, dur: 520 });
      await sleep(520);
      sfx.boom();
      addEffect({ kind: 'boom', x: e.to.x, y: e.to.y, dur: 420 });
      await sleep(300);
    } else if (e.type === 'lance') {
      sfx.lance();
      const end = e.tiles[e.tiles.length - 1] || e.from;
      addEffect({ kind: 'beam', from: e.from, to: end, hit: true, dur: 420, color: '#8ae2ff' });
      await sleep(420);
    } else if (e.type === 'boom') {
      sfx.boom();
      addEffect({ kind: 'boom', x: e.x, y: e.y, dur: 460 });
      await sleep(320);
    } else if (e.type === 'damage') {
      const v = visual.get(e.id); const unit = byId(game, e.id);
      if (v) v.hp = e.hp;
      sfx.hit();
      if (unit) addFloater(unit.x, unit.y, '-' + e.amount, unit.side === 'enemy' ? '#ffd94f' : '#ff8a8a');
      await sleep(190);
    } else if (e.type === 'heal') {
      const v = visual.get(e.id); const unit = byId(game, e.id);
      if (v) v.hp = e.hp;
      sfx.heal();
      addEffect({ kind: 'beam', from: e.from, to: unit, hit: true, dur: 380, color: '#8affc4' });
      if (unit) addFloater(unit.x, unit.y, '+' + e.amount, '#8affc4');
      await sleep(380);
    } else if (e.type === 'shield') {
      const v = visual.get(e.id); if (v) v.shield = e.shield;
      sfx.shield();
      const unit = byId(game, e.id);
      if (unit) addEffect({ kind: 'ring', x: unit.x, y: unit.y, dur: 420, radius: 42, color: '#6ec8ff' });
      await sleep(260);
    } else if (e.type === 'shieldHit') {
      const v = visual.get(e.id); if (v) v.shield = Math.max(0, v.shield - e.amount);
    } else if (e.type === 'emp') {
      sfx.emp();
      addEffect({ kind: 'ring', x: e.x, y: e.y, dur: 520, radius: 96, color: '#ffe14f' });
      await sleep(420);
    } else if (e.type === 'stunned') {
      const unit = byId(game, e.id);
      if (unit) addFloater(unit.x, unit.y, 'EMP STUN', '#ffe14f');
      await sleep(160);
    } else if (e.type === 'brace' || e.type === 'vent') {
      const unit = byId(game, e.id);
      if (e.type === 'vent') sfx.vent();
      if (unit) addFloater(unit.x, unit.y, e.type === 'brace' ? 'BRACED' : 'VENTING', '#bfeaff');
      await sleep(220);
    } else if (e.type === 'heat') {
      const v = visual.get(e.id); if (v) v.heat = e.heat;
    } else if (e.type === 'overheat') {
      const v = visual.get(e.id); if (v) v.shutdown = true;
      const unit = byId(game, e.id);
      sfx.overheat();
      if (unit) addFloater(unit.x, unit.y, 'OVERHEAT!', '#ff5a5a');
      await sleep(420);
    } else if (e.type === 'death') {
      const v = visual.get(e.id); if (v) v.alive = false;
      const unit = byId(game, e.id);
      if (unit?.side === 'enemy') wrecks++;
      sfx.death();
      if (unit) addEffect({ kind: 'boom', x: unit.x, y: unit.y, dur: 520 });
      await sleep(420);
    } else if (e.type === 'spawn') {
      const unit = byId(game, e.id);
      if (unit) {
        visual.set(unit.id, { x: unit.x, y: unit.y, hp: unit.hp, shield: 0, heat: 0, alive: true, facing: unit.facing, shutdown: false });
        addFloater(unit.x, unit.y, 'INBOUND', '#ff8a8a');
      }
      await sleep(260);
    }
    refresh();
  }
  activeId = null;
}

async function executePlan() {
  if (screen !== 'play' || game.phase !== 'plan') return;
  introDismissed = true;
  stopDrone();
  sfx.execute();
  totalRounds++;
  const events = executeRound(game);
  refresh();
  await playEvents(events);
  syncVisual();
  if (game.result === 'won') {
    sfx.win();
    if (game.missionIndex < MISSIONS.length - 1) screen = 'refit';
    else screen = 'end';
  } else if (game.result === 'lost') {
    sfx.lose();
    screen = 'end';
  } else {
    const first = rigs().find((u) => u.alive);
    if (first) { selectedId = first.id; mode = 'move'; }
    logLines.push(`— Round ${game.round}: new telegraphs marked. Plan again. —`);
    startDrone();
  }
  refresh();
}

function chooseRefit(id) {
  applyRefit(game, id);
  const carry = snapshotCarry(game);
  game = createGame(game.missionIndex + 1, carry);
  screen = 'play';
  introDismissed = false;
  selectedId = rigs()[0].id;
  mode = 'move';
  logLines = [game.mission.intro];
  syncVisual();
  sfx.order();
  refresh();
}

function restart() {
  game = createGame(0);
  screen = 'play';
  introDismissed = false;
  totalRounds = 0; wrecks = 0;
  selectedId = rigs()[0].id;
  mode = 'move';
  logLines = [game.mission.intro];
  syncVisual();
  refresh();
}

// ---- Render loop ---------------------------------------------------------------
function frame(now) {
  effects = effects.filter((fx) => now - fx.start < fx.dur);
  for (const fx of effects) fx.t = Math.min(1, (now - fx.start) / fx.dur);
  floaters = floaters.filter((f) => now - f.start < 1150);
  for (const f of floaters) f.t = (now - f.start) / 1150;
  const unit = selected();
  drawBoard(ctx, {
    game, visual, effects, floaters, time: now,
    selectedId, hover,
    reachableSet: screen === 'play' && game.phase === 'plan' && unit?.alive && mode === 'move'
      ? reachable(game, unit) : null,
  });
  requestAnimationFrame(frame);
}

// ---- Screenshot staging (?shot=...) ---------------------------------------------
// Real engine states, repositioned mid-fight so screenshots show the game
// at its most complete: plans, telegraphs, previews, objectives.
function stageShot(name) {
  screen = 'play';
  introDismissed = true;
  const place = (kind, x, y, facing, hp) => {
    const u = game.units.find((v) => v.kind === kind);
    if (u) { u.x = x; u.y = y; u.facing = facing; if (hp) u.hp = hp; }
    return u;
  };
  if (name === 'cover') {
    game = createGame(0);
    place('bulwark', 4, 3, 0); place('lancer', 5, 6, 0); place('wasp', 6, 5, 0, 17);
    place('tender', 2, 4, 0); place('hauler', 3, 4, 0, 24);
    place('skitter', 7, 3, 2); place('gunner', 8, 4, 2); place('drone', 9, 2, 2);
    game.round = 3;
    startRound(game);
    const [bulwark, lancer, wasp, tender] = rigs();
    game.orders[bulwark.id] = { dest: { x: 5, y: 3 }, action: 'ability', targetId: null, targetTile: null, targetName: null };
    game.orders[lancer.id] = { dest: { x: 5, y: 6 }, action: 'fire', targetId: game.units.find((u) => u.kind === 'skitter').id, targetName: 'Skitter' };
    game.orders[wasp.id] = { dest: { x: 7, y: 5 }, action: 'fire', targetId: game.units.find((u) => u.kind === 'skitter').id, targetName: 'Skitter' };
    game.orders[tender.id] = { dest: { x: 3, y: 5 }, action: 'ability', targetId: wasp.id, targetName: 'WASP-2' };
    selectedId = lancer.id; mode = 'fire';
    hover = { x: 7, y: 3 };
    logLines = ['Skitter telegraphs MULE-9\'s tile — the Aegis Wall will soak it.',
      'WASP-2 slips south for a side-arc shot. PIKE lines up the Skitter.'];
  } else if (name === 'relays') {
    game = createGame(1);
    place('bulwark', 5, 3, 0, 29); place('wasp', 7, 3, 0, 15);
    place('lancer', 3, 6, 0); place('tender', 4, 5, 0);
    place('gunner', 9, 3, 2); place('mortar', 11, 4, 2); place('sniper', 11, 1, 2);
    place('skitter', 8, 4, 1);
    game.round = 4; game.charges = 2;
    startRound(game);
    const [bulwark, lancer, wasp, tender] = rigs();
    game.orders[bulwark.id] = { dest: { x: 5, y: 3 }, action: 'brace', targetId: null, targetName: null };
    game.orders[lancer.id] = { dest: { x: 4, y: 6 }, action: 'ability', dir: 0, targetName: 'east' };
    game.orders[tender.id] = { dest: { x: 5, y: 5 }, action: 'ability', targetId: wasp.id, targetName: 'WASP-2' };
    game.orders[wasp.id] = { dest: { x: 7, y: 3 }, action: 'fire', targetId: game.units.find((u) => u.kind === 'skitter').id, targetName: 'Skitter' };
    selectedId = wasp.id; mode = 'fire';
    hover = { x: 8, y: 4 };
    logLines = ['Both relays held — one more charge wins. Mortar cross marked on WASP-2!',
      'PIKE queues a Piercing Lance east through the Skitter.'];
  } else if (name === 'tower') {
    game = createGame(2);
    place('bulwark', 7, 4, 0, 20); place('lancer', 5, 6, 0);
    place('wasp', 11, 5, 3, 19); place('tender', 5, 3, 0);
    place('juggernaut', 10, 4, 2, 41); place('mortar', 10, 7, 2); place('sniper', 11, 1, 2);
    const tower = game.structures[key(11, 4)];
    if (tower) tower.hp = 19;
    game.round = 5;
    startRound(game);
    const [bulwark, lancer, wasp, tender] = rigs();
    game.orders[bulwark.id] = { dest: { x: 8, y: 4 }, action: 'fire', targetId: game.units.find((u) => u.kind === 'juggernaut').id, targetName: 'JUGGERNAUT' };
    game.orders[lancer.id] = { dest: { x: 6, y: 6 }, action: 'fire', targetTile: { x: 8, y: 7 }, targetName: 'barrel' };
    game.orders[tender.id] = { dest: { x: 6, y: 3 }, action: 'brace', targetId: null, targetName: null };
    game.orders[wasp.id] = { dest: { x: 11, y: 5 }, action: 'fire', targetId: game.units.find((u) => u.kind === 'juggernaut').id, targetName: 'JUGGERNAUT' };
    selectedId = wasp.id; mode = 'fire';
    hover = { x: 10, y: 4 };
    logLines = ['JUGGERNAUT front plate is proof — WASP-2 is behind it: REAR ARC ×1.6.',
      'PIKE targets the barrel beside the Mortar bot. Chain the blast.'];
  } else if (name === 'refit') {
    game = createGame(0);
    place('bulwark', 8, 4, 0, 21); place('wasp', 9, 3, 0, 12);
    place('lancer', 7, 6, 0); place('tender', 7, 4, 0); place('hauler', 11, 4, 0, 19);
    game.round = 6;
    startRound(game);
    const [b2, l2, w2, t2] = rigs();
    game.orders[b2.id] = { dest: { x: 8, y: 4 }, action: 'brace', targetId: null, targetName: null };
    game.orders[l2.id] = { dest: { x: 7, y: 6 }, action: 'vent', targetId: null, targetName: null };
    game.orders[w2.id] = { dest: { x: 9, y: 3 }, action: 'brace', targetId: null, targetName: null };
    game.orders[t2.id] = { dest: { x: 7, y: 4 }, action: 'ability', targetId: w2.id, targetName: 'WASP-2' };
    screen = 'refit';
    selectedId = rigs()[0].id;
    logLines = ['HAULER reached the exit. Convoy intact.'];
  } else if (name === 'title') {
    screen = 'title';
    selectedId = rigs()[0].id;
  }
  syncVisual();
  refresh();
}

const shot = new URLSearchParams(location.search).get('shot');
if (shot) stageShot(shot);
else {
  selectedId = rigs()[0].id;
  logLines = [game.mission.intro];
  syncVisual();
  refresh();
}
requestAnimationFrame(frame);
