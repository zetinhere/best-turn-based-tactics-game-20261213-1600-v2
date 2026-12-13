# IRON CONVOY — simultaneous-planning mech tactics

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/zetinhere/best-turn-based-tactics-game-20261213-1600-v2/rank.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/zetinhere/best-turn-based-tactics-game-20261213-1600-v2/reward.svg)](https://make.fun/c/best-turn-based-tactics-game-20261213-1600)

An original turn-based tactics game for the
[make.fun best turn-based tactics game bounty](https://make.fun/c/best-turn-based-tactics-game-20261213-1600).

Hostiles **telegraph** exactly where they will strike — red marks, mortar
crosses, sniper lines. You queue one order for **each of your four rigs**
(move, fire, ability, brace, vent), then hit **EXECUTE** and everyone
resolves in **speed order**. Damage never rolls dice: previews are exact,
and a shot misses only when its marked tile is vacated or sight breaks —
and the game tells you why.

- **Armor arcs** — front ×0.55, side ×1, **rear ×1.6**; facing wedges show
  the front, so flanking is the whole game.
- **Heat** — firing heats rigs; end a round over the cap and you shut down.
  Brace, vent, or park in coolant.
- **Destructible deck** — crates give cover and block sight, barrels explode
  in a cross and chain, friendly fire is very real.
- **Three missions, three jobs** — escort the self-driving HAULER to the
  exit, hold both relay pads to charge the uplink, demolish the signal
  tower guarded by the JUGGERNAUT. Pick a refit between missions.

## Play

```sh
node serve.ts   # then open http://localhost:8080
```

Or serve `game/` with any static server. No build step, no network
requests, no external assets — all art and sound are generated in code.

- **Mouse** — click a rig, click a blue dot to move, FIRE/ability, click a target
- **Space** execute plan · **Tab / 1–4** select rig · **F** fire · **Q** ability
- **B** brace · **V** vent · **U** undo order · **H** help · **M** mute

## Structure

- `game/src/config.js` — rigs, hostiles, missions, refits (pure data)
- `game/src/engine.js` — pure rules: planning, telegraphs, resolution, AI
- `game/src/render.js` — canvas board, silhouettes, telegraphs, effects
- `game/src/panels.js` — HUD, order cards, previews, overlay screens
- `game/src/main.js` — flow, input, execution playback
- `game/src/audio.js` — synthesized WebAudio SFX
- `tests/logic.test.mjs` — engine tests (`node --test tests/logic.test.mjs`)
