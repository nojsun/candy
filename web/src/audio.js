// Tiny synthesised sound effects (no audio files).

let ctx = null;
let muted = localStorage.getItem('gm_mute') === '1';

export function isMuted() { return muted; }
export function setMuted(m) { muted = m; localStorage.setItem('gm_mute', m ? '1' : '0'); }

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, { type = 'sine', vol = 0.18, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export const sfx = {
  pick: () => tone(520, 0.08, { type: 'triangle', vol: 0.1, slide: 1.3 }),
  drop: () => tone(300, 0.08, { type: 'triangle', vol: 0.1, slide: 0.8 }),
  spawn: () => tone(880, 0.09, { type: 'sine', vol: 0.06, slide: 1.4 }),
  merge: (tier = 1) => {
    const base = 440 * Math.pow(1.12, tier);
    tone(base, 0.12, { type: 'triangle', vol: 0.16 });
    tone(base * 1.5, 0.16, { type: 'sine', vol: 0.12, delay: 0.07 });
  },
  serve: () => { tone(660, 0.1, { vol: 0.14 }); tone(990, 0.18, { vol: 0.12, delay: 0.08 }); },
  coins: () => { [1320, 1580, 1980].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.05, delay: i * 0.07 })); },
  trash: () => tone(260, 0.25, { type: 'sawtooth', vol: 0.06, slide: 0.4 }),
  fail: () => tone(180, 0.18, { type: 'square', vol: 0.06, slide: 0.8 }),
  angry: () => { tone(300, 0.2, { type: 'sawtooth', vol: 0.07, slide: 0.6 }); tone(220, 0.3, { type: 'sawtooth', vol: 0.06, slide: 0.6, delay: 0.15 }); },
  annoyed: () => { tone(220, 0.12, { type: 'square', vol: 0.07, slide: 0.85 }); tone(180, 0.18, { type: 'square', vol: 0.07, slide: 0.8, delay: 0.12 }); },
  arrive: () => tone(740, 0.12, { type: 'sine', vol: 0.08, slide: 1.2 }),
  day: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.12, delay: i * 0.1 })); },
};
