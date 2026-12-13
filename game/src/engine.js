// engine.js — pure rules for IRON CONVOY. No DOM, no rendering.
// Core loop: PLAN (queue one order per rig while enemy intents are
// telegraphed) -> EXECUTE (everyone resolves in speed order) -> repeat.
// Damage is deterministic: previews are exact, misses happen only when a
// telegraphed tile is vacated or sight/range is broken, and say why.

import { BOARD_W, BOARD_H, TERRAIN, RIGS, HOSTILES, HAULER, MISSIONS, REFITS } from './config.js';

export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // E S W N
export const key = (x, y) => x + ',' + y;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < BOARD_W && y < BOARD_H;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

let nextId = 1;
function makeUnit(side, kind, x, y, facing) {
  const base = side === 'player' ? RIGS[kind] : side === 'hauler' ? HAULER : HOSTILES[kind];
  return {
    id: nextId++, side, kind, name: base.name, role: base.role || base.name,
    x, y, facing, hp: base.hp, maxHp: base.hp, move: base.move,
    range: base.range, dmg: base.dmg, speed: base.speed,
    heat: 0, heatCap: base.heatCap || 7, shield: 0,
    alive: true, shutdown: false, braced: false, emp: false, boss: !!base.boss,
    color: base.color, dark: base.dark,
  };
}

export function createGame(missionIndex = 0, carry = null) {
  const m = MISSIONS[missionIndex];
  nextId = 1;
  const tiles = [];
  const structures = {}; // "x,y" -> {hp, maxHp, char}
  for (let y = 0; y < BOARD_H; y++) {
    tiles.push(m.map[y].split(''));
    for (let x = 0; x < BOARD_W; x++) {
      const t = TERRAIN[m.map[y][x]];
      if (t && t.hp) structures[key(x, y)] = { hp: t.hp, maxHp: t.hp, char: m.map[y][x] };
    }
  }
  const units = [];
  for (const [kind, x, y] of m.rigs) units.push(makeUnit('player', kind, x, y, 0));
  if (m.hauler) units.push(makeUnit('hauler', 'hauler', m.hauler[0], m.hauler[1], 0));
  for (const [kind, x, y] of m.hostiles) units.push(makeUnit('enemy', kind, x, y, 2));
  const game = {
    missionIndex, mission: m, tiles, structures, units,
    round: 1, phase: 'plan', charges: 0, result: null, // 'won' | 'lost'
    orders: {}, intents: {}, log: [], refitsTaken: carry?.refitsTaken || [],
    abilityHeatDiscount: carry?.abilityHeatDiscount || 0,
  };
  if (carry) applyCarry(game, carry);
  startRound(game);
  return game;
}

function applyCarry(game, carry) {
  for (const u of game.units) {
    if (u.side !== 'player') continue;
    const saved = carry.rigs[u.kind];
    if (!saved) continue;
    u.maxHp = saved.maxHp; u.hp = Math.min(u.maxHp, saved.hp);
    u.move = saved.move; u.dmg = saved.dmg; u.heatCap = saved.heatCap;
  }
}

export function snapshotCarry(game) {
  const rigs = {};
  for (const u of game.units) {
    if (u.side !== 'player') continue;
    // Fallen rigs are towed back at half hull; survivors mend half the gap.
    const hp = u.alive ? Math.min(u.maxHp, u.hp + Math.ceil((u.maxHp - u.hp) / 2))
      : Math.ceil(u.maxHp / 2);
    rigs[u.kind] = { hp, maxHp: u.maxHp, move: u.move, dmg: u.dmg, heatCap: u.heatCap };
  }
  return { rigs, refitsTaken: [...game.refitsTaken], abilityHeatDiscount: game.abilityHeatDiscount };
}

export function applyRefit(game, refitId) {
  const rigs = game.units.filter((u) => u.side === 'player');
  if (refitId === 'plating') rigs.forEach((u) => { u.maxHp += 6; u.hp += 6; });
  if (refitId === 'coolant') rigs.forEach((u) => { u.heatCap += 2; });
  if (refitId === 'servos') rigs.forEach((u) => { u.move += 1; });
  if (refitId === 'targeting') rigs.forEach((u) => { u.dmg += 1; });
  if (refitId === 'capacitor') game.abilityHeatDiscount += 1;
  if (refitId === 'patch') rigs.forEach((u) => { u.hp = u.maxHp; u.alive = true; });
  game.refitsTaken.push(refitId);
}

export function refitChoices(game) {
  const pool = REFITS.filter((r) => r.id === 'patch' || !game.refitsTaken.includes(r.id));
  const start = (game.missionIndex * 2 + game.round) % pool.length;
  return [0, 1, 2].map((i) => pool[(start + i * 2) % pool.length])
    .filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
}

export const unitAt = (game, x, y) =>
  game.units.find((u) => u.alive && u.x === x && u.y === y) || null;
export const byId = (game, id) => game.units.find((u) => u.id === id) || null;
export const tileAt = (game, x, y) => (inBoard(x, y) ? game.tiles[y][x] : '#');
export const isBlocked = (game, x, y) =>
  !inBoard(x, y) || TERRAIN[tileAt(game, x, y)].cost === Infinity;

// Breadth-first movement with terrain costs. Returns Map key -> {cost, path}.
export function reachable(game, unit, ignoreUnits = false) {
  const seen = new Map([[key(unit.x, unit.y), { cost: 0, path: [{ x: unit.x, y: unit.y }] }]]);
  const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const curEntry = seen.get(key(cur.x, cur.y));
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBoard(nx, ny)) continue;
      const step = TERRAIN[tileAt(game, nx, ny)].cost;
      if (step === Infinity) continue;
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      const occ = unitAt(game, nx, ny);
      if (occ && occ.id !== unit.id && !ignoreUnits) continue;
      const prev = seen.get(key(nx, ny));
      if (prev && prev.cost <= cost) continue;
      seen.set(key(nx, ny), { cost, path: [...curEntry.path, { x: nx, y: ny }] });
      queue.push({ x: nx, y: ny, cost });
    }
  }
  return seen;
}

// Bresenham line of sight: bulkheads, crates and the tower block it.
export function lineOfSight(game, a, b) {
  let x0 = a.x, y0 = a.y;
  const dx = Math.abs(b.x - a.x), dy = -Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1, sy = a.y < b.y ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 64; guard++) {
    if (x0 === b.x && y0 === b.y) return true;
    const isEndpoint = (x0 === a.x && y0 === a.y);
    if (!isEndpoint && TERRAIN[tileAt(game, x0, y0)].blocksSight) return false;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return false;
}

// Which armor arc does an attacker strike? Facing is cardinal.
export function armorArc(defender, attackerPos) {
  const dx = attackerPos.x - defender.x, dy = attackerPos.y - defender.y;
  if (dx === 0 && dy === 0) return 'side';
  const [fx, fy] = DIRS[defender.facing];
  const dot = dx * fx + dy * fy;
  const cross = Math.abs(dx * fy - dy * fx);
  if (dot > 0 && dot >= cross) return 'front';
  if (dot < 0 && -dot >= cross) return 'rear';
  return 'side';
}

export function arcMultiplier(defender, arc) {
  if (arc === 'rear') return 1.6;
  if (arc === 'front') return defender.boss ? 0.35 : 0.55;
  return 1;
}

// Cover: a crate/bulkhead/scrap tile between defender and attacker.
export function hasCover(game, defender, attackerPos) {
  const dx = Math.sign(attackerPos.x - defender.x);
  const dy = Math.sign(attackerPos.y - defender.y);
  const spots = [];
  if (dx) spots.push([defender.x + dx, defender.y]);
  if (dy) spots.push([defender.x, defender.y + dy]);
  return spots.some(([x, y]) => inBoard(x, y) && TERRAIN[tileAt(game, x, y)].cover);
}

// Exact damage preview with every modifier named.
export function previewDamage(game, attacker, defender, baseDmg, attackerPos = attacker) {
  const arc = armorArc(defender, attackerPos);
  const mult = arcMultiplier(defender, arc);
  const reasons = [];
  let dmg = Math.round(baseDmg * mult);
  if (arc === 'rear') reasons.push('REAR ARC ×1.6');
  else if (arc === 'front') reasons.push(defender.boss ? 'BOSS FRONT PLATE ×0.35' : 'FRONT ARMOR ×0.55');
  else reasons.push('side arc ×1');
  if (hasCover(game, defender, attackerPos) && dist(attackerPos, defender) > 1) {
    dmg -= 2; reasons.push('cover −2');
  }
  if (defender.braced) { dmg = Math.ceil(dmg / 2); reasons.push('braced ÷2'); }
  dmg = Math.max(1, dmg);
  const throughShield = Math.max(0, dmg - defender.shield);
  return {
    dmg, arc, reasons, lethal: throughShield >= defender.hp,
    shieldAbsorb: Math.min(dmg, defender.shield),
  };
}

export function canShoot(game, attacker, defender, from = attacker) {
  if (!defender.alive) return { ok: false, why: 'target already wrecked' };
  if (dist(from, defender) > attacker.range) return { ok: false, why: 'out of range' };
  if (dist(from, defender) < 1) return { ok: false, why: 'too close' };
  if (!lineOfSight(game, from, defender)) return { ok: false, why: 'sight blocked by cover' };
  return { ok: true };
}

// ---- Enemy intent telegraphs -------------------------------------------
// Each hostile commits to a destination + marked tiles BEFORE the player
// plans. They strike the tiles, not the unit: move and they whiff.
function intentTiles(game, enemy, dest, target) {
  const kind = HOSTILES[enemy.kind].intent;
  if (kind === 'mortar') {
    return [{ x: target.x, y: target.y },
      ...DIRS.map(([dx, dy]) => ({ x: target.x + dx, y: target.y + dy }))]
      .filter((t) => inBoard(t.x, t.y));
  }
  if (kind === 'snipe') {
    const tiles = [{ x: target.x, y: target.y }];
    const dx = Math.sign(target.x - dest.x), dy = Math.sign(target.y - dest.y);
    let x = target.x + dx, y = target.y + dy;
    while (inBoard(x, y) && tiles.length < 4 && !TERRAIN[tileAt(game, x, y)].blocksSight) {
      tiles.push({ x, y }); x += dx; y += dy;
    }
    return tiles;
  }
  return [{ x: target.x, y: target.y }];
}

function pickTarget(game, enemy, from) {
  const foes = game.units.filter((u) => u.alive && u.side !== 'enemy');
  let best = null, bestScore = -Infinity;
  for (const foe of foes) {
    const d = dist(from, foe);
    if (d > enemy.range || d < 1) continue;
    if (HOSTILES[enemy.kind].intent !== 'mortar' && !lineOfSight(game, from, foe)) continue;
    let score = enemy.dmg * 2 - foe.hp * 0.25 - d * 0.4;
    if (foe.side === 'hauler') score += 14;             // hunt the cargo
    if (foe.hp <= enemy.dmg) score += 16;               // secure a kill
    if (tileAt(game, foe.x, foe.y) === 'R') score += 8; // knock rigs off relays
    if (HOSTILES[enemy.kind].intent === 'mortar') {
      const cluster = foes.filter((f) => dist(f, foe) <= 1).length;
      score += cluster * 7;
    }
    if (score > bestScore) { bestScore = score; best = foe; }
  }
  return best;
}

export function planIntent(game, enemy) {
  if (!enemy.alive || enemy.emp) return { unitId: enemy.id, kind: 'stunned', tiles: [], dest: { x: enemy.x, y: enemy.y } };
  const reach = reachable(game, enemy);
  let best = null;
  for (const [k, entry] of reach) {
    const [x, y] = k.split(',').map(Number);
    const from = { x, y };
    const target = pickTarget(game, enemy, from);
    let score = -entry.cost * 0.6;
    if (target) score += 40 + (target.side === 'hauler' ? 10 : 0) - target.hp * 0.2;
    else {
      const foes = game.units.filter((u) => u.alive && u.side !== 'enemy');
      const nearest = Math.min(...foes.map((f) => dist(from, f)));
      score += -nearest * 2;
      if (hasCover(game, { ...enemy, x, y }, foes[0] || from)) score += 2;
    }
    if (!best || score > best.score) best = { score, dest: from, target, path: entry.path };
  }
  const kind = HOSTILES[enemy.kind].intent;
  if (!best.target) {
    return { unitId: enemy.id, kind: 'advance', tiles: [], dest: best.dest, path: best.path, dmg: enemy.dmg };
  }
  return {
    unitId: enemy.id, kind, dest: best.dest, path: best.path,
    tiles: intentTiles(game, enemy, best.dest, best.target),
    targetId: best.target.id, dmg: enemy.dmg,
  };
}

export function startRound(game) {
  game.orders = {};
  game.intents = {};
  for (const u of game.units) {
    u.braced = false;
    if (u.side === 'enemy' && u.alive) game.intents[u.id] = planIntent(game, u);
  }
  game.phase = 'plan';
}

export function threatenedTiles(game) {
  const set = new Map(); // key -> total telegraphed damage
  for (const intent of Object.values(game.intents)) {
    for (const t of intent.tiles || []) {
      set.set(key(t.x, t.y), (set.get(key(t.x, t.y)) || 0) + intent.dmg);
    }
  }
  return set;
}

// Resolution order shown to the player: speed, rigs win ties.
export function resolutionOrder(game) {
  return game.units
    .filter((u) => u.alive && u.side !== 'hauler')
    .sort((a, b) => b.speed - a.speed || (a.side === 'player' ? -1 : 1) || a.id - b.id);
}

// ---- Damage application --------------------------------------------------
function hurtStructure(game, x, y, dmg, events, depth = 0) {
  const s = game.structures[key(x, y)];
  if (!s) return;
  s.hp -= dmg;
  events.push({ type: 'structure', x, y, hp: Math.max(0, s.hp), char: s.char });
  if (s.hp > 0) return;
  const was = s.char;
  delete game.structures[key(x, y)];
  game.tiles[y][x] = '.';
  events.push({ type: 'log', text: was === 'T' ? 'The signal tower collapses!' : was === 'B' ? 'Barrel detonates!' : 'Crate smashed open.' });
  if (was === 'B' && depth < 6) {
    events.push({ type: 'boom', x, y });
    for (const [dx, dy] of [[0, 0], ...DIRS]) {
      const nx = x + dx, ny = y + dy;
      if (!inBoard(nx, ny)) continue;
      const victim = unitAt(game, nx, ny);
      if (victim) applyDamage(game, victim, 5, events, 'barrel blast');
      if (!(nx === x && ny === y)) hurtStructure(game, nx, ny, 5, events, depth + 1);
    }
  }
}

function applyDamage(game, unit, dmg, events, source) {
  if (!unit.alive) return 0;
  let left = dmg;
  if (unit.shield > 0) {
    const absorbed = Math.min(unit.shield, left);
    unit.shield -= absorbed; left -= absorbed;
    if (absorbed) events.push({ type: 'shieldHit', id: unit.id, amount: absorbed });
  }
  unit.hp -= left;
  events.push({ type: 'damage', id: unit.id, amount: dmg, hp: Math.max(0, unit.hp), source });
  if (unit.hp <= 0) {
    unit.alive = false; unit.hp = 0;
    events.push({ type: 'death', id: unit.id });
    events.push({ type: 'log', text: unit.name + ' is wrecked.' });
  }
  return left;
}

function moveAlong(game, unit, path, events) {
  // Walk the planned path; stop early if the road got blocked mid-execution.
  const walked = [{ x: unit.x, y: unit.y }];
  for (const step of path.slice(1)) {
    if (isBlocked(game, step.x, step.y)) break;
    const occ = unitAt(game, step.x, step.y);
    if (occ && occ.id !== unit.id) break;
    unit.facing = DIRS.findIndex(([dx, dy]) => dx === step.x - unit.x && dy === step.y - unit.y);
    unit.x = step.x; unit.y = step.y;
    walked.push({ x: step.x, y: step.y });
  }
  if (walked.length > 1) events.push({ type: 'move', id: unit.id, path: walked });
  return walked.length - 1;
}

function faceToward(unit, target) {
  const dx = target.x - unit.x, dy = target.y - unit.y;
  if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) unit.facing = dx > 0 ? 0 : 2;
  else if (dy !== 0) unit.facing = dy > 0 ? 1 : 3;
}

export const HEAT = { fire: 2, ability: 3, longMove: 1 };
export function orderHeat(game, unit, order) {
  let heat = 0;
  if (order.action === 'fire') heat += HEAT.fire;
  if (order.action === 'ability') heat += Math.max(1, HEAT.ability - game.abilityHeatDiscount);
  if (order.dest && dist(unit, order.dest) > 3) heat += HEAT.longMove;
  if (order.action === 'brace') heat -= 3;
  if (order.action === 'vent') heat -= 5;
  return heat;
}

// ---- Execute one full round ----------------------------------------------
export function executeRound(game) {
  const events = [];
  game.phase = 'execute';
  for (const unit of resolutionOrder(game)) {
    if (!unit.alive) continue;
    if (unit.side === 'player') executeRigOrder(game, unit, events);
    else executeIntent(game, unit, events);
    if (checkEnd(game)) break;
  }
  if (!game.result) endRound(game, events);
  game.log.push(...events.filter((e) => e.type === 'log').map((e) => e.text));
  return events;
}

function executeRigOrder(game, unit, events) {
  const order = game.orders[unit.id] || { action: 'wait' };
  if (unit.shutdown) {
    events.push({ type: 'log', text: unit.name + ' is shut down, venting.' });
    unit.shutdown = false; unit.heat = 1;
    return;
  }
  if (unit.emp) { unit.emp = false; events.push({ type: 'log', text: unit.name + ' reboots from EMP.' }); return; }
  if (order.dest && (order.dest.x !== unit.x || order.dest.y !== unit.y)) {
    const reach = reachable(game, unit, true);
    const entry = reach.get(key(order.dest.x, order.dest.y));
    if (entry) moveAlong(game, unit, entry.path, events);
  }
  unit.heat = Math.max(0, unit.heat + orderHeat(game, unit, order));
  const act = order.action || 'wait';
  if (act === 'brace') {
    unit.braced = true;
    events.push({ type: 'brace', id: unit.id });
    events.push({ type: 'log', text: unit.name + ' braces and vents heat.' });
  } else if (act === 'vent') {
    events.push({ type: 'vent', id: unit.id });
    events.push({ type: 'log', text: unit.name + ' vents coolant steam.' });
  } else if (act === 'fire') {
    rigFire(game, unit, order, events);
  } else if (act === 'ability') {
    rigAbility(game, unit, order, events);
  }
  events.push({ type: 'heat', id: unit.id, heat: unit.heat });
}

function rigFire(game, unit, order, events) {
  const target = order.targetId ? byId(game, order.targetId) : null;
  const structTarget = order.targetTile && game.structures[key(order.targetTile.x, order.targetTile.y)]
    ? order.targetTile : null;
  if (structTarget) {
    faceToward(unit, structTarget);
    const inRange = dist(unit, structTarget) <= unit.range;
    const clear = lineOfSight(game, unit, structTarget);
    if (!inRange || !clear) {
      const why = !inRange ? 'structure out of range' : 'sight blocked by cover';
      events.push({ type: 'shot', id: unit.id, from: { x: unit.x, y: unit.y }, to: structTarget, hit: false, why });
      events.push({ type: 'log', text: unit.name + ' cannot hit the structure — ' + why + '.' });
      return;
    }
    events.push({ type: 'shot', id: unit.id, from: { x: unit.x, y: unit.y }, to: structTarget, hit: true });
    hurtStructure(game, structTarget.x, structTarget.y, unit.dmg, events);
    return;
  }
  if (!target) { events.push({ type: 'log', text: unit.name + ' holds fire — no target.' }); return; }
  faceToward(unit, target);
  const check = canShoot(game, unit, target);
  if (!check.ok) {
    events.push({ type: 'shot', id: unit.id, from: { x: unit.x, y: unit.y }, to: { x: target.x, y: target.y }, hit: false, why: check.why });
    events.push({ type: 'log', text: unit.name + ' misses ' + target.name + ' — ' + check.why + '.' });
    return;
  }
  const preview = previewDamage(game, unit, target, unit.dmg);
  events.push({
    type: 'shot', id: unit.id, from: { x: unit.x, y: unit.y },
    to: { x: target.x, y: target.y }, hit: true, arc: preview.arc, dmg: preview.dmg,
  });
  events.push({ type: 'log', text: unit.name + ' hits ' + target.name + ' for ' + preview.dmg + ' (' + preview.reasons.join(', ') + ').' });
  applyDamage(game, target, preview.dmg, events, unit.name);
}

function rigAbility(game, unit, order, events) {
  if (unit.kind === 'bulwark') {
    const allies = game.units.filter((u) => u.alive && u.side === 'player' && dist(u, unit) <= 1);
    for (const ally of allies) {
      ally.shield = Math.min(14, ally.shield + 10);
      events.push({ type: 'shield', id: ally.id, shield: ally.shield });
    }
    unit.heat = Math.max(0, unit.heat - 2);
    events.push({ type: 'log', text: unit.name + ' raises the Aegis Wall over ' + allies.length + ' rig(s).' });
  } else if (unit.kind === 'lancer') {
    const dir = order.dir ?? unit.facing;
    unit.facing = dir;
    const [dx, dy] = DIRS[dir];
    const line = [];
    let x = unit.x + dx, y = unit.y + dy;
    while (inBoard(x, y) && line.length < 8) {
      line.push({ x, y });
      if (TERRAIN[tileAt(game, x, y)].blocksSight) break;
      x += dx; y += dy;
    }
    events.push({ type: 'lance', id: unit.id, from: { x: unit.x, y: unit.y }, tiles: line });
    for (const t of line) {
      const victim = unitAt(game, t.x, t.y);
      if (victim && victim.side === 'enemy') {
        const p = previewDamage(game, unit, victim, 10);
        events.push({ type: 'log', text: 'Piercing Lance spears ' + victim.name + ' for ' + p.dmg + '.' });
        applyDamage(game, victim, p.dmg, events, 'Piercing Lance');
      }
      hurtStructure(game, t.x, t.y, 10, events);
    }
  } else if (unit.kind === 'wasp') {
    events.push({ type: 'emp', id: unit.id, x: unit.x, y: unit.y });
    let hit = 0;
    for (const foe of game.units.filter((u) => u.alive && u.side === 'enemy' && dist(u, unit) <= 1)) {
      foe.emp = true; foe.heat += 2; hit++;
      events.push({ type: 'stunned', id: foe.id });
    }
    events.push({ type: 'log', text: unit.name + ' EMP pulse stuns ' + hit + ' hostile(s).' });
  } else if (unit.kind === 'tender') {
    const ally = order.targetId ? byId(game, order.targetId) : unit;
    if (ally && ally.alive && dist(unit, ally) <= 5) {
      faceToward(unit, ally);
      ally.hp = Math.min(ally.maxHp, ally.hp + 11);
      ally.heat = Math.max(0, ally.heat - 3);
      events.push({ type: 'heal', id: ally.id, from: { x: unit.x, y: unit.y }, hp: ally.hp, amount: 11 });
      events.push({ type: 'log', text: unit.name + ' repairs ' + ally.name + ' (+11 hull, −3 heat).' });
    } else {
      events.push({ type: 'log', text: unit.name + ' repair beam finds no ally in range.' });
    }
  }
}

function executeIntent(game, enemy, events) {
  const intent = game.intents[enemy.id];
  if (!intent || intent.kind === 'stunned') {
    if (enemy.emp) { enemy.emp = false; events.push({ type: 'log', text: enemy.name + ' is EMP-stunned and loses its action.' }); }
    return;
  }
  if (intent.path) moveAlong(game, enemy, intent.path, events);
  if (!intent.tiles || !intent.tiles.length) {
    events.push({ type: 'log', text: enemy.name + ' advances.' });
    return;
  }
  faceToward(enemy, intent.tiles[0]);
  const primary = intent.tiles[0];
  const intended = intent.targetId ? byId(game, intent.targetId) : null;
  let struck = 0;
  events.push({
    type: intent.kind === 'mortar' ? 'mortar' : 'enemyShot', id: enemy.id,
    from: { x: enemy.x, y: enemy.y }, tiles: intent.tiles, to: primary,
  });
  for (const t of intent.tiles) {
    const victim = unitAt(game, t.x, t.y);
    if (victim && victim.id !== enemy.id) {
      const p = previewDamage(game, enemy, victim, intent.dmg, enemy);
      applyDamage(game, victim, p.dmg, events, enemy.name);
      struck++;
      events.push({ type: 'log', text: enemy.name + ' strikes ' + victim.name + ' for ' + p.dmg + (victim.side === 'enemy' ? ' (friendly fire!)' : '') + '.' });
    }
    hurtStructure(game, t.x, t.y, intent.dmg, events);
  }
  if (!struck) {
    const why = intended && intended.alive && (intended.x !== primary.x || intended.y !== primary.y)
      ? intended.name + ' vacated the marked tile' : 'the marked tile was empty';
    events.push({ type: 'log', text: enemy.name + ' whiffs — ' + why + '.' });
  }
}

function endRound(game, events) {
  // Hauler drives itself toward the exit gate.
  const hauler = game.units.find((u) => u.side === 'hauler' && u.alive);
  if (hauler) {
    const exit = findTile(game, 'X');
    if (exit) {
      const path = pathToward(game, hauler, exit);
      const steps = moveAlong(game, hauler, path.slice(0, hauler.move + 1), events);
      if (steps) events.push({ type: 'log', text: 'HAULER rumbles ' + steps + ' tile(s) toward the exit.' });
    }
  }
  // Coolant pools and passive venting.
  for (const u of game.units) {
    if (!u.alive || u.side !== 'player') continue;
    if (tileAt(game, u.x, u.y) === '~') {
      u.heat = Math.max(0, u.heat - 3);
      events.push({ type: 'log', text: u.name + ' soaks in coolant (−3 heat).' });
    }
    if (u.heat > u.heatCap) {
      u.shutdown = true;
      events.push({ type: 'overheat', id: u.id });
      events.push({ type: 'log', text: u.name + ' OVERHEATS — shut down next round!' });
    } else {
      u.heat = Math.max(0, u.heat - 1);
    }
  }
  // Hold objective charges.
  if (game.mission.kind === 'hold') {
    const pads = [];
    for (let y = 0; y < BOARD_H; y++) for (let x = 0; x < BOARD_W; x++)
      if (tileAt(game, x, y) === 'R') pads.push({ x, y });
    const held = pads.every((p) => {
      const u = unitAt(game, p.x, p.y);
      return u && u.side === 'player';
    });
    if (held) {
      game.charges++;
      events.push({ type: 'log', text: 'Uplink charges: ' + game.charges + ' / 3.' });
    }
  }
  // Reinforcement waves.
  for (const wave of game.mission.waves || []) {
    if (wave.round === game.round + 1) {
      for (const [kind, x, y] of wave.units) {
        if (!unitAt(game, x, y)) {
          const u = makeUnit('enemy', kind, x, y, 2);
          game.units.push(u);
          events.push({ type: 'spawn', id: u.id });
        }
      }
      events.push({ type: 'log', text: 'Reinforcements enter from the east!' });
    }
  }
  if (checkEnd(game)) return;
  game.round++;
  startRound(game);
}

export function findTile(game, char) {
  for (let y = 0; y < BOARD_H; y++) for (let x = 0; x < BOARD_W; x++)
    if (tileAt(game, x, y) === char) return { x, y };
  return null;
}

// Path toward a goal allowing the goal tile itself (exit) as final step.
export function pathToward(game, unit, goal) {
  const probe = { ...unit, move: 99 };
  const reach = reachable(game, probe, false);
  const entry = reach.get(key(goal.x, goal.y));
  if (entry) return entry.path;
  // Goal blocked by a unit: head for the nearest reachable tile to it.
  let best = null;
  for (const e of reach.values()) {
    const end = e.path[e.path.length - 1];
    const d = dist(end, goal);
    if (!best || d < best.d) best = { d, path: e.path };
  }
  return best ? best.path : [{ x: unit.x, y: unit.y }];
}

export function checkEnd(game) {
  if (game.result) return game.result;
  const rigsAlive = game.units.some((u) => u.side === 'player' && u.alive);
  const hauler = game.units.find((u) => u.side === 'hauler');
  const enemiesAlive = game.units.some((u) => u.side === 'enemy' && u.alive);
  if (!rigsAlive) game.result = 'lost';
  else if (game.mission.kind === 'escort') {
    if (hauler && !hauler.alive) game.result = 'lost';
    else if (hauler && tileAt(game, hauler.x, hauler.y) === 'X') game.result = 'won';
    else if (!enemiesAlive) game.result = 'won';
  } else if (game.mission.kind === 'hold') {
    const wavesDone = (game.mission.waves || []).every((w) => w.round <= game.round);
    if (game.charges >= 3 || (!enemiesAlive && wavesDone)) game.result = 'won';
  } else if (game.mission.kind === 'demolish') {
    if (!findTile(game, 'T')) game.result = 'won';
  }
  if (game.result) game.phase = 'done';
  return game.result;
}

export function defaultOrder(unit) {
  return { dest: { x: unit.x, y: unit.y }, action: 'wait', targetId: null, targetTile: null, dir: null };
}
