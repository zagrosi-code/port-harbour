// What a server holds in memory and does with the processor shows in how deep its vessel lies and in how much that smokes.
import assert from "node:assert/strict";
import test from "node:test";
import { held } from "./berths.mjs";
import { sail, SAMPLES } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";

const gb = 1e9;
const load = (memory, cpu = 0) => ({ memory_bytes: Math.round(memory * gb), cpu_percent: cpu, processes: 1 });

function mastTop({ paper, hits: [hit] }) {
  for (let y = hit.y; y < hit.home.y; y++) for (let x = Math.floor(hit.x); x < hit.x + hit.w; x++) {
    if (paper.pixels.get(y * 1000 + x) === "#e25c66") return y;
  }
  assert.fail("the flag on its mast");
}

function smoke(scene, conns, frame = 0, still = false) {
  const puffs = [];
  const ctx = { fillRect(...box) {
    if (this.fillStyle.startsWith("rgba(226,222,214,")) puffs.push([...box, this.fillStyle]);
  }, fillText() {} };
  scene.drawBoats(ctx, [], new Map(), null, frame, "day", { listenConns: conns, still });
  return puffs;
}

test("the memory steps lower large and small vessels by the stated rows", () => {
  for (const crowded of [false, true]) {
    const { scene } = openHarbour();
    const conn = listener(3000, "node");
    const others = crowded ? Array.from({ length: 90 }, (_, i) => listener(4000 + i, "node")) : [];
    const conns = [conn, ...others];
    const top = () => {
      const [berth] = scene.placeVessels([], new Map(), null, 0, { listenConns: conns }).filter((b) => b.conn === conn);
      assert.equal(berth.size === scene.LARGE, !crowded);
      let y = Infinity;
      scene.drawBerths({ fillText() {}, fillRect(x, top) {
        if (this.fillStyle === "#e25c66") y = Math.min(y, top);
      } }, [berth], { still: false, night: false });
      assert.ok(Number.isFinite(y));
      return y;
    };
    const unloaded = top();
    for (const [i, memory] of [0.1, 0.65, 1.2, 1.8, 2.3].entries()) {
      conn.load = load(memory);
      assert.equal(top() - unloaded, (crowded ? [0, 0, 1, 1, 2] : [-3, -1, 1, 3, 4])[i], `${memory} GB`);
    }
  }
});

for (const edge of [0.5e9, 1e9, 1.5e9, 2e9, 25, 100]) test(`the step at ${edge} changes at its exact thresholds`, () => {
  const { scene } = openHarbour();
  const high = edge * 11 / 10;
  const low = edge * 9 / 10;
  for (const [value, last, step] of [[edge - 0.01, undefined, 0], [edge, undefined, 1], [high - 0.01, 0, 0],
    [high, 0, 1], [low, 1, 1], [low - 0.01, 1, 0]]) {
    assert.equal(scene.stepOf(value, [edge], last), step, `${value} after step ${last}`);
  }
});

test("a bobbing memory reading leaves the mast at the same height until it crosses the margin", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node");
  const top = () => mastTop(sail(scene, [conn]));
  const plain = top();
  for (const [memory, delta] of [[0.8, -1], [1.05, -1], [0.95, -1], [1.05, -1], [1.1, 1], [0.9, 1], [0.899, -1]]) {
    conn.load = load(memory);
    assert.equal(top() - plain, delta, `${memory} GB`);
  }
});

test("puffs count processor steps only on large vessels and a busy ferry always smokes", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node");
  for (const [cpu, n] of [[20, 0], [26, 0], [28, 6], [23, 6], [22, 0], [100, 6], [105, 6], [111, 10], [90, 10], [89, 6]]) {
    conn.load = load(1, cpu);
    sail(scene, [conn]);
    assert.equal(smoke(scene, [conn]).length, n, `${cpu} percent`);
  }
  conn.framework = "Express";
  conn.clients = 2;
  conn.load = load(1, 10);
  assert.equal(smoke(scene, [conn]).length, 4);
  conn.load = load(1, 120);
  const crowd = Array.from({ length: 90 }, (_, i) => listener(4000 + i, "node"));
  assert.equal(smoke(scene, [conn, ...crowd]).length, 0);
});

test("an unknown load looks the same as an unmeasured vessel of every kind", () => {
  const { scene } = openHarbour();
  for (const [kind, extra] of Object.entries(SAMPLES)) {
    const conn = listener(3000, "node", extra);
    const plain = sail(scene, [conn]).paper.pixels;
    conn.load = load(2.5, 130);
    sail(scene, [conn]);
    conn.load = undefined;
    assert.deepEqual(sail(scene, [conn]).paper.pixels, plain, kind);
  }
});

test("a new server in the same berth starts at its own load", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node", { load: load(1.3, 120) });
  const next = { ...conn, pid: 9080, load: load(0.95, 95) };
  const at = (c) => sail(scene, [c], { expected: [held("up", c)] });
  const high = at(conn);
  const now = at(next);
  assert.deepEqual(high.hits[0].home, now.hits[0].home);
  assert.equal(mastTop(now), mastTop(high) - 2);
  assert.equal(smoke(scene, [next]).length, 6);
});

test("every number stays legible above the waterline at every load", () => {
  for (const [kind, extra] of Object.entries(SAMPLES)) for (const tod of ["day", "night"]) {
    const { scene } = openHarbour();
    const conn = listener(3000, "node", extra);
    let plain;
    for (const memory of [undefined, 0.1, 0.7, 1.2, 1.8, 2.3]) {
      conn.load = memory && load(memory);
      const { paper } = sail(scene, [conn], { tod });
      const [berth] = scene.placeVessels([], new Map(), null, 0, { listenConns: [conn] });
      const box = { ...scene.plateAt(berth), ...scene.plateSize(3000) };
      const number = paper.read(3000, box);
      const what = `${kind}, ${tod}, ${memory} GB`;
      assert.ok(number, what);
      const top = Math.min(...number.strokes.map(([, y]) => y));
      plain ??= top;
      if (memory >= 2) assert.ok(top <= plain, what);
    }
  }
});

test("smoke hangs still when motion is off", () => {
  const { scene } = openHarbour({ reducedMotion: true });
  const conns = [listener(3000, "node", { load: load(1, 120) })];
  const first = smoke(scene, conns, 0, true);
  assert.equal(first.length, 10);
  assert.deepEqual(smoke(scene, conns, 397, true), first);
});
