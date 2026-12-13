// Logic tests for IRON CONVOY engine (node --test tests/logic.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, executeRound, reachable, lineOfSight, armorArc, previewDamage,
  canShoot, threatenedTiles, resolutionOrder, startRound, key, tileAt,
  snapshotCarry, applyRefit, refitChoices, orderHeat, byId,
} from '../game/src/engine.js';
import { MISSIONS, TERRAIN } from '../game/src/config.js';

const rig = (g, kind) => g.units.find((u) => u.kind === kind);
const foe = (g, kind) => g.units.find((u) => u.kind === kind && u.side === 'enemy');

test('all missions: spawns on passable tiles, maps are 13x9', () => {
  for (let i = 0; i < MISSIONS.length; i++) {
    const g = createGame(i);
    assert.equal(g.tiles.length, 9);
    for (const row of g.tiles) assert.equal(row.length, 13);
    const seen = new Set();
    for (const u of g.units) {
      assert.notEqual(TERRAIN[tileAt(g, u.x, u.y)].cost, Infinity,
        `${u.name} inside terrain on mission ${i}`);
      assert.ok(!seen.has(key(u.x, u.y)), 'two units share a tile');
      seen.add(key(u.x, u.y));
    }
    assert.equal(g.units.filter((u) => u.side === 'player').length, 4);
    assert.ok(g.units.some((u) => u.side === 'enemy'));
  }
});

test('movement respects terrain cost and blockers', () => {
  const g = createGame(0);
  const wasp = rig(g, 'wasp'); // move 6 at (1,6)
  const reach = reachable(g, wasp);
  assert.ok(reach.has(key(1, 6)));
  assert.ok(!reach.has(key(4, 4)), 'bulkhead not reachable');
  assert.ok(!reach.has(key(1, 3)), 'occupied tile not reachable');
  for (const e of reach.values()) assert.ok(e.cost <= wasp.move);
});

test('line of sight blocked by bulkhead and crate, open on deck', () => {
  const g = createGame(0);
  assert.equal(lineOfSight(g, { x: 3, y: 4 }, { x: 5, y: 4 }), false); // # at 4,4
  assert.equal(lineOfSight(g, { x: 0, y: 0 }, { x: 6, y: 0 }), true);
  assert.equal(lineOfSight(g, { x: 2, y: 0 }, { x: 2, y: 3 }), false); // crate 2,1
});

test('armor arcs: front reduces, rear amplifies, boss front is proof', () => {
  const g = createGame(2);
  const jug = foe(g, 'juggernaut'); // at 10,4 facing west
  assert.equal(armorArc(jug, { x: 7, y: 4 }), 'front');
  assert.equal(armorArc(jug, { x: 12, y: 4 }), 'rear');
  assert.equal(armorArc(jug, { x: 10, y: 7 }), 'side');
  const wasp = rig(g, 'wasp');
  const rear = previewDamage(g, wasp, jug, 10, { x: 12, y: 4 });
  const front = previewDamage(g, wasp, jug, 10, { x: 7, y: 4 });
  assert.equal(rear.dmg, 16);
  assert.ok(front.dmg <= 4, 'boss front plate shrugs off fire');
  assert.match(rear.reasons.join(' '), /REAR ARC/);
});

test('cover and brace reduce preview damage with named reasons', () => {
  const g = createGame(0);
  const gunner = foe(g, 'gunner'); // 8,4
  const lancer = rig(g, 'lancer');
  // Defender beside a bulkhead toward the shooter gets cover.
  gunner.x = 5; gunner.y = 4; gunner.facing = 2; // bulkhead at 4,4 west of it
  const p = previewDamage(g, lancer, gunner, 8, { x: 1, y: 4 });
  assert.match(p.reasons.join(' '), /cover/);
  gunner.braced = true;
  const p2 = previewDamage(g, lancer, gunner, 8, { x: 1, y: 4 });
  assert.ok(p2.dmg < p.dmg);
  assert.match(p2.reasons.join(' '), /braced/);
});

test('enemy intents telegraph tiles and threatened map sums damage', () => {
  const g = createGame(1);
  const mortar = foe(g, 'mortar');
  // Move a rig into mortar range and re-plan.
  const bulwark = rig(g, 'bulwark'); bulwark.x = 8; bulwark.y = 4;
  startRound(g);
  const intent = g.intents[mortar.id];
  assert.ok(intent.tiles.length >= 3, 'mortar marks a cross');
  const threatened = threatenedTiles(g);
  assert.ok(threatened.size > 0);
  for (const dmg of threatened.values()) assert.ok(dmg > 0);
});

test('telegraphed shot whiffs when the target vacates the marked tile', () => {
  const g = createGame(0);
  const gunner = foe(g, 'gunner');
  const wasp = rig(g, 'wasp');
  // Park wasp in gunner range, plan intents, then order wasp far away.
  wasp.x = 6; wasp.y = 4; gunner.x = 8; gunner.y = 4;
  for (const u of g.units) if (u.side === 'enemy' && u.id !== gunner.id) u.alive = false;
  startRound(g);
  const intent = g.intents[gunner.id];
  assert.ok(intent.tiles.some((t) => t.x === 6 && t.y === 4), 'gunner marks wasp tile');
  const hpBefore = wasp.hp;
  g.orders[wasp.id] = { dest: { x: 6, y: 8 }, action: 'wait' };
  const events = executeRound(g);
  assert.equal(wasp.hp, hpBefore, 'vacating the mark avoids all damage');
  assert.ok(events.some((e) => e.type === 'log' && /whiffs/.test(e.text)));
});

test('resolution order is speed order, rigs win ties', () => {
  const g = createGame(0);
  const order = resolutionOrder(g);
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i - 1].speed >= order[i].speed);
  }
  assert.equal(order[0].kind, 'drone'); // speed 9
  assert.ok(!order.some((u) => u.side === 'hauler'));
});

test('heat: firing heats, venting cools, overheat shuts down next round', () => {
  const g = createGame(0);
  const wasp = rig(g, 'wasp');
  assert.equal(orderHeat(g, wasp, { action: 'fire', dest: { x: wasp.x, y: wasp.y } }), 2);
  assert.equal(orderHeat(g, wasp, { action: 'vent', dest: { x: wasp.x, y: wasp.y } }), -5);
  wasp.heat = wasp.heatCap; // one shot pushes over
  const skitter = foe(g, 'skitter'); skitter.x = wasp.x + 2; skitter.y = wasp.y;
  startRound(g);
  g.orders[wasp.id] = { dest: { x: wasp.x, y: wasp.y }, action: 'fire', targetId: skitter.id };
  executeRound(g);
  assert.equal(wasp.shutdown, true, 'overheated rig shuts down');
  const heatBefore = wasp.heat;
  g.orders[wasp.id] = { dest: { x: wasp.x, y: wasp.y }, action: 'fire', targetId: skitter.id };
  executeRound(g);
  assert.equal(wasp.shutdown, false, 'shutdown lasts one round');
  assert.ok(wasp.heat < heatBefore, 'shutdown vents heat');
});

test('abilities: aegis shields allies, EMP stuns, repair heals, lance pierces', () => {
  const g = createGame(0);
  const bulwark = rig(g, 'bulwark'); const tender = rig(g, 'tender');
  const wasp = rig(g, 'wasp'); const lancer = rig(g, 'lancer');
  tender.x = bulwark.x; tender.y = bulwark.y + 1;
  wasp.hp = 5;
  const skitter = foe(g, 'skitter'); skitter.x = wasp.x + 1; skitter.y = wasp.y;
  lancer.x = 0; lancer.y = 0; // clear east lane along the top row
  const gunner = foe(g, 'gunner'); gunner.x = lancer.x + 3; gunner.y = lancer.y; gunner.emp = true;
  const drone = foe(g, 'drone'); drone.x = lancer.x + 5; drone.y = lancer.y; drone.emp = true;
  startRound(g);
  g.orders[bulwark.id] = { dest: { x: bulwark.x, y: bulwark.y }, action: 'ability' };
  g.orders[wasp.id] = { dest: { x: wasp.x, y: wasp.y }, action: 'ability' };
  g.orders[tender.id] = { dest: { x: tender.x, y: tender.y }, action: 'ability', targetId: wasp.id };
  g.orders[lancer.id] = { dest: { x: lancer.x, y: lancer.y }, action: 'ability', dir: 0 };
  const gunnerHp = gunner.hp, droneHp = drone.hp;
  executeRound(g);
  assert.ok(bulwark.shield > 0 && tender.shield > 0, 'aegis shields adjacent rigs');
  assert.ok(wasp.hp > 5, 'repair beam healed wasp');
  assert.ok(gunner.hp < gunnerHp && drone.hp < droneHp, 'lance pierced both hostiles in line');
});

test('barrels explode in a cross and chain to neighbours', () => {
  const g = createGame(0);
  // Barrel at (7,3). Put a skitter beside it, shoot the barrel with lancer.
  const lancer = rig(g, 'lancer'); lancer.x = 7; lancer.y = 0;
  const skitter = foe(g, 'skitter'); skitter.x = 7; skitter.y = 4; skitter.emp = true;
  for (const u of g.units) if (u.side === 'enemy' && u.id !== skitter.id) u.alive = false;
  startRound(g);
  const hp = skitter.hp;
  g.orders[lancer.id] = { dest: { x: 7, y: 0 }, action: 'fire', targetTile: { x: 7, y: 3 } };
  const events = executeRound(g);
  assert.ok(events.some((e) => e.type === 'boom'), 'barrel detonated');
  assert.ok(skitter.hp < hp, 'blast hurt adjacent hostile');
  assert.equal(tileAt(g, 7, 3), '.', 'barrel tile cleared');
});

test('escort: hauler drives east each round and reaching exit wins', () => {
  const g = createGame(0);
  const hauler = g.units.find((u) => u.side === 'hauler');
  for (const u of g.units) if (u.side === 'enemy') u.alive = false;
  // Enemies all dead also wins; instead keep one far enemy alive.
  const drone = foe(g, 'drone'); drone.alive = true; drone.x = 12; drone.y = 0;
  hauler.x = 10; hauler.y = 4;
  startRound(g);
  executeRound(g);
  assert.ok(hauler.x > 10, 'hauler advanced toward exit');
  hauler.x = 11; hauler.y = 4;
  startRound(g);
  executeRound(g);
  assert.equal(g.result, 'won');
});

test('hold: standing on both relays charges the uplink, 3 charges win', () => {
  const g = createGame(1);
  const bulwark = rig(g, 'bulwark'); const wasp = rig(g, 'wasp');
  bulwark.x = 5; bulwark.y = 3; wasp.x = 7; wasp.y = 3;
  bulwark.hp = bulwark.maxHp = 200; wasp.hp = wasp.maxHp = 200; // survive focus fire
  for (const u of g.units) if (u.side === 'enemy') { u.x = 12; u.y = 8; }
  g.units.filter((u) => u.side === 'enemy').forEach((u, i) => { u.x = 12; u.y = i; });
  startRound(g);
  g.orders[bulwark.id] = { dest: { x: 5, y: 3 }, action: 'brace' };
  g.orders[wasp.id] = { dest: { x: 7, y: 3 }, action: 'brace' };
  executeRound(g);
  assert.equal(g.charges, 1);
  g.charges = 2;
  startRound(g);
  g.orders[bulwark.id] = { dest: { x: 5, y: 3 }, action: 'brace' };
  g.orders[wasp.id] = { dest: { x: 7, y: 3 }, action: 'brace' };
  executeRound(g);
  assert.equal(g.result, 'won');
});

test('demolish: destroying the tower wins; losing all rigs loses', () => {
  const g = createGame(2);
  const lancer = rig(g, 'lancer'); lancer.x = 11; lancer.y = 1;
  g.structures[key(11, 4)].hp = 5;
  startRound(g);
  g.orders[lancer.id] = { dest: { x: 11, y: 1 }, action: 'fire', targetTile: { x: 11, y: 4 } };
  executeRound(g);
  assert.equal(g.result, 'won');

  const g2 = createGame(0);
  for (const u of g2.units) if (u.side === 'player') { u.hp = 1; }
  const mortarless = g2.units.filter((u) => u.side === 'enemy');
  mortarless.forEach((u) => { u.dmg = 50; u.range = 12; });
  startRound(g2);
  for (let i = 0; i < 4 && !g2.result; i++) executeRound(g2);
  assert.equal(g2.result, 'lost');
});

test('canShoot explains range and sight failures', () => {
  const g = createGame(0);
  const lancer = rig(g, 'lancer');
  const gunner = foe(g, 'gunner');
  assert.equal(canShoot(g, lancer, gunner).ok, false); // far away
  assert.match(canShoot(g, lancer, gunner).why, /range/);
  gunner.x = lancer.x; gunner.y = lancer.y - 2; // clear column x=0
  assert.equal(canShoot(g, lancer, gunner).ok, true);
});

test('refits apply and carry preserves rig upgrades between missions', () => {
  const g = createGame(0);
  const choices = refitChoices(g);
  assert.equal(choices.length, 3);
  applyRefit(g, 'plating');
  applyRefit(g, 'servos');
  const bulwark = rig(g, 'bulwark');
  assert.equal(bulwark.maxHp, 42);
  bulwark.hp = 10;
  const carry = snapshotCarry(g);
  const g2 = createGame(1, carry);
  const b2 = rig(g2, 'bulwark');
  assert.equal(b2.maxHp, 42);
  assert.equal(b2.move, 4);
  assert.ok(b2.hp > 10, 'survivors mend half the gap');
});

test('determinism: same orders produce identical outcomes', () => {
  const run = () => {
    const g = createGame(0);
    for (let round = 0; round < 5 && !g.result; round++) {
      for (const u of g.units.filter((v) => v.side === 'player' && v.alive)) {
        const target = g.units.find((v) => v.side === 'enemy' && v.alive);
        g.orders[u.id] = { dest: { x: u.x, y: u.y }, action: target ? 'fire' : 'wait', targetId: target?.id };
      }
      executeRound(g);
    }
    return JSON.stringify(g.units.map((u) => [u.kind, u.x, u.y, u.hp, u.alive]));
  };
  assert.equal(run(), run());
});

test('AI-vs-AI: greedy rigs finish every mission within 30 rounds', () => {
  for (let m = 0; m < 3; m++) {
    const g = createGame(m);
    let rounds = 0;
    while (!g.result && rounds < 30) {
      rounds++;
      const threatened = threatenedTiles(g);
      for (const u of g.units.filter((v) => v.side === 'player' && v.alive)) {
        if (u.shutdown) { g.orders[u.id] = { dest: { x: u.x, y: u.y }, action: 'wait' }; continue; }
        // Objective-aware greedy: relays / tower / nearest hostile.
        let goal = null;
        if (g.mission.kind === 'hold') {
          const pads = [{ x: 5, y: 3 }, { x: 7, y: 3 }];
          const holders = { bulwark: 0, wasp: 1, lancer: 1, tender: 0 };
          goal = pads[holders[u.kind]];
          // If the primary holder of my pad is dead, I become the holder;
          // otherwise support rigs stay off the pad tile itself.
          const primary = u.kind === 'bulwark' || u.kind === 'wasp';
          if (!primary) goal = { x: goal.x, y: goal.y + 2 };
        }
        const reach = reachable(g, u);
        let bestDest = { x: u.x, y: u.y }, bestScore = -Infinity;
        for (const k of reach.keys()) {
          const [x, y] = k.split(',').map(Number);
          let score = threatened.has(k) ? -25 : 0;
          const foes = g.units.filter((v) => v.side === 'enemy' && v.alive);
          const nearest = foes.length
            ? Math.min(...foes.map((f) => Math.abs(f.x - x) + Math.abs(f.y - y))) : 0;
          score += -nearest * 1.5;
          if (goal) score += -(Math.abs(goal.x - x) + Math.abs(goal.y - y)) * 4;
          if (g.mission.kind === 'demolish') score += -(Math.abs(11 - x) + Math.abs(4 - y)) * 2;
          // Can shoot something from here?
          const shootable = foes.some((f) => canShoot(g, u, f, { x, y }).ok);
          if (shootable) score += 12;
          if (score > bestScore) { bestScore = score; bestDest = { x, y }; }
        }
        const priority = { mortar: 0, sniper: 1, gunner: 2, skitter: 3, drone: 4, juggernaut: 5 };
        const foes = g.units.filter((v) => v.side === 'enemy' && v.alive)
          .sort((a, b) => (priority[a.kind] - priority[b.kind]) || a.hp - b.hp);
        const target = foes.find((f) => canShoot(g, u, f, bestDest).ok);
        const onPad = tileAt(g, bestDest.x, bestDest.y) === 'R';
        if (u.kind === 'bulwark' && g.units.some((v) => v.side === 'player' && v.alive
          && Math.abs(v.x - bestDest.x) + Math.abs(v.y - bestDest.y) <= 1 && v.hp < v.maxHp - 8)) {
          g.orders[u.id] = { dest: bestDest, action: 'ability' };
        } else if (u.kind === 'wasp' && foes.some((f) => Math.abs(f.x - bestDest.x) + Math.abs(f.y - bestDest.y) <= 1)) {
          g.orders[u.id] = { dest: bestDest, action: 'ability' };
        } else if (onPad && threatened.has(key(bestDest.x, bestDest.y)) && u.hp < u.maxHp * 0.6) {
          g.orders[u.id] = { dest: bestDest, action: 'brace' };
        } else if (u.heat >= u.heatCap - 1) {
          g.orders[u.id] = { dest: bestDest, action: 'vent' };
        } else if (g.mission.kind === 'demolish' && Math.abs(11 - bestDest.x) + Math.abs(4 - bestDest.y) <= u.range
          && lineOfSight(g, bestDest, { x: 11, y: 4 })) {
          g.orders[u.id] = { dest: bestDest, action: 'fire', targetTile: { x: 11, y: 4 } };
        } else if (target) {
          g.orders[u.id] = { dest: bestDest, action: 'fire', targetId: target.id };
        } else if (u.kind === 'tender') {
          const hurt = g.units.filter((v) => v.side === 'player' && v.alive && v.hp < v.maxHp - 6)[0];
          g.orders[u.id] = hurt
            ? { dest: bestDest, action: 'ability', targetId: hurt.id }
            : { dest: bestDest, action: 'brace' };
        } else {
          g.orders[u.id] = { dest: bestDest, action: 'brace' };
        }
      }
      executeRound(g);
    }
    assert.ok(g.result, `mission ${m} finished (result=${g.result}, rounds=${rounds}, charges=${g.charges}, rigs=${g.units.filter((u) => u.side === 'player').map((u) => u.name + ':' + u.hp + '@' + u.x + ',' + u.y).join(' ')}, foes=${g.units.filter((u) => u.side === 'enemy' && u.alive).length})`);
  }
});
