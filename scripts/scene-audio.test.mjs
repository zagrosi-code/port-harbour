// Everything the harbour asks of the browser's synthesiser. Moving code leaves the
// snapshot alone. After an intended change to a sound, renew it:
//   node --test --test-update-snapshots scripts/scene-audio.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { fingerprint, openHarbour } from "./scene-harness.mjs";

const all = { master: 0.5, horn: true, birds: true, waves: true, music: true };
const none = { master: 0.8, horn: false, birds: false, waves: false, music: false };

const show = (value) => typeof value === "number" ? +value.toFixed(6) : value?.name ?? value;

/** Records what the synthesiser is told between the moments of a story. */
function listen(t, story) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let seed = 1;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const { window, scene: { audio } } = openHarbour({ random });

  let told = [];
  const tell = (text) => { told.push(`${Date.now()} ${text}`); };
  /** Takes any order, and writes it down. */
  const recorder = (name, parts = {}) => new Proxy(Object.defineProperty(parts, "name", { value: name }), {
    get: (_, key) => key in parts ? parts[key] : (...args) => tell(`${name}.${key}(${args.map(show)})`),
    set(_, key, value) {
      parts[key] = value;
      tell(`${name}.${key} = ${show(value)}`);
      return true;
    }
  });
  let nodes = 0;
  const node = (kind) => {
    const name = `${kind}${++nodes}`;
    return recorder(name, { gain: recorder(`${name}.gain`), frequency: recorder(`${name}.frequency`) });
  };
  class AudioContext {
    destination = { name: "speakers" };
    sampleRate = 4;
    get currentTime() { return Date.now() / 1000; }
    constructor() { tell("open"); }
    createGain() { return node("gain"); }
    createOscillator() { return node("oscillator"); }
    createBiquadFilter() { return node("filter"); }
    createBufferSource() { return node("source"); }
    createBuffer(channels, length, rate) {
      const samples = new Float32Array(length);
      return { get name() { return `${channels}x${rate} [${[...samples].map(show)}]`; }, getChannelData: () => samples };
    }
    async close() {
      tell("close");
      throw new Error("a browser may refuse");
    }
  }
  Object.assign(window, { AudioContext, setTimeout: (...args) => setTimeout(...args) });

  const recording = {};
  story({
    audio, window,
    /** Runs timers at their own time, give or take a fortieth of a second. */
    pass(seconds) { for (let i = 0; i < seconds * 40; i++) t.mock.timers.tick(25); },
    heard: () => told.length,
    moment(name) {
      recording[name] = fingerprint(`${t.name}, ${name}`, told);
      told = [];
    }
  });
  t.assert.snapshot(recording);
}

const sounds = {
  "a port opens": (audio) => audio.playPortChime(3000, true),
  "a high port closes": (audio) => audio.playPortChime(65535, false),
  "a cricket": (audio) => audio.playCricketChirp(),
  "a creaking boat": (audio) => audio.playBoatCreak(),
  "an owl": (audio) => audio.playOwlHoot(),
  "one o'clock": (audio) => audio.playBellToll(),
  "three o'clock": (audio) => audio.playBellToll(3),
  "never more than twelve strokes": (audio) => audio.playBellToll(13),
  "a horn": (audio) => audio.playHorn(),
  "a loud horn": (audio) => audio.playHorn(0.9)
};
for (const action of ["start", "create", "die", "stop", "kill", "pause"]) {
  sounds[`docker ${action}`] = (audio) => audio.onDockerEvent({ action });
}

test("sounds", (t) => {
  listen(t, ({ audio, pass, moment }) => {
    audio.prime();
    for (const [state, channels] of Object.entries({ on: all, off: none })) {
      audio.applySettings(channels);
      pass(1);
      moment(`every channel ${state}`);
      for (const [name, play] of Object.entries(sounds)) {
        play(audio);
        pass(1);
        moment(`${name}, ${state}`);
      }
    }
  });
});

test("nothing sounds before the first click", (t) => {
  listen(t, ({ audio, window, pass, heard, moment }) => {
    audio.applySettings(all);
    for (const play of Object.values(sounds)) play(audio);
    pass(10);

    const { AudioContext } = window;
    window.AudioContext = undefined;
    audio.prime();
    window.webkitAudioContext = class { constructor() { throw new Error("no sound card"); } };
    audio.prime();
    assert.equal(heard(), 0, "a browser without sound is not an error");
    window.webkitAudioContext = AudioContext;
    audio.prime();
    audio.prime();
    moment("one synthesiser with the settings made earlier");
  });
});

for (const channel of ["birds", "waves", "music"]) {
  test(`${channel} on and off`, (t) => {
    listen(t, ({ audio, pass, moment }) => {
      audio.applySettings({ ...none, [channel]: true });
      audio.prime();
      moment("on");
      pass(60);
      moment("a minute later");
      for (const seconds of [0.1, 20]) {
        audio.applySettings(none);
        pass(seconds);
        moment(`off for ${seconds} seconds`);
        audio.applySettings({ ...none, [channel]: true });
        pass(8);
        moment(`on again after ${seconds} seconds`);
      }
      audio.applySettings(none);
      audio.setBlocked(true);
      pass(8);
      moment("muted while it fades");
    });
  });
}

test("mute ends everything at once", (t) => {
  listen(t, ({ audio, pass, heard, moment }) => {
    audio.applySettings(all);
    audio.prime();
    pass(30);
    audio.playOwlHoot();
    audio.playBellToll(12);
    moment("a busy harbour");
    audio.setBlocked(true);
    moment("muted");
    pass(30);
    audio.setBlocked(true);
    audio.prime();
    for (const play of Object.values(sounds)) play(audio);
    audio.applySettings({ ...all, master: 0.2 });
    pass(10);
    audio.setBlocked(false);
    pass(10);
    assert.equal(heard(), 0, "sound returns with the next click");
    audio.prime();
    pass(10);
    moment("back with the settings made meanwhile");
  });
});

test("a bird does not answer a call from before the mute", (t) => {
  listen(t, ({ audio, pass, heard, moment }) => {
    audio.applySettings({ ...none, birds: true });
    // Two birds in five are answered.
    for (let i = 0; i < 12; i++) {
      audio.prime();
      pass(1.5);
      audio.setBlocked(true);
      audio.setBlocked(false);
      audio.prime();
      const before = heard();
      pass(1);
      assert.equal(heard(), before);
      audio.setBlocked(true);
      audio.setBlocked(false);
    }
    moment("twelve calls");
  });
});
