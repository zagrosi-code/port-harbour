// The sounds that go on until they are turned off: waves, music and birds.
import assert from "node:assert/strict";
import test from "node:test";
import { openHarbour } from "./scene-harness.mjs";

const none = { master: 0.5, horn: false, birds: false, waves: false, music: false };

/** A harbour with a synthesiser that only counts what sounds. */
function openSynthesiser(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { window, scene: { audio } } = openHarbour();
  const sounding = new Map();
  const refuses = new Set();
  let started = 0;
  const param = () => ({
    value: 0, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}
  });
  const node = (kind) => {
    if (refuses.has(kind)) throw new Error(`no ${kind}`);
    const made = {
      gain: param(), frequency: param(), connect() {}, disconnect() {},
      start: () => {
        started++;
        sounding.set(made, kind);
      },
      stop: () => { sounding.delete(made); }
    };
    return made;
  };
  window.AudioContext = class {
    currentTime = 0;
    sampleRate = 4;
    createGain() { return node("gain"); }
    createOscillator() { return node("oscillator"); }
    createBiquadFilter() { return node("filter"); }
    createBufferSource() { return node("source"); }
    createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
    async close() {}
  };
  window.setTimeout = (...given) => setTimeout(...given);
  return { audio, started: () => started, sounding: () => [...sounding.values()], refuses, pass: (ms) => t.mock.timers.tick(ms) };
}

for (const channel of ["waves", "music", "birds"]) {
  test(`${channel} leave nothing running once they are off`, (t) => {
    const { audio, started, sounding, pass } = openSynthesiser(t);
    audio.applySettings({ ...none, [channel]: true });
    audio.prime();
    // The first bird takes its time.
    pass(20_000);
    const before = started();
    assert.notEqual(before, 0);
    audio.applySettings(none);
    pass(20_000);
    assert.equal(started(), before, "nothing new begins");
    assert.deepEqual(sounding(), [], "and what went on has ended");
  });
}

test("a loop that cannot start keeps no other from playing", (t) => {
  const { audio, sounding, refuses, pass } = openSynthesiser(t);
  const on = { ...none, waves: true, music: true };
  refuses.add("source");
  audio.applySettings(on);
  audio.prime();
  assert.notEqual(sounding().length, 0, "music plays without the waves");

  audio.applySettings({ ...on, master: 0.2 });
  audio.applySettings(none);
  pass(5000);
  assert.deepEqual(sounding(), []);

  refuses.clear();
  audio.applySettings({ ...none, waves: true });
  assert.ok(sounding().includes("source"), "waves get another chance when they are turned on again");
});
