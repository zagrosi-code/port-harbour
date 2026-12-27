// The portraits in the details and in the help: a vessel or an empty berth as it lies in the harbour, always at night.
import assert from "node:assert/strict";
import test from "node:test";
import { held, keyOf, missing } from "./berths.mjs";
import { frame, listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { sail, SAMPLES } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { onPaper, openPaper } from "./scene-paper.mjs";

const FULL = { x: 0, y: 0, w: 88, h: 64 };

function portraitOf(scene, sitter, colors) {
  const paper = openPaper();
  scene.drawPortrait(paper.ctx, sitter, colors);
  return paper;
}

/** Every vessel of this harbour at night, on a paper of its own, where no other lies in front of it. The yachts sail to the right. */
function moored(scene, listenConns, fleet) {
  return scene.placeVessels([], new Map(), null, 0, { listenConns, ...fleet }).map((berth) => {
    const { ctx, pixels } = openPaper();
    scene.drawBerths(ctx, [{ ...berth, mirrored: false }], { night: true, still: true });
    return { ...berth, pixels };
  });
}

/** Whatever covers something in the harbour has the same colour in the portrait. Light and foam mix with the water behind them. */
function assertIsLike({ pixels }, { conn, width, x, y, pixels: harbour }) {
  const [right, down] = [(FULL.w - width) / 2 - x, 40 - y];
  const solid = [...harbour].filter(([, color]) => color.startsWith("#"));
  assert.ok(solid.length > 600, `${conn.port}: ${solid.length} pixels`);
  for (const [spot, color] of solid) assert.equal(pixels.get(spot + down * 1000 + right), color, `${conn.port}: ${spot}`);
}

test("a portrait has the hull, the flag, the freight, the lamp and the smoke that the vessel has in the harbour", () => {
  const { scene } = openHarbour();
  const conns = Object.values({ ...SAMPLES, again: {}, another: SAMPLES.container }).map((kind, i) => listener(3000 + i, `process-${i}`, {
    ...kind, clients: i % 3, ...(i % 2 && { load: { memory_bytes: i * 3e8, processes: 1, cpu_percent: i * 20 } })
  }));
  const taken = listener(5000, "flask", { framework: "Flask" });
  const published = listener(5432, "docker-proxy");
  const expected = [held("taken", taken)];
  const vessels = moored(scene, [...conns, taken, published], { expected, published: new Map([[published, {}]]) });
  assert.equal(vessels.length, conns.length + 2);
  for (const vessel of vessels) {
    const { conn } = vessel;
    assertIsLike(portraitOf(scene, { port: conn.port, conn, isPublished: conn === published, expected: conn === taken ? expected : [] }), vessel);
  }
  assert.ok(portraitOf(scene, { port: 5000, conn: taken, expected }).read("TAKEN", FULL));
});

test("a load at the edge of a step looks the same in a portrait and in the harbour", () => {
  const [heavy, between, light] = [6e8, 4.8e8, 4e8].map((memory_bytes) => listener(3000, "node", { load: { memory_bytes, processes: 1 } }));
  const [falling, rising] = [[heavy, between], [light, between]].map((conns) => {
    const { scene } = openHarbour();
    return conns.map((conn) => {
      const [vessel] = moored(scene, [conn]);
      const portrait = portraitOf(scene, { port: 3000, conn });
      assertIsLike(portrait, vessel);
      return [...portrait.pixels].join();
    });
  });
  assert.equal(falling[1], falling[0]);
  assert.equal(rising[1], rising[0]);
  assert.notEqual(falling[1], rising[1]);
});

test("the portrait of an empty berth says what the harbour says there, by its word and its name", () => {
  const { scene } = openHarbour();
  for (const [word, start] of [["MISSING"], ["STARTING", { is: "coming" }], ["LATE", { is: "silent" }], ["FAILED", { is: "ended", code: 1 }]]) {
    const expected = [missing(8025, "Mail", { starter: "npm: mail", start })];
    const portrait = portraitOf(scene, { port: 8025, expected });
    for (const words of [8025, word, "Mail"]) assert.ok(portrait.read(words, FULL), `${word}: ${words}`);
    const { hits: [{ key, word: said }] } = sail(scene, [], { expected });
    assert.deepEqual([key, said.toUpperCase()], [keyOf(8025), word]);
  }
});

test("a portrait is taken at night, stays inside its frame and never moves", () => {
  const { scene, clock } = openHarbour();
  const night = scene.skyForTime("night");
  const conn = listener(4000, "node", { framework: "Express", clients: 9, load: { memory_bytes: 3e9, processes: 1, cpu_percent: 300 } });
  const sitters = [{ port: 4000, conn }, { port: 65535, expected: [missing(65535, "A long name of a port", { start: { is: "coming" } })] }];
  for (const sitter of sitters) {
    const { pixels } = portraitOf(scene, sitter);
    assert.deepEqual([0, 63 * 1000].map((corner) => pixels.get(corner)), [night.skyLow, night.waterMid]);
    clock.now += 12_345;
    assert.deepEqual([...portraitOf(scene, sitter).pixels], [...pixels]);
  }
  const covered = [...portraitOf(scene, sitters[1]).pixels.keys()];
  assert.ok(covered.every((spot) => spot >= 0 && spot < FULL.h * 1000 && spot % 1000 < FULL.w), "however long its name is");
});

test("in a high-contrast theme plate and board have the colours of VS Code there too", () => {
  const { scene } = openHarbour();
  const colors = { background: "#000000", border: "#6fc3df", text: "#ffffff" };
  for (const sitter of [{ port: 3000, conn: listener(3000, "node") }, { port: 3000, expected: [missing(3000, "Web app")] }]) {
    const { ink, ground } = portraitOf(scene, sitter, colors).read(3000, FULL);
    assert.deepEqual([ink, ground], [colors.text, [colors.background]]);
  }
});

test("the portrait of what is chosen stands above its details, and only eyes find it", async (t) => {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const papers = onPaper(page.document);
  const row = listenerAt(3000, { framework: "Vite" });
  await page.say({ type: "snapshot", data: frame(row) }, { type: "expected", ports: [missing(8025, "Mail")] });
  const plate = () => page.all(".plate").map(({ children: [portrait, words] }) => {
    const [canvas] = portrait.children;
    assert.deepEqual([canvas.nodeName, ...["aria-hidden", "width", "height"].map((name) => canvas.getAttribute(name))], ["CANVAS", "true", "88", "64"]);
    return [textOf(words.children[0]), papers.get(canvas)];
  })[0];
  for (const [port, others] of [[3000, []], [8025, ["MISSING", "Mail"]]]) {
    const chosen = page.all(".row").find((one) => textOf(one).startsWith(String(port)));
    chosen.click();
    await page.say();
    const [title, paper] = plate();
    assert.equal(title, String(port));
    for (const words of [port, ...others]) assert.ok(paper.read(words, FULL), `${words}`);
  }
});
