// audio.js — synthesized WebAudio: servo clunks, rail cracks, alarms.
// No audio files, no network. Created lazily on first user gesture.

let ctx = null;
let muted = false;
let droneNodes = null;

export function setMuted(value) { muted = value; if (muted) stopDrone(); }
export function isMuted() { return muted; }

function ensure() {
  if (muted) return null;
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'square', gain = 0.08, slideTo = null, delay = 0) {
  const ac = ensure(); if (!ac) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t); osc.stop(t + dur + 0.02);
}

function noise(dur, gain = 0.12, filterFreq = 1200, delay = 0) {
  const ac = ensure(); if (!ac) return;
  const t = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buffer;
  const filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = filterFreq;
  const amp = ac.createGain(); amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t);
}

export const sfx = {
  select() { tone(660, 0.06, 'square', 0.04); },
  order() { tone(440, 0.07, 'square', 0.05); tone(880, 0.08, 'square', 0.05, null, 0.06); },
  execute() { tone(196, 0.18, 'sawtooth', 0.09, 392); noise(0.15, 0.05, 800, 0.05); },
  step() { noise(0.07, 0.07, 500); tone(90, 0.07, 'sine', 0.08, 55); },
  shot() { noise(0.12, 0.14, 2600); tone(1200, 0.1, 'sawtooth', 0.06, 200); },
  enemyShot() { noise(0.12, 0.11, 1600); tone(700, 0.12, 'sawtooth', 0.05, 140); },
  lance() { tone(2400, 0.28, 'sawtooth', 0.07, 300); noise(0.2, 0.08, 4000); },
  mortar() { tone(300, 0.3, 'sine', 0.1, 900); },
  boom() { noise(0.45, 0.22, 420); tone(70, 0.4, 'sine', 0.16, 34); },
  hit() { noise(0.1, 0.12, 900); tone(180, 0.1, 'square', 0.07, 90); },
  miss() { tone(900, 0.14, 'sine', 0.045, 1400); },
  heal() { tone(523, 0.14, 'sine', 0.06); tone(784, 0.18, 'sine', 0.06, null, 0.1); },
  shield() { tone(392, 0.2, 'triangle', 0.08, 587); },
  emp() { tone(1600, 0.3, 'square', 0.05, 120); noise(0.25, 0.06, 5000); },
  vent() { noise(0.35, 0.06, 3000); },
  overheat() { tone(880, 0.16, 'square', 0.08); tone(880, 0.16, 'square', 0.08, null, 0.2); },
  death() { noise(0.5, 0.18, 600); tone(220, 0.5, 'sawtooth', 0.08, 40); },
  win() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.28, 'triangle', 0.09, null, i * 0.14)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.09, null, i * 0.17)); },
};

// Low reactor hum under planning; stops when muted or executing.
export function startDrone() {
  const ac = ensure(); if (!ac || droneNodes) return;
  const osc = ac.createOscillator(); osc.type = 'sine'; osc.frequency.value = 55;
  const osc2 = ac.createOscillator(); osc2.type = 'triangle'; osc2.frequency.value = 110.5;
  const amp = ac.createGain(); amp.gain.value = 0.013;
  osc.connect(amp); osc2.connect(amp); amp.connect(ac.destination);
  osc.start(); osc2.start();
  droneNodes = { osc, osc2, amp };
}
export function stopDrone() {
  if (!droneNodes) return;
  try { droneNodes.osc.stop(); droneNodes.osc2.stop(); } catch { /* already stopped */ }
  droneNodes = null;
}
