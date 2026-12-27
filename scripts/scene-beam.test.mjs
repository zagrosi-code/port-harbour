// Whose berth the beam of the lighthouse falls on, for how long, and how it gets there.
import assert from "node:assert/strict";
import test from "node:test";
import { held, missing } from "./berths.mjs";
import { sail } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { openPaper } from "./scene-paper.mjs";

const hits = ["missing", "late", "failed", "taken", undefined, "starting", "taken"].map((word, i) => ({
  key: String(3000 + i), port: 3000 + i, word, x: 50 + 75 * i, w: 40, home: { y: 286 + i }
}));
const middle = (hit) => hit.x + hit.w / 2;

function onBerth(pool, hit, frame) {
  assert.ok(pool && Math.hypot(pool.x - middle(hit), pool.y - hit.home.y + 3) <= 2,
    `frame ${frame}: light at ${pool?.x},${pool?.y}, port ${hit.port} at ${middle(hit)},${hit.home.y - 3}`);
}

test("whoever needs somebody has the light for six seconds: who is taken, who is missing, who is late, and then again", () => {
  const { scene } = openHarbour();
  const order = [3, 6, 0, 2, 1];
  let last;
  for (let frame = 0; frame < 180 * (order.length + 1); frame++) {
    const hit = hits[order[Math.floor(frame / 180) % order.length]];
    const pool = scene.turnBeam(hits.toReversed(), null, frame, false, "day", false);
    const goal = middle(hit);
    const expected = frame ? last + (goal - last) * 0.12 : goal;
    assert.ok(Math.abs(pool.x - expected) < 0.00001, `frame ${frame}: ${pool.x} on the way to ${hit.port}`);
    if (frame % 180 === 179) onBerth(pool, hit, frame);
    last = pool.x;
  }
});

test("a caller keeps its turn when other callers arrive and leave", () => {
  const { scene } = openHarbour();
  for (let frame = 0; frame < 720; frame++) {
    const present = frame < 80 ? [hits[0], hits[1]] : frame < 250 ? [hits[3], hits[0], hits[1]] : [hits[1], hits[3]];
    const pool = scene.turnBeam(present, null, frame, false, "night", false);
    if (frame % 180 === 179) onBerth(pool, hits[[0, 1, 3, 1][Math.floor(frame / 180)]], frame);
  }
});

test("when the caller in the light leaves the beam turns to the next caller immediately", () => {
  const { scene } = openHarbour();
  const order = [hits[3], hits[0], hits[1]];
  let x;
  for (let frame = 0; frame <= 241; frame++) {
    const pool = scene.turnBeam(frame < 241 ? order : [hits[3], hits[1]], null, frame, false, "day", false);
    if (frame === 241) assert.ok(Math.abs(pool.x - (x + 0.12 * (middle(hits[1]) - x))) < 1e-6, `from ${x} to ${pool.x}`);
    x = pool.x;
  }
});

test("in a harbour that is opened again the beam goes on at once", () => {
  const { scene } = openHarbour();
  const shine = (from) => {
    for (let frame = from; frame < from + 179; frame++) scene.turnBeam([hits[0], hits[1]], null, frame, false, "night", false);
    return scene.turnBeam([hits[0], hits[1]], null, from + 179, false, "night", false).x;
  };
  assert.deepEqual([shine(90_000), shine(0), shine(180)].map(Math.round), [0, 1, 0].map((i) => middle(hits[i])));
});

test("a chosen boat keeps the light and the shade follows the choice and hour", () => {
  const { scene } = openHarbour();
  for (const [i, tod] of ["day", "dawn", "dusk", "night"].entries()) {
    for (let t = 0; t < 600; t++) {
      const frame = i * 600 + t;
      const chosen = t < 400 && hits[4];
      const shaded = t < 200;
      const pool = scene.turnBeam(hits, chosen?.key, frame, false, tod, shaded);
      if (t % 200 !== 199) continue;
      if (chosen) onBerth(pool, chosen, frame);
      const shade = chosen ? (shaded ? 0.34 : 0) : tod === "day" ? 0.16 : 0;
      assert.ok(Math.abs(pool.shade - shade) < 1e-6, `${tod}, frame ${t}: ${pool.shade}`);
    }
  }
});

test("a night beam paints shade only while the shade can change a pixel", () => {
  const { scene } = openHarbour();
  const shadeCalls = (key, frame) => {
    const pool = scene.turnBeam(hits, key, frame, false, "night", true);
    let calls = 0;
    scene.drawShade({ fillRect() { calls++; } }, pool);
    return calls;
  };
  assert.equal(shadeCalls(null, 0), 0);
  assert.ok(shadeCalls(hits[4].key, 60) > 0);
  assert.ok(shadeCalls(null, 61) > 0);
  assert.ok(shadeCalls(null, 102) > 0);
  assert.equal(shadeCalls(null, 104), 0);
});

test("in an empty harbour the beam sweeps the water only in the dark", () => {
  const { scene } = openHarbour();
  try {
    for (const width of [170, 640, 1280]) {
      scene.setHarbourSize(width, 360);
      assert.equal(scene.turnBeam([], null, 0, false, "day", false), undefined, `by day, ${width} wide`);
      const points = [];
      for (let frame = 0; frame <= 1100; frame++) {
        const pool = scene.turnBeam([], null, frame, false, "night", false);
        assert.ok(pool && pool.x >= 0 && pool.x < width && pool.y > 246 && pool.y < 360, `frame ${frame}, ${width} wide`);
        points.push(pool.x);
      }
      assert.ok(points[270] > width * 0.75 && points[790] < width * 0.25, `it reaches both sides, ${width} wide`);
      assert.ok(Math.abs(points[50] - points[1097]) < width * 0.02, `it comes again after 35 seconds, ${width} wide`);
    }
  } finally { scene.setHarbourSize(640, 360); }
});

test("a still beam rests on the first caller or on one patch of water", () => {
  const { scene } = openHarbour();
  let water;
  for (let frame = 0; frame < 400; frame++) onBerth(scene.turnBeam(hits, null, frame, true, "night", false), hits[3], frame);
  for (let frame = 400; frame < 800; frame++) {
    const pool = scene.turnBeam([], null, frame, true, "night", false);
    water ??= { ...pool };
    assert.deepEqual(pool, water, `frame ${frame}`);
  }
});

test("light reaches every row from the lantern to the chosen berth", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node");
  const { hits } = sail(scene, [conn], { selected: conn, dimsOthers: true });
  const pool = scene.turnBeam(hits, hits[0].key, 0, true, "night", true);
  const paper = openPaper();
  scene.drawBeam(paper.ctx, pool, "night");
  const rows = new Set([...paper.pixels.keys()].map((spot) => Math.floor(spot / 1000)));
  for (let y = scene.LANTERN.y + 1; y <= pool.y; y++) assert.ok(rows.has(y), `row ${y}`);
});

test("all the vessels and lamps stand still when motion is off", () => {
  const { scene } = openHarbour({ reducedMotion: true });
  const conns = [listener(3000, "node"), listener(3001, "node", { clients: 2 }), listener(3002, "node", { leftover: true }), listener(3003, "ssh")];
  const expected = [held("taken", conns[3]), missing(4000),
    ...["coming", "silent", "ended"].map((is, i) => missing(4001 + i, "", { start: { is, code: 1 } }))];
  const picture = (frame) => {
    const { ctx, pixels } = openPaper();
    ctx.fillStyle = "#214a5c";
    ctx.fillRect(0, 0, 640, 360);
    scene.drawBoats(ctx, [], new Map(), null, frame, "night", { listenConns: conns, expected, still: true });
    return pixels;
  };
  const [before, after] = [0, 397].map(picture);
  assert.deepEqual([...after].filter(([spot, color]) => before.get(spot) !== color), []);
  assert.equal(after.size, before.size);
});
