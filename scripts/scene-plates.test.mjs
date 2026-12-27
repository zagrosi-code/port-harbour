// The plate of each berth: the lamp of its state, its number and its word, alone and in a crowd.
import assert from "node:assert/strict";
import test from "node:test";
import { assertStandsOut, held, missing } from "./berths.mjs";
import { sail, SAMPLES, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { contrast, openPaper } from "./scene-paper.mjs";
import { usual } from "./theme.mjs";

const states = [
  ["taken", "--bad", "TAKEN", "far"], ["missing", "--accent", "MISSING", "far"],
  ["failed", "--accent", "FAILED", "far"], ["late", "--accent", "LATE", "far"],
  ["starting", "--accent", "STARTING", "near"], ["connected", "--ok", "", "near"],
  ["idle", "--calm", "", "none"], ["leftover", "--wreck", "", "near"]
];
const rooms = [[170, 260, 8], [170, 900, 11], [300, 260, 16], [300, 710, 36],
  [440, 260, 24], [440, 700, 48], [640, 360, 40], [940, 604, 90]];

function fleet(state, port = 3000) {
  const start = { starting: "coming", late: "silent", failed: "ended" }[state];
  if (start || state === "missing") return { conns: [], expected: [missing(port, "", start && { start: { is: start, code: 1 } })] };
  const conn = listener(port, "node", { clients: Number(state === "connected"), leftover: state === "leftover" });
  return { conns: [conn], expected: state === "taken" ? [held("taken", conn)] : [] };
}

function berths(scene, { conns, expected }, frame = 0) {
  const front = scene.buildSkyline(conns, "mediterranean").filter((b) => !b.back);
  return scene.placeVessels(front, new Map(), null, frame, { listenConns: conns, expected });
}

function boxOf(scene, berth) {
  const { port, word } = berth.hit;
  return { ...scene.plateAt(berth), ...(berth.size === scene.LARGE ? scene.plateSize(port, word) : scene.smallPlateSize(port)) };
}

function patch(paper, { x, y }, w, h) {
  return Array.from({ length: w * h }, (_, i) => paper.pixels.get((y + Math.floor(i / w)) * 1000 + x + i % w));
}

test("each lamp has its own colour and the plate spells out who needs attention", () => {
  for (const [state, ink, word] of states) {
    const { scene } = openHarbour();
    const f = fleet(state);
    const { paper } = sail(scene, f.conns, { expected: f.expected });
    const [b] = berths(scene, f);
    const { x, y } = scene.lampAt(b);
    const what = state;
    assert.ok(patch(paper, { x: x - 4, y: y - 4 }, 9, 9).includes(usual[ink]), `${what}, ${usual[ink]}`);
    const box = boxOf(scene, b);
    assertStandsOut(paper.read(3000, box), what);
    assert.equal(b.hit.word?.toUpperCase() ?? "", word, what);
    if (word) assertStandsOut(paper.read(word, box), what);
    else for (const [, , other] of states) if (other) assert.equal(paper.read(other, box), undefined, what);
  }
});

test("one scan that misses a server leaves its berth without a word or a call for light", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node");
  for (const is of ["up", "taken", "unclear"]) {
    const expected = [held(is, conn)];
    const { hits: [hit] } = sail(scene, [], { expected });
    assert.equal(hit.word, undefined, is);
    assert.equal(scene.turnBeam([hit], null, 0, true, "day", false), undefined, is);
    assert.equal(scene.wordForEmpty([...expected, missing(conn.port)]), "missing");
  }
});

test("the lamp of a server stays dark at an expected port while nobody is connected and nobody can tell whose server it is", () => {
  const { scene } = openHarbour();
  const conn = listener(3000, "node", { clients: 0 });
  const busy = { ...conn, clients: 2 };
  for (const others of [0, 120]) for (const [server, ink, ...is] of [
    [conn, undefined, "unclear"], [conn, undefined, "unclear", "unclear"], [conn, "--calm", "unclear", "up"], [conn, "--calm", "up"],
    [conn, "--calm"], [conn, "--bad", "unclear", "taken"], [busy, "--ok", "unclear"]
  ]) {
    const conns = [server, ...town(others)];
    const expected = is.map((one, i) => ({ ...held(one, server), folder: `folder-${i}` }));
    const { paper, of } = sail(scene, conns, { expected });
    const own = berths(scene, { conns, expected }).find(({ hit }) => hit.port === 3000);
    const { x, y } = scene.lampAt(own);
    const seen = patch(paper, { x: x - 2, y: y - 2 }, 5, 5);
    const lamps = Object.values(usual).filter((color) => states.some(([, ink]) => usual[ink] === color) && seen.includes(color));
    assert.deepEqual(lamps, ink ? [usual[ink]] : [], `${is} among ${others}`);
    assert.ok(paper.read(3000, of(server)), "its number can be read");
  }
});

test("the pilot waits beside a late start as well as one on its way", () => {
  const { scene } = openHarbour();
  for (const state of ["missing", "starting", "late"]) {
    const f = fleet(state);
    const { paper } = sail(scene, f.conns, { expected: f.expected });
    const [b] = berths(scene, f);
    const below = patch(paper, { x: b.x, y: b.y + 12 }, b.width, 12);
    for (const color of [scene.COAT.background, scene.COAT.border]) {
      assert.equal(below.includes(color), state !== "missing", `${state}: ${color}`);
    }
  }
});

test("only lamps in the dark cast their near or far glow on the water", () => {
  for (const [state, ink, , reach] of states) {
    const { scene } = openHarbour();
    const f = fleet(state);
    const [b] = berths(scene, f);
    const { x, y } = scene.lampAt(b);
    const rgb = scene.parseColor(usual[ink]).join(",");
    for (const tod of ["day", "dusk", "night", "dawn"]) {
      let distance = 0;
      const ctx = { fillText() {}, fillRect(left, top, w, h) {
        if (top <= y && y < top + h && this.fillStyle.startsWith(`rgba(${rgb},`)) {
          distance = Math.max(distance, x - left, left + w - 1 - x);
        }
      } };
      scene.drawBoats(ctx, [], new Map(), null, 0, tod, { expected: f.expected, listenConns: f.conns });
      const what = `${state}, ${tod}: it reaches ${distance}`;
      if (tod === "day" || reach === "none") assert.equal(distance, 0, what);
      else assert.ok(reach === "far" ? distance > 20 : distance > 0 && distance <= 10, what);
    }
  }
});

test("nothing glows around a lamp in a high-contrast theme", () => {
  const { scene } = openHarbour();
  const colors = { background: "#000000", border: "#6fc3df", text: "#ffffff" };
  const calls = (f, tod) => {
    const found = [];
    const ctx = { fillText() {}, fillRect(...box) { found.push(`${this.fillStyle} ${box}`); } };
    const [berth] = berths(scene, f);
    scene.drawBerths(ctx, [berth], { night: tod === "night", still: false, colors });
    return found.filter((call) => call.startsWith("rgba"));
  };
  for (const [state] of states) assert.deepEqual(calls(fleet(state), "night"), calls(fleet(state), "day"), state);
});

function lampInk(scene, berth, frame, still, point) {
  const paper = openPaper();
  scene.drawState(paper.ctx, { ...berth, tick: frame }, still);
  return paper.pixels.get(point);
}

for (const [state, ink] of states) test(`the ${state} lamp keeps its rhythm and holds steady when motion stops`, () => {
  const { scene } = openHarbour();
  const [b] = berths(scene, fleet(state));
  const paper = openPaper();
  scene.drawState(paper.ctx, b, true);
  const point = [...paper.pixels].find(([, color]) => color === usual[ink])?.[0];
  assert.ok(point);
  const period = state === "taken" ? 120 : 90;
  const bright = usual[ink];
  const dim = new Set();
  let full = 0;
  for (let frame = 0; frame < period; frame++) {
    const color = lampInk(scene, b, frame, false, point);
    if (color === bright) full++;
    else {
      assert.ok(scene.parseColor(color).some((v, i) => v < scene.parseColor(bright)[i]), `frame ${frame}: ${color}`);
      dim.add(color);
    }
    assert.equal(lampInk(scene, b, frame + period, false, point), color, `frame ${frame + period}`);
    assert.equal(lampInk(scene, b, frame, true, point), bright, `frame ${frame}`);
  }
  const expected = state === "taken" ? 105 : state === "starting" ? 45 : period;
  assert.equal(full, expected, `bright for ${full} of ${period} frames`);
  assert.equal(dim.size, Number(expected < period));
});

test("the small lamps have the shapes of the large ones in five pixels each way", () => {
  const shapes = new Map();
  for (const [state, ink] of states.filter(([state]) => !["late", "failed"].includes(state))) {
    const { scene } = openHarbour();
    const f = fleet(state);
    f.conns.push(...Array.from({ length: 90 }, (_, i) => listener(4000 + i, "node")));
    const { paper } = sail(scene, f.conns, { expected: f.expected, still: true });
    const b = berths(scene, f).find((b) => b.hit.port === 3000);
    const what = state;
    assert.notEqual(b.size, scene.LARGE, what);
    const { x, y } = scene.lampAt(b);
    const glass = paper.pixels.get((y - 3) * 1000 + x);
    const colors = patch(paper, { x: x - 3, y: y - 3 }, 7, 7);
    assert.ok(colors.includes(usual[ink]), what);
    const shape = colors.map((c) => c === glass ? "." : c === usual[ink] ? "#" : "+");
    const occupied = shape.flatMap((c, i) => c === "." ? [] : [i]);
    for (const side of [(i) => i % 7, (i) => Math.floor(i / 7)]) {
      assert.deepEqual([Math.min(...occupied.map(side)), Math.max(...occupied.map(side))], [1, 5], what);
    }
    const key = shape.join("");
    shapes.set(key, [...shapes.get(key) ?? [], state]);
    assert.equal(colors.includes(usual["--core"]), ["taken", "connected"].includes(state), what);
  }
  // Whoever is well has a cone, with clients one that burns.
  assert.deepEqual([...shapes.values()].filter((same) => same.length > 1), [["connected", "idle"]]);
  assert.equal(shapes.size, 5);
});

test("the spotlight leaves warning plates unchanged and dims the other healthy plates", () => {
  const { scene } = openHarbour();
  const chosen = listener(2999, "ssh");
  const f = { conns: [chosen], expected: [] };
  for (const [i, [state]] of states.entries()) {
    const one = fleet(state, 3000 + i);
    f.conns.push(...one.conns);
    f.expected.push(...one.expected);
  }
  const draw = (selected) => sail(scene, f.conns, { selected, expected: f.expected, still: true, dimsOthers: true }).paper;
  const before = draw();
  const after = draw(chosen);
  for (const b of berths(scene, f)) {
    const { port, word } = b.hit;
    const what = `${port}, ${word}`;
    const box = boxOf(scene, b);
    const number = after.read(port, box);
    assertStandsOut(number, what);
    if (word) {
      assertStandsOut(after.read(word.toUpperCase(), box), what);
      assert.deepEqual(patch(after, box, box.w, box.h), patch(before, box, box.w, box.h), what);
    } else if (port !== chosen.port) {
      const old = before.read(port, box);
      assert.ok(contrast(number.ground[0], "#000000") < contrast(old.ground[0], "#000000"), what);
    }
  }
});

function crowded(count, mixed) {
  const conns = [], expected = [];
  for (let i = 0; i < count; i++) {
    const port = 3000 + i;
    if (mixed && i % 3 === 1) expected.push(missing(port));
    else {
      const conn = listener(port, `process-${i}`, i % 9 === 8 ? SAMPLES.forward : {});
      conns.push(conn);
      if (mixed && i % 3 === 0) expected.push(held("taken", conn));
    }
  }
  return { conns, expected };
}

for (const [w, h, limit] of rooms) {
  test(`vessels stay at full size up to ${limit} ports in a ${w} by ${h} harbour`, () => {
    const { scene } = openHarbour();
    try {
      scene.setHarbourSize(w, h);
      for (const count of [1, Math.ceil(limit / 2), limit]) {
        const places = berths(scene, crowded(count, false));
        assert.equal(places.length, count);
        assert.ok(places.every(({ size }) => size === scene.LARGE), `${count} berths`);
      }
    } finally { scene.setHarbourSize(640, 360); }
  });

  test(`every plate can be read in its own place in a ${w} by ${h} harbour`, () => {
    const { scene } = openHarbour();
    try {
      scene.setHarbourSize(w, h);
      for (const count of new Set([1, limit, Math.min(limit + 1, 90), w === 170 && h === 260 ? 39 : 90])) {
        const f = crowded(count, true);
        for (const frame of [0, 397, 5000]) {
          const { paper, hits } = sail(scene, f.conns, { frame, expected: f.expected });
          assert.equal(hits.length, count);
          for (const b of berths(scene, f, frame)) {
            const box = boxOf(scene, b);
            assert.ok(paper.read(b.hit.port, box), `${b.hit.port} of ${count} in frame ${frame}, at ${box.x},${box.y}`);
          }
        }
      }
    } finally { scene.setHarbourSize(640, 360); }
  });
}
