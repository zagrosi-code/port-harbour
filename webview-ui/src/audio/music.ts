import { fadeOut, lowpass, type Output } from "./output";

// Continuous melodic music (sequencer, ambient piano).
// 64-step grid at eighth-note resolution. 80 BPM → 375 ms/step → ~24 s loop.
// Melody, bass and 2-bar pad chords play in lockstep, creating a real
// continuous track instead of random notes.
const STEP_MS = 375;

// Note frequencies (Hz).
const MELODY = [
  // Bar 1 — C major arpeggio + step
  329.63, 0, 392.0, 0, 523.25, 0, 392.0, 0,
  261.63, 293.66, 329.63, 0, 0, 0, 0, 0,
  // Bar 2 — passing tones into A minor
  392.0, 0, 440.0, 0, 392.0, 0, 329.63, 0,
  261.63, 0, 293.66, 0, 0, 0, 0, 0,
  // Bar 3 — F major resolve
  349.23, 0, 440.0, 0, 523.25, 0, 440.0, 0,
  349.23, 293.66, 0, 0, 0, 0, 0, 0,
  // Bar 4 — G7 to home
  392.0, 0, 493.88, 0, 587.33, 0, 493.88, 0,
  392.0, 0, 329.63, 0, 261.63, 0, 0, 0
];

// Each bar opens with its bass note and its pad chord.
const BASS = [65.41 /* C */, 55.0 /* A minor */, 87.31 /* F */, 98.0 /* G */];
const CHORDS = [
  [261.63, 329.63, 392.0], // C
  [220.0, 261.63, 329.63], // Am
  [174.61, 261.63, 349.23], // F
  [196.0, 246.94, 293.66] // G
];

/** Plays from the first bar. Returns what ends it. */
export function startMusic(output: Output) {
  const pad = startPad(output);
  let step = 0;
  const tick = () => {
    if (output.closed) return;
    const bar = Math.floor(step / 16) % 4;
    const opensBar = step % 16 === 0;
    if (opensBar && step > 0) pad.glideTo(CHORDS[bar]);
    const note = MELODY[step % 64];
    if (note > 0) playPianoNote(output, note, 0.16, 1.4);
    if (opensBar) playBassNote(output, BASS[bar], 0.12, 3.6);
    step++;
    timer = setTimeout(tick, STEP_MS);
  };
  let timer = setTimeout(tick, STEP_MS);
  return () => {
    clearTimeout(timer);
    pad.fadeOut();
  };
}

/** Three sines that hold the chord of a bar. */
function startPad({ ctx, master }: Output) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const filter = lowpass(ctx, 900);
  filter.connect(gain);
  gain.connect(master);
  const oscs = CHORDS[0].map((frequency) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = frequency;
    o.connect(filter);
    o.start();
    return o;
  });
  gain.gain.linearRampToValueAtTime(0.04, ctx.currentTime + 3);
  return {
    glideTo(chord: number[]) {
      const at = ctx.currentTime + 0.6;
      oscs.forEach((o, i) => o.frequency.linearRampToValueAtTime(chord[i], at));
    },
    fadeOut: () => fadeOut(ctx, gain, oscs, 1.2, 1400)
  };
}

function playPianoNote({ ctx, master }: Output, freq: number, level: number, decay: number) {
  const now = ctx.currentTime;
  const partial = (f: number, g: number, d: number) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0, now);
    gn.gain.linearRampToValueAtTime(g, now + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, now + d);
    const flt = lowpass(ctx, 2400);
    o.connect(flt);
    flt.connect(gn);
    gn.connect(master);
    o.start(now);
    o.stop(now + d + 0.05);
  };
  partial(freq, level, decay);
  partial(freq * 2, level * 0.3, decay * 0.6);
  partial(freq * 0.5, level * 0.5, decay * 1.3);
}

function playBassNote({ ctx, master }: Output, freq: number, level: number, decay: number) {
  const now = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = "triangle";
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(level, now + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
  const filter = lowpass(ctx, 600);
  o.connect(filter);
  filter.connect(g);
  g.connect(master);
  o.start(now);
  o.stop(now + decay + 0.05);
}
