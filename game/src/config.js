// config.js — rigs, hostile machines, missions and refits for IRON CONVOY.
// Pure data: the engine reads this, the renderer draws silhouettes from it.

export const BOARD_W = 13;
export const BOARD_H = 9;

// Terrain legend (one char per tile in mission maps):
//  . deck plate        # bulkhead (blocks move + sight)
//  C cargo crate       B volatile barrel (explodes)   ~ coolant pool
//  S scrap heap        R relay pad (hold objective)   X exit gate
//  T signal tower      (mission objective structure)
export const TERRAIN = {
  '.': { name: 'Deck plate', cost: 1 },
  '#': { name: 'Bulkhead', cost: Infinity, blocksSight: true, cover: true },
  C: { name: 'Cargo crate', cost: Infinity, blocksSight: true, cover: true, hp: 7 },
  B: { name: 'Volatile barrel', cost: Infinity, cover: true, hp: 3, explosive: true },
  '~': { name: 'Coolant pool', cost: 2, cools: 3 },
  S: { name: 'Scrap heap', cost: 2, cover: true },
  R: { name: 'Relay pad', cost: 1 },
  X: { name: 'Exit gate', cost: 1 },
  T: { name: 'Signal tower', cost: Infinity, blocksSight: true, hp: 34 },
};

// The four player rigs. Speed decides resolution order when plans execute.
export const RIGS = {
  bulwark: {
    name: 'MULE-9', role: 'Bulwark', hp: 36, move: 3, range: 4, dmg: 7,
    speed: 3, heatCap: 8, color: '#e8a33d', dark: '#8a5a1d',
    gun: 'Siege cannon', ability: 'Aegis Wall',
    abilityText: 'Raise a shield: +10 shield for MULE-9 and adjacent rigs, vents 2 heat.',
    blurb: 'Slow wall of plating. Front armor shrugs off fire; park it in a doorway.',
  },
  lancer: {
    name: 'PIKE', role: 'Lancer', hp: 23, move: 4, range: 7, dmg: 8,
    speed: 5, heatCap: 7, color: '#4fc3e8', dark: '#1d5a73',
    gun: 'Rail lance', ability: 'Piercing Lance',
    abilityText: 'Fire through a whole row/column: 10 damage to every machine in the line.',
    blurb: 'Long railgun. Rear-arc hits cripple; line enemies up and skewer two at once.',
  },
  wasp: {
    name: 'WASP-2', role: 'Skirmisher', hp: 21, move: 6, range: 3, dmg: 4,
    speed: 8, heatCap: 6, color: '#b7e04f', dark: '#5a731d',
    gun: 'Twin repeaters', ability: 'EMP Pulse',
    abilityText: 'Pulse around WASP-2: adjacent hostiles lose their next action, +2 heat to them.',
    blurb: 'Fastest rig on the deck — resolves first. Slip behind armor, sting, vanish.',
  },
  tender: {
    name: 'TENDER-4', role: 'Field tender', hp: 25, move: 4, range: 5, dmg: 4,
    speed: 4, heatCap: 7, color: '#e87ab0', dark: '#7a2f52',
    gun: 'Arc welder', ability: 'Repair Beam',
    abilityText: 'Restore 11 hull to an ally in range 5 and vent 3 of its heat.',
    blurb: 'Keeps the convoy alive. A repaired, cooled rig outlasts any gun.',
  },
};

// Hostile machines. `intent` is how their telegraphed attack is shaped.
export const HOSTILES = {
  skitter: {
    name: 'Skitter', hp: 13, move: 5, range: 1, dmg: 6, speed: 7,
    color: '#e05252', dark: '#7a2424', intent: 'melee',
    blurb: 'Rushes the marked tile and bites whatever stands there.',
  },
  gunner: {
    name: 'Gunner', hp: 17, move: 3, range: 5, dmg: 5, speed: 4,
    color: '#d97b3f', dark: '#7a3f1d', intent: 'shot',
    blurb: 'Locks onto a tile and fires. Step off the mark and it whiffs.',
  },
  mortar: {
    name: 'Mortar bot', hp: 15, move: 2, range: 6, dmg: 7, speed: 2,
    color: '#c94fd9', dark: '#5f1d73', intent: 'mortar',
    blurb: 'Lobs a shell at a marked cross. Friendly fire is very real.',
  },
  sniper: {
    name: 'Longeye', hp: 13, move: 3, range: 8, dmg: 9, speed: 6,
    color: '#f2e14c', dark: '#7a6d1d', intent: 'snipe',
    blurb: 'One heavy slug down a marked line. Break sight or move.',
  },
  drone: {
    name: 'Needle drone', hp: 9, move: 6, range: 3, dmg: 3, speed: 9,
    color: '#9aa7b8', dark: '#4a5566', intent: 'shot',
    blurb: 'Fast and fragile. Resolves before everyone — plan around it.',
  },
  juggernaut: {
    name: 'JUGGERNAUT', hp: 58, move: 2, range: 5, dmg: 9, speed: 2,
    color: '#ff5a3c', dark: '#7a2414', intent: 'shot', boss: true,
    blurb: 'Front plate is nearly proof. Only side and rear arcs bite.',
  },
};

export const HAULER = {
  name: 'HAULER', role: 'Cargo sled', hp: 28, move: 2, range: 0, dmg: 0,
  speed: 1, heatCap: 99, color: '#e8dcc0', dark: '#8a7d5a',
  blurb: 'Unarmed. It drives itself 2 tiles toward the exit each round. Keep it alive.',
};

// Between-mission refits: pick one of three.
export const REFITS = [
  { id: 'plating', name: 'Reactive Plating', text: '+6 max hull for every rig, repaired now.' },
  { id: 'coolant', name: 'Deep Coolant Loop', text: '+2 heat cap for every rig. Fire longer, shut down never.' },
  { id: 'servos', name: 'Overclock Servos', text: '+1 move for every rig. Rear arcs get much easier.' },
  { id: 'targeting', name: 'Siege Targeting', text: '+1 gun damage for every rig.' },
  { id: 'capacitor', name: 'Capacitor Bank', text: 'Abilities cost 1 less heat (minimum 1).' },
  { id: 'patch', name: 'Full Patch Crew', text: 'Repair every rig to full hull right now.' },
];

// Three missions, three different jobs: escort, hold, demolish.
// Spawns: [kind, x, y]. Facing: 0=E 1=S 2=W 3=N.
export const MISSIONS = [
  {
    id: 'cold-freight',
    title: 'Mission 1 — Cold Freight',
    objective: 'Escort the HAULER to the exit gate (east). It drives itself — clear its road.',
    objectiveShort: 'ESCORT HAULER → EXIT',
    kind: 'escort',
    map: [
      '.............',
      '..C...~~...C.',
      '....#....#...',
      '.C..#..B.#.C.',
      '....#....#..X',
      '.C..#..B.#.C.',
      '....#....#...',
      '..C...~~...C.',
      '.............',
    ],
    rigs: [['bulwark', 2, 3], ['lancer', 0, 5], ['wasp', 1, 6], ['tender', 0, 3]],
    hauler: [0, 4],
    hostiles: [
      ['skitter', 7, 2], ['gunner', 8, 4], ['skitter', 8, 6],
      ['drone', 10, 1], ['gunner', 10, 7],
    ],
    waves: [],
    intro: 'Hostiles have marked the freight road. Their red marks show where they will strike — queue orders for all four rigs, then EXECUTE.',
  },
  {
    id: 'two-relays',
    title: 'Mission 2 — Two Relays',
    objective: 'Hold BOTH relay pads at the end of a round to charge the uplink. 3 charges win. A second wave is coming.',
    objectiveShort: 'HOLD BOTH RELAYS ×3',
    kind: 'hold',
    map: [
      '....C...C....',
      '.~~..#.#..~~.',
      '.....#.#.....',
      '..C..R.R..C..',
      '.....B.B.....',
      '..C..#.#..C..',
      '.....#.#.....',
      '.~~..#.#..~~.',
      '....C...C....',
    ],
    rigs: [['bulwark', 4, 4], ['lancer', 2, 6], ['wasp', 4, 6], ['tender', 2, 2]],
    hostiles: [
      ['gunner', 9, 3], ['skitter', 9, 5], ['mortar', 11, 4],
      ['sniper', 12, 1], ['drone', 10, 7],
    ],
    waves: [{ round: 4, units: [['skitter', 12, 4], ['gunner', 12, 8], ['drone', 12, 0]] }],
    intro: 'The relays only charge while your rigs stand on both pads. Mortar crosses and sniper lines are marked — do not end a plan standing in them.',
  },
  {
    id: 'dead-signal',
    title: 'Mission 3 — Dead Signal',
    objective: 'Destroy the signal tower (east). The JUGGERNAUT guards it — its front plate is proof, so flank it or blow the barrels.',
    objectiveShort: 'DESTROY THE TOWER',
    kind: 'demolish',
    map: [
      '.....#...C...',
      '..C..#..B....',
      '.....#....C..',
      '.~~..C...#...',
      '.....B...#.T.',
      '.~~..C...#...',
      '.....#....C..',
      '..C..#..B....',
      '.....#...C...',
    ],
    rigs: [['bulwark', 1, 4], ['lancer', 0, 6], ['wasp', 1, 2], ['tender', 0, 4]],
    hostiles: [
      ['juggernaut', 10, 4], ['gunner', 9, 1], ['mortar', 10, 7],
      ['skitter', 6, 4], ['sniper', 11, 0],
    ],
    waves: [{ round: 4, units: [['drone', 12, 8], ['skitter', 12, 2]] }],
    intro: 'Kill the tower and the signal dies. Barrels chain, rear arcs cripple, and heat is a budget — spend it like one.',
  },
];
