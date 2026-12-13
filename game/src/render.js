// render.js — canvas board for IRON CONVOY: deck, telegraphs, rigs.
// Silhouettes are original vector shapes, one per machine class, with a
// facing wedge so armor arcs read at a glance even in a small screenshot.

import { BOARD_W, BOARD_H } from './config.js';
import { key, tileAt, threatenedTiles, DIRS } from './engine.js';

export const TILE = 64;
export const BOARD_PX_W = BOARD_W * TILE; // 832
export const BOARD_PX_H = BOARD_H * TILE; // 576

const cx = (x) => x * TILE + TILE / 2;
const cy = (y) => y * TILE + TILE / 2;

export function drawBoard(ctx, view) {
  const { game, time } = view;
  ctx.save();
  ctx.fillStyle = '#10151d';
  ctx.fillRect(0, 0, BOARD_PX_W, BOARD_PX_H);
  for (let y = 0; y < BOARD_H; y++)
    for (let x = 0; x < BOARD_W; x++) drawTile(ctx, game, x, y, time);
  drawTelegraphs(ctx, view);
  drawPlans(ctx, view);
  drawReachable(ctx, view);
  // Units sorted by row so southern machines overlap northern ones.
  const units = [...game.units].filter((u) => view.visual.get(u.id)?.alive !== false || u.alive);
  units.sort((a, b) => posOf(view, a).y - posOf(view, b).y);
  for (const u of units) drawUnit(ctx, view, u);
  drawEffects(ctx, view);
  drawFloaters(ctx, view);
  ctx.restore();
}

export function posOf(view, unit) {
  const v = view.visual.get(unit.id);
  return v ? { x: v.x, y: v.y } : { x: unit.x, y: unit.y };
}

function drawTile(ctx, game, x, y, time) {
  const px = x * TILE, py = y * TILE;
  const ch = tileAt(game, x, y);
  const alt = (x + y) % 2 === 0;
  ctx.fillStyle = alt ? '#1b2331' : '#171f2b';
  ctx.fillRect(px, py, TILE, TILE);
  ctx.strokeStyle = 'rgba(120,150,190,0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  // Deck rivets.
  ctx.fillStyle = 'rgba(160,190,230,0.20)';
  for (const [rx, ry] of [[6, 6], [TILE - 6, 6], [6, TILE - 6], [TILE - 6, TILE - 6]]) {
    ctx.beginPath(); ctx.arc(px + rx, py + ry, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  if (ch === '#') {
    ctx.fillStyle = '#39445a'; ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#4a5872'; ctx.fillRect(px + 3, py + 3, TILE - 6, 12);
    ctx.strokeStyle = '#10151d'; ctx.lineWidth = 3;
    ctx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6);
    ctx.strokeStyle = 'rgba(232,163,61,0.75)'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(px + 8, py + TILE - 8); ctx.lineTo(px + 24, py + TILE - 8);
    ctx.moveTo(px + TILE - 24, py + 8); ctx.lineTo(px + TILE - 8, py + 8);
    ctx.stroke();
  } else if (ch === 'C') {
    const s = game.structures[key(x, y)];
    ctx.fillStyle = '#7a5c2e'; ctx.fillRect(px + 7, py + 9, TILE - 14, TILE - 16);
    ctx.fillStyle = '#96733a'; ctx.fillRect(px + 7, py + 9, TILE - 14, 12);
    ctx.strokeStyle = '#4a3717'; ctx.lineWidth = 3;
    ctx.strokeRect(px + 7, py + 9, TILE - 14, TILE - 16);
    ctx.beginPath();
    ctx.moveTo(px + 7, py + 9); ctx.lineTo(px + TILE - 7, py + TILE - 7);
    ctx.moveTo(px + TILE - 7, py + 9); ctx.lineTo(px + 7, py + TILE - 7);
    ctx.stroke();
    if (s && s.hp < s.maxHp) drawStructHp(ctx, px, py, s);
  } else if (ch === 'B') {
    const s = game.structures[key(x, y)];
    const pulse = 0.65 + 0.35 * Math.sin(time / 260 + x);
    ctx.fillStyle = '#8a2f1d';
    roundRect(ctx, px + 16, py + 10, TILE - 32, TILE - 18, 9); ctx.fill();
    ctx.fillStyle = `rgba(255,${Math.floor(120 + 80 * pulse)},40,0.95)`;
    ctx.fillRect(px + 16, py + 26, TILE - 32, 9);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('!', cx(x), py + 24);
    if (s && s.hp < s.maxHp) drawStructHp(ctx, px, py, s);
  } else if (ch === '~') {
    ctx.fillStyle = '#123a4a'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = 'rgba(79,195,232,0.8)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 16 + Math.sin(time / 500 + x + i) * 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + TILE / 2, wy - 6, px + TILE - 8, wy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(190,240,255,0.9)';
    ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('COOLANT', cx(x), py + TILE - 6);
  } else if (ch === 'S') {
    ctx.fillStyle = '#4a4238';
    for (const [ox, oy, r] of [[18, 40, 13], [38, 34, 16], [48, 46, 11], [28, 26, 9]]) {
      ctx.beginPath(); ctx.arc(px + ox, py + oy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#6a5f4e';
    ctx.beginPath(); ctx.arc(px + 36, py + 30, 9, 0, Math.PI * 2); ctx.fill();
  } else if (ch === 'R') {
    const glow = 0.55 + 0.45 * Math.sin(time / 340);
    ctx.strokeStyle = `rgba(79,232,160,${glow})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx(x), cy(y), 24, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(79,232,160,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx(x), cy(y), 15, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#b8ffd9';
    ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('RELAY', cx(x), py + TILE - 5);
  } else if (ch === 'X') {
    ctx.fillStyle = '#14351f'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#4fe88a'; ctx.lineWidth = 4;
    ctx.strokeRect(px + 5, py + 5, TILE - 10, TILE - 10);
    ctx.fillStyle = '#b8ffd0';
    ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('EXIT', cx(x), cy(y) + 2);
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText('>>>', cx(x), cy(y) + 22);
  } else if (ch === 'T') {
    const s = game.structures[key(x, y)];
    ctx.fillStyle = '#2a2f45'; ctx.fillRect(px + 10, py + 22, TILE - 20, TILE - 24);
    ctx.strokeStyle = '#e05252'; ctx.lineWidth = 3;
    ctx.strokeRect(px + 10, py + 22, TILE - 20, TILE - 24);
    ctx.strokeStyle = '#c9d4e8'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx(x), py + 24); ctx.lineTo(cx(x), py + 4); ctx.stroke();
    const blink = Math.sin(time / 220) > 0;
    ctx.fillStyle = blink ? '#ff4040' : '#7a1d1d';
    ctx.beginPath(); ctx.arc(cx(x), py + 6, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,80,80,${blink ? 0.7 : 0.15})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx(x), py + 6, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffd9d9';
    ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TOWER', cx(x), py + TILE - 5);
    if (s) drawStructHp(ctx, px, py + 8, s);
  }
}

function drawStructHp(ctx, px, py, s) {
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(px + 8, py + 2, TILE - 16, 7);
  ctx.fillStyle = '#e8a33d';
  ctx.fillRect(px + 9, py + 3, (TILE - 18) * Math.max(0, s.hp / s.maxHp), 5);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Red telegraphs: exactly where hostiles will strike. Never hide the board:
// hatched translucent fill + bold corner brackets + damage number.
function drawTelegraphs(ctx, view) {
  const { game, time } = view;
  if (game.phase !== 'plan') return;
  const threatened = threatenedTiles(game);
  const pulse = 0.16 + 0.07 * Math.sin(time / 240);
  for (const [k, dmg] of threatened) {
    const [x, y] = k.split(',').map(Number);
    const px = x * TILE, py = y * TILE;
    ctx.fillStyle = `rgba(255,45,45,${pulse})`;
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = 'rgba(255,70,70,0.95)';
    ctx.lineWidth = 3;
    const c = 13;
    for (const [ox, oy, sx, sy] of [[3, 3, 1, 1], [TILE - 3, 3, -1, 1], [3, TILE - 3, 1, -1], [TILE - 3, TILE - 3, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(px + ox + sx * c, py + oy);
      ctx.lineTo(px + ox, py + oy);
      ctx.lineTo(px + ox, py + oy + sy * c);
      ctx.stroke();
    }
    // Crosshair.
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx(x), cy(y), 9, 0, Math.PI * 2);
    ctx.moveTo(cx(x) - 14, cy(y)); ctx.lineTo(cx(x) - 5, cy(y));
    ctx.moveTo(cx(x) + 5, cy(y)); ctx.lineTo(cx(x) + 14, cy(y));
    ctx.stroke();
    ctx.fillStyle = '#ffb3b3';
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('-' + dmg, px + TILE - 5, py + 15);
  }
  // Dashed ghost where each hostile intends to move, dotted line to its mark.
  for (const intent of Object.values(game.intents)) {
    const enemy = game.units.find((u) => u.id === intent.unitId);
    if (!enemy || !enemy.alive || !intent.dest) continue;
    if (intent.dest.x !== enemy.x || intent.dest.y !== enemy.y) {
      ctx.strokeStyle = 'rgba(255,120,120,0.75)';
      ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.strokeRect(intent.dest.x * TILE + 7, intent.dest.y * TILE + 7, TILE - 14, TILE - 14);
      ctx.setLineDash([]);
    }
    if (intent.tiles && intent.tiles.length) {
      ctx.strokeStyle = 'rgba(255,70,70,0.35)';
      ctx.lineWidth = 2; ctx.setLineDash([3, 6]);
      ctx.beginPath();
      ctx.moveTo(cx(intent.dest.x), cy(intent.dest.y));
      ctx.lineTo(cx(intent.tiles[0].x), cy(intent.tiles[0].y));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

// Planned rig orders: colored path, destination ring, target line.
function drawPlans(ctx, view) {
  const { game } = view;
  if (game.phase !== 'plan') return;
  for (const unit of game.units) {
    if (unit.side !== 'player' || !unit.alive) continue;
    const order = game.orders[unit.id];
    if (!order) continue;
    const dest = order.dest || unit;
    if (dest.x !== unit.x || dest.y !== unit.y) {
      ctx.strokeStyle = unit.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx(unit.x), cy(unit.y));
      ctx.lineTo(cx(dest.x), cy(unit.y));
      ctx.lineTo(cx(dest.x), cy(dest.y));
      ctx.stroke();
      ctx.fillStyle = unit.color;
      ctx.beginPath(); ctx.arc(cx(dest.x), cy(dest.y), 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0c1017'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx(dest.x), cy(dest.y), 7, 0, Math.PI * 2); ctx.stroke();
    }
    const target = order.targetId
      ? game.units.find((u) => u.id === order.targetId)
      : order.targetTile;
    if (target && (order.action === 'fire' || order.action === 'ability')) {
      ctx.strokeStyle = order.action === 'ability' ? '#ffd94f' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(cx(dest.x), cy(dest.y));
      ctx.lineTo(cx(target.x), cy(target.y));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffd94f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(target.x), cy(target.y), 20, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

function drawReachable(ctx, view) {
  const { game, reachableSet, selectedId, hover } = view;
  if (game.phase !== 'plan' || !reachableSet) return;
  const unit = game.units.find((u) => u.id === selectedId);
  if (!unit) return;
  for (const k of reachableSet.keys()) {
    const [x, y] = k.split(',').map(Number);
    if (x === unit.x && y === unit.y) continue;
    ctx.fillStyle = 'rgba(120,220,255,0.5)';
    ctx.beginPath(); ctx.arc(cx(x), cy(y), 5, 0, Math.PI * 2); ctx.fill();
  }
  if (hover && reachableSet.has(key(hover.x, hover.y))) {
    ctx.strokeStyle = '#bfeaff'; ctx.lineWidth = 3;
    ctx.strokeRect(hover.x * TILE + 3, hover.y * TILE + 3, TILE - 6, TILE - 6);
  }
}

function drawUnit(ctx, view, unit) {
  const v = view.visual.get(unit.id) || unit;
  if (!v.alive && unit.side !== 'hauler') {
    // Wreck: dark husk so the map tells the story.
    ctx.fillStyle = 'rgba(30,32,38,0.85)';
    ctx.beginPath(); ctx.arc(cx(unit.x), cy(unit.y), 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,150,160,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx(unit.x) - 10, cy(unit.y) - 10); ctx.lineTo(cx(unit.x) + 10, cy(unit.y) + 10);
    ctx.moveTo(cx(unit.x) + 10, cy(unit.y) - 10); ctx.lineTo(cx(unit.x) - 10, cy(unit.y) + 10);
    ctx.stroke();
    return;
  }
  const px = cx(v.x), py = cy(v.y);
  const facing = v.facing ?? unit.facing;
  const [fx, fy] = DIRS[facing];
  // Shadow + selection ring.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(px, py + 20, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
  if (view.selectedId === unit.id && view.game.phase === 'plan') {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    ctx.setLineDash([8, 5]);
    ctx.beginPath(); ctx.arc(px, py, 29, view.time / 400, view.time / 400 + Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Facing wedge = front armor arc.
  ctx.fillStyle = unit.side === 'enemy' ? 'rgba(255,90,90,0.35)' : 'rgba(120,220,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(px, py);
  const baseAngle = Math.atan2(fy, fx);
  ctx.arc(px, py, 30, baseAngle - 0.65, baseAngle + 0.65);
  ctx.closePath(); ctx.fill();

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(baseAngle);
  drawSilhouette(ctx, unit);
  ctx.restore();

  if (tileAt(view.game, unit.x, unit.y) === 'R') {
    ctx.strokeStyle = 'rgba(79,232,160,0.95)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(px, py, 31, 0, Math.PI * 2); ctx.stroke();
  }
  if (v.shield > 0) {
    ctx.strokeStyle = 'rgba(110,200,255,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py, 26, -0.4, Math.PI + 0.4); ctx.stroke();
  }
  if (unit.shutdown || v.shutdown) label(ctx, px, py - 34, 'SHUT DOWN', '#ffb3b3');
  else if (unit.emp) label(ctx, px, py - 34, 'EMP', '#ffe14f');

  // Name + HP bar + heat pips.
  label(ctx, px, py + 40, unit.name, unit.side === 'enemy' ? '#ffb3b3' : '#eaf4ff');
  const hp = Math.max(0, v.hp ?? unit.hp);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(px - 24, py + 24, 48, 8);
  ctx.fillStyle = hp / unit.maxHp > 0.45 ? '#4fe88a' : hp / unit.maxHp > 0.22 ? '#ffd94f' : '#ff5a5a';
  ctx.fillRect(px - 23, py + 25, 46 * (hp / unit.maxHp), 6);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(hp + '/' + unit.maxHp, px, py + 31);
  if (unit.side === 'player') {
    const heat = v.heat ?? unit.heat;
    for (let i = 0; i < unit.heatCap; i++) {
      ctx.fillStyle = i < heat ? (heat > unit.heatCap - 2 ? '#ff4040' : '#ff9a3c') : 'rgba(255,255,255,0.22)';
      ctx.fillRect(px - unit.heatCap * 4 + i * 8, py - 32, 6, 5);
    }
  }
}

function label(ctx, x, y, text, color) {
  ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  const w = ctx.measureText(text).width + 8;
  ctx.fillStyle = 'rgba(5,8,13,0.72)';
  ctx.fillRect(x - w / 2, y - 10, w, 14);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 1);
}

// One distinct silhouette per class, drawn facing +x.
function drawSilhouette(ctx, unit) {
  const c = unit.color, d = unit.dark;
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#0c1017';
  const body = (w, h, r = 7) => { roundRect(ctx, -w / 2, -h / 2, w, h, r); ctx.fillStyle = c; ctx.fill(); ctx.stroke(); };
  const barrel = (x1, y1, x2, y2, w = 6) => {
    ctx.strokeStyle = d; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#0c1017'; ctx.lineWidth = 2.5;
  };
  const eye = (x, y, r = 4, col = '#fff6d9') => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0c1017'; ctx.lineWidth = 1.5; ctx.stroke();
  };
  switch (unit.kind) {
    case 'bulwark': // broad shield plate + siege cannon
      barrel(8, 0, 30, 0, 9); body(34, 42, 9);
      ctx.fillStyle = d; roundRect(ctx, 8, -24, 12, 48, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff2d9'; ctx.fillRect(12, -4, 5, 8);
      ctx.fillStyle = '#2a1c08'; roundRect(ctx, -12, -13, 14, 26, 5); ctx.fill();
      ctx.fillStyle = '#ffe9b8'; ctx.fillRect(-9, -10, 8, 20);
      break;
    case 'lancer': // slim hull, very long rail
      barrel(6, 0, 36, 0, 5);
      ctx.fillStyle = '#bfeaff'; ctx.fillRect(20, -5, 4, 10); ctx.fillRect(28, -5, 4, 10);
      body(30, 24, 8); eye(2, 0, 5, '#bfeaff');
      ctx.fillStyle = d;
      ctx.beginPath(); ctx.moveTo(-14, -12); ctx.lineTo(-24, -20); ctx.lineTo(-10, -4); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-14, 12); ctx.lineTo(-24, 20); ctx.lineTo(-10, 4); ctx.closePath(); ctx.fill();
      break;
    case 'wasp': // twin repeaters, swept wings
      barrel(10, -9, 27, -9, 5); barrel(10, 9, 27, 9, 5);
      ctx.fillStyle = d;
      ctx.beginPath(); ctx.moveTo(-4, -8); ctx.lineTo(-22, -24); ctx.lineTo(-8, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(-22, 24); ctx.lineTo(-8, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      body(28, 22, 10); eye(5, 0, 5, '#f4ffd9');
      break;
    case 'tender': // round hull, repair arms, cross
      barrel(8, -13, 24, -18, 5); barrel(8, 13, 24, 18, 5);
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-3, -10, 6, 20); ctx.fillRect(-10, -3, 20, 6);
      eye(11, 0, 3.5);
      break;
    case 'hauler': // cargo sled with crates
      body(40, 34, 6);
      ctx.fillStyle = '#8a7d5a'; ctx.fillRect(-16, -13, 20, 26); ctx.strokeRect(-16, -13, 20, 26);
      ctx.fillStyle = '#6a5f45'; ctx.fillRect(-13, -10, 14, 9); ctx.fillRect(-13, 2, 14, 9);
      ctx.fillStyle = '#2a2f3a';
      for (const wy of [-15, 15]) { ctx.beginPath(); ctx.arc(12, wy, 6, 0, Math.PI * 2); ctx.fill(); }
      eye(15, 0, 4, '#ffe9b8');
      break;
    case 'skitter': // six legs, mandibles
      ctx.strokeStyle = d; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.moveTo(-8 + i * 8, s * 8);
        ctx.lineTo(-14 + i * 11, s * 24); ctx.stroke();
      }
      ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      barrel(14, -6, 26, -11, 4); barrel(14, 6, 26, 11, 4);
      eye(8, -5, 3.5, '#ffd9d9'); eye(8, 5, 3.5, '#ffd9d9');
      break;
    case 'gunner': // boxy turret, twin barrels
      barrel(10, -6, 29, -6, 6); barrel(10, 6, 29, 6, 6);
      body(32, 32, 6);
      ctx.fillStyle = d; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      eye(4, 0, 4.5, '#ffe1c9');
      break;
    case 'mortar': // fat hull, huge upward tube
      body(34, 36, 10);
      ctx.fillStyle = d; ctx.beginPath(); ctx.arc(2, 0, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0c1017'; ctx.beginPath(); ctx.arc(2, 0, 8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e8b8ff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(2, 0, 11, 0, Math.PI * 2); ctx.stroke();
      break;
    case 'sniper': // needle hull, longest barrel, scope
      barrel(8, 0, 38, 0, 4);
      body(30, 18, 8);
      ctx.fillStyle = d; ctx.fillRect(-2, -11, 12, 6); ctx.strokeRect(-2, -11, 12, 6);
      eye(6, 0, 4, '#fff6b8');
      break;
    case 'drone': // small rotor disc
      ctx.strokeStyle = d; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.stroke();
      for (const a of [0.6, 2.7, 4.8]) {
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); ctx.stroke();
      }
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      eye(4, 0, 4, '#ffe1e1');
      break;
    case 'juggernaut': // huge plated boss, triple cannon
      barrel(14, -11, 36, -11, 8); barrel(16, 0, 40, 0, 10); barrel(14, 11, 36, 11, 8);
      body(44, 52, 10);
      ctx.fillStyle = d; roundRect(ctx, 10, -28, 14, 56, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd9c9';
      for (const sy of [-18, 0, 18]) ctx.fillRect(15, sy - 3, 5, 6);
      eye(-6, -12, 5, '#ffd9d9'); eye(-6, 12, 5, '#ffd9d9');
      ctx.fillStyle = d;
      ctx.beginPath(); ctx.moveTo(-20, -20); ctx.lineTo(-30, -28); ctx.lineTo(-14, -10); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-20, 20); ctx.lineTo(-30, 28); ctx.lineTo(-14, 10); ctx.closePath(); ctx.fill();
      break;
    default:
      body(30, 30, 8); eye(4, 0);
  }
}

function drawEffects(ctx, view) {
  for (const fx of view.effects) {
    const t = fx.t; // 0..1 progress
    if (fx.kind === 'tracer' || fx.kind === 'beam') {
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = fx.kind === 'beam' ? 6 : 3.5;
      ctx.globalAlpha = 1 - t * 0.6;
      ctx.beginPath();
      ctx.moveTo(cx(fx.from.x), cy(fx.from.y));
      const endX = cx(fx.from.x) + (cx(fx.to.x) - cx(fx.from.x)) * Math.min(1, t * 2.2);
      const endY = cy(fx.from.y) + (cy(fx.to.y) - cy(fx.from.y)) * Math.min(1, t * 2.2);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (t > 0.4) {
        ctx.fillStyle = fx.hit ? '#ffd94f' : 'rgba(200,220,255,0.8)';
        ctx.beginPath(); ctx.arc(cx(fx.to.x), cy(fx.to.y), 6 + t * 8, 0, Math.PI * 2); ctx.fill();
      }
    } else if (fx.kind === 'boom') {
      const r = 12 + t * 46;
      ctx.fillStyle = `rgba(255,${Math.floor(170 - t * 110)},40,${0.75 * (1 - t)})`;
      ctx.beginPath(); ctx.arc(cx(fx.x), cy(fx.y), r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,240,200,${0.9 * (1 - t)})`;
      ctx.beginPath(); ctx.arc(cx(fx.x), cy(fx.y), r * 0.45, 0, Math.PI * 2); ctx.fill();
    } else if (fx.kind === 'ring') {
      ctx.strokeStyle = fx.color; ctx.lineWidth = 4;
      ctx.globalAlpha = 1 - t;
      ctx.beginPath(); ctx.arc(cx(fx.x), cy(fx.y), 14 + t * (fx.radius || 70), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'mortarShell') {
      const x = cx(fx.from.x) + (cx(fx.to.x) - cx(fx.from.x)) * t;
      const y = cy(fx.from.y) + (cy(fx.to.y) - cy(fx.from.y)) * t - Math.sin(t * Math.PI) * 90;
      ctx.fillStyle = '#e8b8ff';
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(232,184,255,0.5)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(fx.to.x), cy(fx.to.y), 16, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

function drawFloaters(ctx, view) {
  for (const f of view.floaters) {
    ctx.font = 'bold 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.globalAlpha = Math.max(0, 1 - f.t);
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    const y = cy(f.y) - 26 - f.t * 34;
    ctx.strokeText(f.text, cx(f.x), y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, cx(f.x), y);
    ctx.globalAlpha = 1;
  }
}
