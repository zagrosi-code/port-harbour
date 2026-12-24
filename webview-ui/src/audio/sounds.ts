import { lowpass, type Output } from "./output";

// Higher pitch for higher port (mapped log-scale into a pleasant range).
export function playPortChime({ ctx, master }: Output, port: number, opening: boolean) {
  const now = ctx.currentTime;
  const ratio = Math.min(1, Math.log10(port + 1) / Math.log10(65536));
  const f = opening ? 500 + ratio * 1100 : 220 + ratio * 300;
  const osc = ctx.createOscillator();
  osc.type = opening ? "triangle" : "sine";
  osc.frequency.setValueAtTime(f, now);
  osc.frequency.exponentialRampToValueAtTime(opening ? f * 1.5 : f * 0.5, now + 0.18);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.01);
  gain.gain.linearRampToValueAtTime(0, now + 0.25);
  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.3);
}

export function playCricketChirp({ ctx, master }: Output) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(4400 + Math.random() * 800, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.04, now + 0.005);
  gain.gain.linearRampToValueAtTime(0, now + 0.04);
  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.05);
}

export function playBoatCreak({ ctx, master }: Output) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(120, now);
  osc.frequency.linearRampToValueAtTime(80, now + 0.5);
  const filter = lowpass(ctx, 350);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.05, now + 0.05);
  gain.gain.linearRampToValueAtTime(0, now + 0.6);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.65);
}

export function playOwlHoot(output: Output) {
  const { ctx, master } = output;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(380, now);
  osc.frequency.exponentialRampToValueAtTime(300, now + 0.3);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.1, now + 0.05);
  gain.gain.linearRampToValueAtTime(0, now + 0.45);
  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.5);
  // Second "hoot"
  setTimeout(() => {
    if (output.closed) return;
    const t2 = ctx.currentTime;
    const o2 = ctx.createOscillator();
    o2.type = "sine";
    o2.frequency.value = 360;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0, t2);
    g2.gain.linearRampToValueAtTime(0.1, t2 + 0.05);
    g2.gain.linearRampToValueAtTime(0, t2 + 0.5);
    o2.connect(g2);
    g2.connect(master);
    o2.start(t2);
    o2.stop(t2 + 0.6);
  }, 700);
}

// Cathedral bell on the hour. Played as bell-like additive tones.
export function playBellToll({ ctx, master }: Output, count = 1) {
  const bellOnce = (offset: number) => {
    const t = ctx.currentTime + offset;
    const partials = [440, 880, 1320, 1760];
    const gains = [0.18, 0.1, 0.06, 0.04];
    for (let i = 0; i < partials.length; i++) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = partials[i];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gains[i], t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 2.3);
    }
  };
  const max = Math.min(count, 12);
  for (let i = 0; i < max; i++) bellOnce(i * 0.8);
}

/** A foghorn. */
export function playHorn({ ctx, master }: Output, strength = 0.5) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(110, now);
  osc.frequency.linearRampToValueAtTime(70, now + 1.6);
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(55, now);
  sub.frequency.linearRampToValueAtTime(38, now + 1.6);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.45 * strength, now + 0.15);
  gain.gain.linearRampToValueAtTime(0.2 * strength, now + 1.0);
  gain.gain.linearRampToValueAtTime(0, now + 1.8);
  const filter = lowpass(ctx, 800);
  osc.connect(filter);
  sub.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  osc.start(now);
  sub.start(now);
  osc.stop(now + 1.9);
  sub.stop(now + 1.9);
}

export function playBird({ ctx, master }: Output) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  const base = 1800 + Math.random() * 1200;
  osc.frequency.setValueAtTime(base, now);
  osc.frequency.linearRampToValueAtTime(base * 1.6, now + 0.05);
  osc.frequency.linearRampToValueAtTime(base * 0.9, now + 0.12);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
  gain.gain.linearRampToValueAtTime(0, now + 0.18);
  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.2);
}
