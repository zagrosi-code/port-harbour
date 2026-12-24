/** What sounds are played through, from the first click until the harbour is muted. */
export interface Output {
  ctx: AudioContext;
  master: GainNode;
  /** Set by a mute. Whatever waits for its turn must look at this first. */
  closed: boolean;
}

export function lowpass(ctx: AudioContext, frequency: number) {
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = frequency;
  return filter;
}

/** Silences a loop within `seconds` and takes it apart a little later. */
export function fadeOut(
  ctx: AudioContext,
  gain: GainNode,
  sources: AudioScheduledSourceNode[],
  seconds: number,
  removeAfterMs: number
) {
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + seconds);
  setTimeout(() => {
    for (const source of sources) {
      source.stop();
      source.disconnect();
    }
    gain.disconnect();
  }, removeAfterMs);
}
