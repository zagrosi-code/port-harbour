import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: {
    contents: `
      export { audio } from "./audio";
      export { connKey } from "./types";
      export { drawBoats } from "./harbor/boats";
      export { buildSkyline } from "./harbor/skyline";
    `,
    resolveDir: fileURLToPath(new URL("../webview-ui/src/", import.meta.url))
  },
  bundle: true, format: "esm", write: false
});
const { audio, connKey, drawBoats, buildSkyline } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

test("legacy listeners retain their port labels and selectable boat identity", () => {
  const common = { proto: "TCP", remote: "*:*", ipv6: false, state: "LISTEN", user: "?" };
  const conns = [
    { ...common, port: 3000, local: "127.0.0.1:3000", service: "Node/Dev", pid: 81, process: "node" },
    { ...common, port: 5432, local: "*:5432", service: "Postgres", pid: null, process: "?" }
  ];
  const labels = [];
  const canvas = {
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, strokeRect() {},
    fillText(label) { labels.push(label); }
  };
  const buildings = buildSkyline(conns, "mediterranean").filter((building) => !building.back);
  const selected = connKey(conns[1]);
  const hits = drawBoats(canvas, buildings, new Map(), selected, 0, "day");
  for (const conn of conns) {
    assert.ok(labels.includes(String(conn.port)));
    const hit = hits.find((item) => item.key === connKey(conn));
    assert.deepEqual(hit?.conn, conn);
    assert.ok(hit.w > 0 && hit.h > 0);
  }
});

test("saved volume and horn preferences apply to port chimes after the first gesture", (t) => {
  const settings = { master: 0.35, horn: true, birds: false, waves: false, music: false };
  let contexts = 0;
  let tones = 0;
  let outputGain;
  const windowBefore = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => {
    if (windowBefore) Object.defineProperty(globalThis, "window", windowBefore);
    else delete globalThis.window;
  });

  globalThis.window = { AudioContext: class {
    currentTime = 0;
    destination = {};
    constructor() { contexts++; }
    createGain() {
      const gain = {
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(value) { this.value = value; }
      };
      return { gain, connect: (target) => { if (target === this.destination) outputGain = gain; } };
    }
    createOscillator() {
      return {
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}, start() { tones++; }, stop() {}
      };
    }
  } };

  audio.applySettings(settings);
  audio.playPortChime(3000, true);
  assert.equal(contexts, 0);
  audio.prime();
  audio.prime();
  assert.equal(contexts, 1);
  assert.equal(outputGain.value, 0.35);
  audio.playPortChime(3000, true);
  assert.ok(tones > 0);
  const audibleTones = tones;
  audio.applySettings({ ...settings, horn: false });
  audio.playPortChime(3000, false);
  assert.equal(tones, audibleTones);
  audio.applySettings({ ...settings, master: 0 });
  assert.equal(outputGain.value, 0);
});
