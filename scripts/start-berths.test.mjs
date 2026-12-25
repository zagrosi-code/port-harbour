// The berth of a port whose server is on its way: a pilot boat waits there, with a word on its hull.
import assert from "node:assert/strict";
import test from "node:test";
import { assertEachHasPlace, assertStandsOut, berths, find, held, keyOf, missing } from "./berths.mjs";
import { assertEachIsClear, forwards, sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { open, tooltip } from "./scene-keyboard.mjs";
import { contrast, openPaper } from "./scene-paper.mjs";

const DEV = "npm: dev";
const sent = (entry, is = "coming") => ({ ...entry, starter: DEV, start: is === "ended" ? { is, by: DEV, code: 1 } : { is } });
/** What the hull says, which is all that a berth can say of itself without a pointer. */
const WORDS = { coming: "COMING", silent: "LATE" };
const pixelsOf = ({ paper }) => [...paper.pixels].sort().join(" ");
const outline = ({ paper }) => [...paper.pixels.keys()].sort().join(" ");

test("a pilot boat with a word on its hull waits in the berth of a server that is on its way", () => {
  for (const [is, word] of Object.entries(WORDS)) for (const name of ["Web app", ""]) {
    const { scene } = openHarbour();
    const at = (...expected) => sail(scene, [], { expected });
    const empty = at(missing(3000, name));
    const { paper, hits: [hit], ...picture } = at(sent(missing(3000, name), is));
    const found = find(scene, paper, word, hit);
    assertStandsOut(found, word);
    for (const [x, y] of found.strokes) assert.equal(scene.hitAt([hit], x + 0.5, y + 0.5).shipHit, hit, "a click on the word chooses the berth");
    assertStandsOut(paper.read(3000, hit), "its number");
    if (name) assertStandsOut(find(scene, paper, name, hit), name);
    assert.notEqual(outline({ paper, ...picture }), outline(empty), "its shape tells it apart");
    for (const other of ["COMING", "LATE", "TAKEN"]) if (other !== word) assert.equal(find(scene, paper, other, hit), undefined, other);
    // Nothing is left of it afterwards.
    assert.equal(pixelsOf(at(sent(missing(3000, name), "ended"))), pixelsOf(empty));
  }
});

test("of two folders that expect one port, the berth tells of the one whose server is nearer", () => {
  const { scene } = openHarbour();
  const word = (...starts) => {
    const expected = starts.map((is, i) => ({ ...(is ? sent(missing(3000), is) : missing(3000)), folder: `folder-${i}` }));
    const { paper, hits: [hit] } = sail(scene, [], { expected });
    return ["COMING", "LATE"].filter((word) => find(scene, paper, word, hit)).join();
  };
  assert.deepEqual([word("silent", "coming"), word(undefined, "silent"), word("ended", undefined), word("ended", "coming")], ["COMING", "LATE", "", "COMING"]);
});

test("nobody moves when a server is sent for, and when it comes", () => {
  const { scene } = openHarbour();
  const conns = town(9);
  const expected = [missing(3500, "Web app"), missing(4500, "API")];
  const homes = (expected, ...more) => sail(scene, [...conns, ...more], { expected }).hits.map(({ port, home }) => [port, home]).sort();
  const before = homes(expected);
  assert.deepEqual(homes(expected.map((entry) => sent(entry))), before);
  const server = listener(3500, "node");
  assert.deepEqual(homes([held("up", server), sent(expected[1], "silent")], server), before);
});

test("a harbour full of vessels and pilot boats can still be read", () => {
  for (const [conns, expected] of [[[], berths(12)], [town(6), berths(6)], [town(11), berths(10, 30_000)], [town(18), berths(18, 30_000)],
    [town(30), berths(20)], [forwards(20), berths(20)], [town(40), berths(50)], [town(80), berths(50)], [town(150), berths(50)], [[], berths(50)]]) {
    const { scene } = openHarbour();
    const all = expected.map((entry, i) => i % 3 === 2 ? entry : sent(entry, i % 3 ? "silent" : "coming"));
    assertEachHasPlace(scene, conns, all);
    const listening = new Set(conns.map(({ port }) => port));
    for (let frame = 0; frame < 4000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { expected: all, frame });
      if (hits.length > 90) continue;
      for (const { port, start } of all.filter(({ port, start }) => start && !listening.has(port))) {
        const hit = hits.find(({ key }) => key === keyOf(port));
        const what = `${WORDS[start.is]} at ${port} of ${hits.length} in frame ${frame}`;
        const found = find(scene, paper, WORDS[start.is], hit);
        assertStandsOut(found, what);
        for (const [x, y] of found.strokes) assert.equal(scene.hitAt(hits, x + 0.5, y + 0.5).shipHit, hit, `${what} answers`);
      }
    }
  }
});

test("in a crowd, where there is no room for a boat, an arrow points at the number", () => {
  for (const [conns, count] of [[town(91), 20], [town(150), 50]]) {
    const { scene } = openHarbour();
    const expected = berths(count, 30_000);
    const { port } = expected[7];
    const [plain, coming] = [missing(port), sent(missing(port))].map((entry) => sail(scene, conns, { expected: expected.with(7, entry) }));
    const { x, y, w, h } = coming.hits.find((hit) => hit.key === keyOf(port));
    const number = coming.paper.read(port, { x, y, w, h });
    assertStandsOut(number, String(port));
    const changed = [...coming.paper.pixels].filter(([spot, color]) => plain.paper.pixels.get(spot) !== color).map(([spot, color]) => [spot % 1000, Math.floor(spot / 1000), color]);
    const left = Math.min(...number.strokes.map(([x]) => x));
    const arrow = changed.filter(([, , color]) => color === number.ink);
    assert.equal(arrow.length, 3, `${conns.length}: ${changed.join(" ")}`);
    for (const [at] of arrow) assert.ok(at >= left - 4 && at < left, `${at} beside the number at ${left}`);
    for (const [at, row, ground] of changed) {
      if (at > x && at < left && row >= y && row < y + h && ground !== number.ink) assert.ok(contrast(ground, number.ink) >= 4.5, `${at} on ${ground}`);
    }
    // The sticks of the board move with its edges.
    for (const [at, row] of changed) assert.ok(at >= x - 2 && at <= x + w + 1 && row >= y - 2 && row <= y + h + 1, `${at},${row} belongs to the berth`);
    // Everybody else can be read as before.
    assertEachIsClear(scene, conns);
    assertEachHasPlace(scene, conns, expected.map((entry) => sent(entry)));
  }
});

test("a chosen berth has its ring around the pilot boat, too", () => {
  const { scene } = openHarbour();
  const expected = [sent(missing(3000, "Web app")), missing(4000)];
  const [plain, chosen] = [undefined, keyOf(3000)].map((selected) => sail(scene, [], { expected, selected }));
  const { x, y, w, h } = chosen.hits.find(({ port }) => port === 3000);
  const line = [];
  for (let at = x; at < x + w; at++) line.push([at, y], [at, y + h - 1]);
  for (let at = y + 1; at < y + h - 1; at++) line.push([x, at], [x + w - 1, at]);
  const seen = line.filter(([x, y]) => chosen.paper.pixels.get(y * 1000 + x) !== plain.paper.pixels.get(y * 1000 + x));
  assert.equal(seen.length, line.length);
  for (const [at, row] of find(scene, chosen.paper, "COMING", { x, y, w, h }).strokes) {
    assert.ok(at > x && at < x + w - 1 && row > y && row < y + h - 1, "the word lies within");
  }
});

test("the lantern on its mast swings, and hangs still when asked to", async () => {
  const pictures = (scene) => new Set(Array.from({ length: 40 }, (_, i) => {
    const { paper, hits: [{ x, y, w }] } = sail(scene, [], { expected: [sent(missing(3000, "Web app"))], frame: i * 7 });
    // Above the board, where no water is.
    return [...paper.pixels].filter(([spot]) => spot % 1000 >= x && spot % 1000 < x + w && Math.floor(spot / 1000) < y + 7).sort().join(" ");
  }));
  assert.ok(pictures(openHarbour().scene).size > 1);
  assert.equal(pictures(openHarbour({ reducedMotion: true }).scene).size, 1);
  // The harbour master has one, too, and so nothing in the whole picture moves.
  const view = await openHarbour({ reducedMotion: true }).visit({ expected: [sent(missing(3000))] });
  view.frame();
  const still = view.frame();
  for (let i = 0; i < 40; i++) assert.equal(view.frame(250), still);
});

test("a high-contrast theme gives the hull its own colours, and night lights the lantern", () => {
  const colors = { background: "#0c141f", border: "#6fc3df", text: "#fefefe" };
  for (const [conns, is] of [[[], "coming"], [[], "silent"], [town(60), "coming"]]) {
    const { scene } = openHarbour();
    const { paper, hits } = sail(scene, conns, { expected: [sent(missing(30_000, "Web app"), is)], colors });
    const found = find(scene, paper, WORDS[is], hits.find(({ port }) => port === 30_000));
    assert.deepEqual([found?.ink, found?.ground], [colors.text, [colors.background]]);
  }
  const { scene } = openHarbour();
  const at = (tod, ...expected) => sail(scene, [], { tod, expected });
  for (const tod of ["dawn", "dusk", "night"]) {
    const lights = (entry) => [...at(tod, entry).paper.pixels.values()].filter((color) => color === "#ffde3c" || color.includes("255,222,60")).length;
    assert.ok(lights(sent(missing(3000))) > lights(missing(3000)), tod);
  }
});

test("the mouse and the keyboard are told what becomes of a start", async () => {
  const words = async (...expected) => {
    const { goTo, here, move, draw, options } = await open([], { expected });
    await goTo("port 3000");
    const spoken = here();
    const [{ x, y, w, h }] = sail(openHarbour().scene, [], { expected }).hits;
    await move(x + w / 2, y + h / 2);
    assert.equal(tooltip(await draw()).join(", "), spoken);
    assert.equal(options().filter((option) => option.getAttribute("aria-label").startsWith("port 3000")).length, 1);
    return spoken;
  };
  const web = missing(3000, "Web app");
  assert.equal(await words(web), "port 3000, Expected here: Web app, Nothing listens");
  assert.equal(await words(sent(web)), "port 3000, Expected here: Web app, npm: dev is on its way");
  assert.equal(await words(sent(web, "silent")), "port 3000, Expected here: Web app, npm: dev was started, but nothing listens yet");
  assert.equal(await words(sent(web, "ended")), "port 3000, Expected here: Web app, npm: dev ended with exit code 1");
  assert.equal(await words({ ...sent(web), folder: "blog" }, { ...missing(3000), folder: "shop" }),
    "port 3000, Expected here by blog: Web app, Expected here by shop, npm: dev is on its way");
  assert.equal(await words({ ...sent(web), folder: "blog" }, { ...sent(web), folder: "shop", starter: "npm: serve" }),
    "port 3000, Expected here by blog: Web app, Expected here by shop: Web app, npm: dev is on its way, npm: serve is on its way");
});

test("Escape leads from the picture to what the chosen berth offers, unless there is no room for that", async () => {
  const { enter, key, document, inspector } = await open([], { expected: [missing(3000)] });
  const bar = document.createElement("div");
  bar.setAttribute("data-own-anchor", "");
  document.body.appendChild(bar);
  await enter();
  await key("Escape");
  assert.equal(document.activeElement, bar);
  // As a browser does with what is not drawn.
  bar.focus = () => {};
  await enter();
  await key("Escape");
  assert.equal(document.activeElement, inspector);
});

test("the harbour master holds up a lantern as long as a server is on its way", async () => {
  const picture = async (conns, ...expected) => {
    const harbour = openHarbour();
    const view = await harbour.visit({ snapshot: { conns }, expected });
    harbour.takeCalls("scenery");
    view.frame();
    return harbour.takeCalls("scenery").join("\n");
  };
  // Also where nobody has been up so far, and he has nobody to bring flowers to.
  for (const conns of [[], [listener(5432, "postgres")], [listener(5432, "postgres"), listener(5433, "postgres")]]) {
    const usual = await picture(conns, missing(3000));
    assert.equal(await picture(conns, sent(missing(3000), "ended")), usual, `${conns.length}`);
    for (const is of ["coming", "silent"]) assert.notEqual(await picture(conns, sent(missing(3000), is)), usual, `${conns.length}, ${is}`);
  }

  const { scene } = openHarbour();
  const front = scene.buildSkyline(town(6), "mediterranean").filter((building) => !building.back);
  const drawn = (frame, still, isAwaited) => {
    const paper = openPaper();
    scene.drawPortMaster(paper.ctx, front, frame, still, isAwaited);
    return paper;
  };
  const at = (...given) => pixelsOf({ paper: drawn(...given) });
  assert.notEqual(at(0, false, true), at(0, false, false));
  assert.ok(new Set(Array.from({ length: 40 }, (_, i) => at(i * 10, false, true))).size > new Set(Array.from({ length: 40 }, (_, i) => at(i * 10, false, false))).size, "it swings");
  // His usual post is behind the jukebox, where nobody would see it.
  const paper = drawn(0, false, true);
  const before = [...paper.pixels];
  scene.drawJukebox(paper.ctx, 0, false, true);
  assert.deepEqual(before.filter(([spot, color]) => paper.pixels.get(spot) !== color), []);
});
