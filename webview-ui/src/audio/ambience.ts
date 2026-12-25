import { fadeOut, lowpass, type Output } from "./output";
import { playBird } from "./sounds";

/** Waves, which are filtered noise that swells. Returns what ends them. */
export function startWaves({ ctx, master }: Output) {
  const bufSize = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * 0.5;
  }
  const source = ctx.createBufferSource();
  source.buffer = buf;
  source.loop = true;

  const filter = lowpass(ctx, 600);

  const gain = ctx.createGain();
  gain.gain.value = 0;

  source.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  source.start();

  // Gentle volume modulation for wave swell
  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.value = 0.13;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.08;
  lfo.connect(lfoGain);
  lfoGain.connect(gain.gain);
  lfo.start();

  gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 1.5);

  return () => fadeOut(ctx, gain, [source, lfo], 0.6, 700);
}

/** A bird every few seconds, sometimes answered by another. Returns what ends them. */
export function startBirds(output: Output) {
  const sing = () => {
    if (output.closed) return;
    playBird(output);
    if (Math.random() < 0.4) {
      setTimeout(() => { if (!output.closed) playBird(output); }, 120 + Math.random() * 200);
    }
    timer = setTimeout(sing, 1500 + Math.random() * 6000);
  };
  let timer = setTimeout(sing, 1500);
  return () => clearTimeout(timer);
}
