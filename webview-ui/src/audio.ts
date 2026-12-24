// Synthesized retro audio. No external assets. Web Audio API only.
// Channels: horn, birds, waves, music. Each independently toggleable.

import { startBirds, startWaves } from "./audio/ambience";
import { startMusic } from "./audio/music";
import type { Output } from "./audio/output";
import {
  playBellToll,
  playBoatCreak,
  playCricketChirp,
  playHorn,
  playOwlHoot,
  playPortChime
} from "./audio/sounds";
import type { AudioSettings, DockerEvent } from "./types";

declare global {
  interface Window {
    /** What Safari called AudioContext before version 14.1. */
    webkitAudioContext?: typeof AudioContext;
  }
}

export function defaultAudioSettings(): AudioSettings {
  return { master: 0.5, horn: true, birds: true, waves: true, music: false };
}

const LOOPS = [
  { channel: "waves", start: startWaves },
  { channel: "music", start: startMusic },
  { channel: "birds", start: startBirds }
] as const;

/** Starts a loop. One that the browser refuses is silent until it is turned off and on again, and stops no other. */
function startAlone(start: (output: Output) => () => void, output: Output) {
  try {
    return start(output);
  } catch {
    return () => {};
  }
}

class AudioEngine {
  private output: Output | null = null;
  private settings: AudioSettings = defaultAudioSettings();
  /** What ends each loop that plays now, by its channel. */
  private playing = new Map<string, () => void>();
  private blocked = false;

  // Discard scheduled bells, loops and chimes so nothing queues up while hidden.
  // A fresh gesture starts playback again with the previous channel settings.
  setBlocked(blocked: boolean) {
    this.blocked = blocked;
    if (!blocked || !this.output) return;
    const { ctx, master } = this.output;
    this.output.closed = true;
    this.output = null;
    this.playing.clear();
    master.disconnect();
    void ctx.close().catch(() => {});
  }

  prime() {
    if (this.output || this.blocked) return;
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const ctx = new Context();
      const master = ctx.createGain();
      master.gain.value = this.settings.master;
      master.connect(ctx.destination);
      this.output = { ctx, master, closed: false };
      this.applySettings(this.settings);
    } catch {
      // Without a sound device the harbour is silent.
    }
  }

  applySettings(settings: AudioSettings) {
    this.settings = settings;
    if (!this.output) return;
    const { ctx, master } = this.output;
    master.gain.linearRampToValueAtTime(settings.master, ctx.currentTime + 0.05);
    for (const { channel, start } of LOOPS) {
      const end = this.playing.get(channel);
      if (settings[channel] && !end) this.playing.set(channel, startAlone(start, this.output));
      if (!settings[channel] && end) {
        end();
        this.playing.delete(channel);
      }
    }
  }

  onDockerEvent({ action }: DockerEvent) {
    if (action === "start" || action === "create") this.playHorn(0.65);
    else if (action === "die" || action === "stop" || action === "kill") this.playHorn(0.35);
  }

  playPortChime(port: number, opening: boolean) {
    if (this.output && this.settings.horn) playPortChime(this.output, port, opening);
  }

  playCricketChirp() {
    if (this.output && this.settings.birds) playCricketChirp(this.output);
  }

  playBoatCreak() {
    if (this.output && this.settings.waves) playBoatCreak(this.output);
  }

  playOwlHoot() {
    if (this.output && this.settings.birds) playOwlHoot(this.output);
  }

  playBellToll(count?: number) {
    if (this.output) playBellToll(this.output, count);
  }

  playHorn(strength?: number) {
    if (this.output && this.settings.horn) playHorn(this.output, strength);
  }
}

export const audio = new AudioEngine();
