// The berths of expected ports in the picture: empty as long as nobody listens there, and with a word if somebody else does.
import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLES, assertEachIsClear, forwards, sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { label, open, portOf, tooltip } from "./scene-keyboard.mjs";
import { contrast, openPaper } from "./scene-paper.mjs";

const missing = (port, name = "", extra) => ({ port, label: name, now: { is: "missing" }, ...extra });
const NAMES = ["Web app", "API", "", "Postgres", "Mail", "Admin"];
/** This many expected ports without a server. */
const berths = (count, first = 3000) => Array.from({ length: count }, (_, i) => missing(first + i * 111, NAMES[i % NAMES.length]));
/** What is said of a port at which this listener is. */
const held = (is, conn, name = "Web app") => {
  const { proto, ipv6, local, remote, pid, process, user } = conn;
  return { port: conn.port, label: name, now: { is, by: { program: process }, row: { proto, ipv6, local, remote, pid, process, user } } };
};
const keyOf = (port) => `expected:${port}`;
const outline = ({ paper }) => [...paper.pixels.keys()].sort().join(" ");

/** Where these words can be read in full within a box, in which ink and on what ground. */
function find(scene, paper, words, { x, y, w, h }) {
  const sample = openPaper();
  scene.drawPixelText(sample.ctx, words, 0, 0, "#ffffff");
  const strokes = [...sample.pixels.keys()].map((spot) => [spot % 1000, Math.floor(spot / 1000)]);
  const gaps = [];
  for (let dx = 0; dx < words.length * 4 - 1; dx++) for (let dy = 0; dy < 5; dy++) if (!sample.pixels.has(dy * 1000 + dx)) gaps.push([dx, dy]);
  for (let top = Math.floor(y); top + 5 <= y + h; top++) {
    for (let left = Math.floor(x); left + words.length * 4 - 1 <= x + w; left++) {
      const at = ([dx, dy]) => paper.pixels.get((top + dy) * 1000 + left + dx);
      const ink = at(strokes[0]);
      if (!ink || strokes.some((spot) => at(spot) !== ink) || gaps.some((spot) => at(spot) === ink)) continue;
      return { ink, ground: [...new Set(gaps.map(at))], strokes: strokes.map(([dx, dy]) => [left + dx, top + dy]) };
    }
  }
}

function assertStandsOut(found, what) {
  assert.ok(found, `${what} can be read`);
  for (const ground of found.ground) assert.ok(ground && contrast(found.ink, ground) >= 4.5, `${what} stands out from ${ground}`);
}

/** Every listener has a vessel and every port without one a berth, all in the harbour and with a number to read and to point at. */
function assertEachHasPlace(scene, conns, expected) {
  const used = new Set(conns.map(({ port }) => port));
  const empty = [...new Set(expected.map(({ port }) => port))].filter((port) => !used.has(port));
  const taken = new Set(expected.filter(({ now }) => now.is === "taken").map(({ port }) => port));
  for (let frame = 0; frame < 4000; frame += 397) {
    const { paper, hits } = sail(scene, conns, { frame, expected });
    assert.deepEqual(hits.map(({ port }) => port).sort(), [...conns.map(({ port }) => port), ...empty].sort());
    for (const hit of hits) {
      const what = `${hit.port} of ${conns.length} and ${expected.length} in frame ${frame}`;
      assert.ok(hit.x >= 0 && hit.x + hit.w <= 640 && hit.y >= 230 && hit.y + hit.h <= 352, `${what} is in the harbour`);
      const number = paper.read(hit.port, hit);
      assert.ok(number, `${what} can be read`);
      // The smoke of a ferry may pass the hulls behind it, but no board.
      if (!hit.conn) assertStandsOut(number, what);
      // Up to this many there is room for the word.
      const word = taken.has(hit.port) && hits.length <= 90 && find(scene, paper, "TAKEN", { ...hit, y: hit.deck, h: 14 });
      if (word !== false) assertStandsOut(word, `TAKEN on ${what}`);
      for (const [x, y] of [...number.strokes, ...(word ? word.strokes : [])]) {
        assert.equal(scene.hitAt(hits, x + 0.5, y + 0.5).shipHit, hit, `${what} answers`);
      }
    }
  }
}

test("an expected port has a berth as long as nobody listens there, with its number and its name", () => {
  for (const count of [1, 2, 6, 12]) {
    const { scene } = openHarbour();
    const expected = berths(count);
    assertEachHasPlace(scene, [], expected);
    const { paper, hits } = sail(scene, [], { expected });
    for (const { port, label } of expected) {
      const hit = hits.find(({ key }) => key === keyOf(port));
      assert.ok(hit, `${port} is reached by its own key`);
      if (label) assertStandsOut(find(scene, paper, label, hit), `${label} at ${port}`);
    }
  }
});

test("its shape tells an empty berth from every vessel, without a colour", () => {
  const { scene } = openHarbour();
  const empty = outline(sail(scene, [], { expected: [missing(3000)] }));
  assert.ok(empty);
  for (const [kind, extra] of Object.entries(SAMPLES)) assert.notEqual(outline(sail(scene, [listener(3000, "node", extra)])), empty, kind);
});

test("the server comes to the berth of its port and leaves it empty, and all others stay where they are", () => {
  const { scene } = openHarbour();
  const conns = town(9);
  const expected = [missing(3500, "Web app"), missing(4500, "API")];
  const places = (...more) => new Map(sail(scene, [...conns, ...more], { expected }).hits.map(({ key, home }) => [key, home]));
  const before = places();
  const server = listener(3500, "node", { framework: "Vite" });
  for (const pid of [1, 2]) {
    const now = { ...server, pid };
    const during = places(now);
    assert.deepEqual(during.get(scene.connKey(now)), before.get(keyOf(3500)));
    assert.equal(during.has(keyOf(3500)), false);
    during.delete(scene.connKey(now));
    for (const [key, place] of during) assert.deepEqual(place, before.get(key));
    assert.deepEqual(places(), before, "empty again");
  }
});

test("a forward that ends leaves its berth as wide as it was, so that nobody else moves", () => {
  const { scene } = openHarbour();
  const boats = town(5).map((conn, i) => listener(conn.port, `boat-${i}`));
  const tunnel = listener(5432, "ssh", SAMPLES.forward);
  const expected = [missing(5432, "Database")];
  const at = (conns) => sail(scene, conns, { expected });
  const before = at([...boats, tunnel]);
  const { paper, hits } = at(boats);
  for (const conn of boats) assert.deepEqual(hits.find(({ key }) => key === scene.connKey(conn)).home, before.of(conn).home, String(conn.port));
  const empty = hits.find(({ key }) => key === keyOf(5432));
  assert.deepEqual(empty.home, before.of(tunnel).home);
  assert.equal(Math.round(empty.x + empty.w / 2), Math.round(empty.home.x), "it lies in the middle of that room");
  for (const words of ["5432", "Database"]) assertStandsOut(find(scene, paper, words, empty), words);
  assert.deepEqual(at([...boats, tunnel]).hits, before.hits);
});

test("a server with two addresses leaves the berth empty that the port had before", () => {
  const { scene } = openHarbour();
  const [one, other] = town(2);
  const expected = [missing(5432)];
  const twins = [listener(5432, "postgres"), listener(5432, "postgres", { ipv6: true, local: "[::1]:5432" })];
  const emptyAt = (...conns) => sail(scene, conns, { expected }).hits.find(({ key }) => key === keyOf(5432))?.home;
  emptyAt(one, other);
  const before = emptyAt(other);
  assert.equal(emptyAt(other, ...twins), undefined);
  assert.deepEqual(emptyAt(other), before);
  // The one in that berth ends before the other.
  emptyAt(other, ...twins);
  const last = sail(scene, [other, twins[1]], { expected }).of(twins[1]).home;
  assert.deepEqual(emptyAt(other), last);
});

test("a vessel stays where it is when its port becomes expected, and when it is no longer", () => {
  const { scene } = openHarbour();
  const conns = town(12);
  const places = (expected) => new Map(sail(scene, conns, { expected }).hits.map(({ key, home }) => [key, home]));
  const before = places([]);
  for (const expected of [conns.slice(3, 6).map((conn) => held("up", conn)), []]) assert.deepEqual(places(expected), before);
});

test("two servers at one expected port have two vessels, and two folders that expect one port have one berth", () => {
  const { scene } = openHarbour();
  const twins = [listener(3000, "node"), listener(3000, "node", { ipv6: true, local: "[::1]:3000" })];
  assert.equal(sail(scene, twins, { expected: [missing(3000)] }).hits.length, 2);
  const both = [missing(3000, "Blog", { folder: "blog" }), missing(3000, "Shop", { folder: "shop" })];
  assert.equal(sail(scene, [], { expected: both }).hits.length, 1);
  const datagrams = listener(3000, "dns", { proto: "UDP" });
  assert.equal(sail(scene, [datagrams], { expected: [missing(3000)] }).hits.length, 2, "a UDP socket is no server");
});

test("a harbour full of vessels, taken ports and empty berths can still be read", () => {
  for (const [conns, expected] of [[town(6), berths(6)], [town(11), berths(10, 30_000)], [town(18), berths(18, 30_000)], [town(30), berths(20)],
    [forwards(20), berths(20)], [town(80), berths(50)], [town(150), berths(50)], [[], berths(50)]]) {
    assertEachHasPlace(openHarbour().scene, conns, expected);
    // Whoever has come by turns lies side by side.
    const { scene } = openHarbour();
    const some = (count) => [conns.slice(0, count), [...expected.slice(0, count), ...conns.slice(0, count).map((conn) => held("taken", conn))]];
    for (let count = 1; count < conns.length; count++) sail(scene, some(count)[0], { expected: some(count)[1] });
    assertEachHasPlace(scene, ...some(200));
  }
});

test("a name has room, or is cut short with a mark, and touches no neighbour", () => {
  const { scene } = openHarbour();
  const long = "The administration of the shop";
  const expected = [...berths(5), missing(8080, long)];
  const { paper, hits } = sail(scene, town(6), { expected });
  for (const { port, label } of expected.slice(0, 5)) {
    if (label) assertStandsOut(find(scene, paper, label, hits.find((hit) => hit.port === port)), label);
  }
  const { x, y, w, h } = hits.find(({ port }) => port === 8080);
  assert.equal(find(scene, paper, long, { x: 0, y, w: 640, h }), undefined);
  const start = Array.from(long, (_, i) => `${long.slice(0, long.length - 1 - i).trim()}.`).find((words) => find(scene, paper, words, { x, y, w, h }));
  assert.ok(start.length > 4, `reads ${start}`);
  for (const one of hits) for (const other of hits) {
    if (one === other || one.home.y !== other.home.y) continue;
    assert.ok(one.x + one.w <= other.x || other.x + other.w <= one.x, `${one.port} and ${other.port}`);
  }
});

test("a name that pixel letters cannot write leaves the number alone", () => {
  const { scene } = openHarbour();
  const alone = outline(sail(scene, [], { expected: [missing(3000)] }));
  for (const name of ["Веб", "网站", "🚀", "  "]) assert.equal(outline(sail(scene, [], { expected: [missing(3000, name)] })), alone, name);
  for (const [name, written] of [["Café", "Cafe"], ["web_app", "web app"], ["Shop (old)", "Shop old"]]) {
    const { paper, hits: [hit] } = sail(openHarbour().scene, [], { expected: [missing(3000, name)] });
    assertStandsOut(find(scene, paper, written, hit), name);
  }
});

test("an empty berth does not drift, and stands quite still when asked to", () => {
  const { scene } = openHarbour();
  const at = (scene, frame) => sail(scene, [], { expected: berths(4), frame });
  const { hits } = at(scene, 0);
  const pictures = new Set();
  for (let frame = 0; frame < 4000; frame += 97) {
    const now = at(scene, frame);
    assert.deepEqual(now.hits, hits, `frame ${frame}`);
    pictures.add([...now.paper.pixels].join(" "));
  }
  assert.ok(pictures.size > 1, "there is life in the water around it");
  const still = openHarbour({ reducedMotion: true }).scene;
  const picture = (frame) => [...at(still, frame).paper.pixels].join(" ");
  assert.equal(picture(1000), picture(0));
});

test("whoever has taken a port carries that word, and nobody else does", () => {
  for (const [kind, extra] of Object.entries(SAMPLES)) {
    const { scene } = openHarbour();
    const conn = listener(3000, "node", extra);
    const word = (is) => {
      const { paper, hits, of } = sail(scene, [conn], { expected: is ? [is === "not told" ? { port: 3000, label: "" } : held(is, conn)] : [] });
      return { found: find(scene, paper, "TAKEN", of(conn)), hits, number: paper.read(3000, of(conn)) };
    };
    const { found, hits, number } = word("taken");
    assertStandsOut(found, `TAKEN on a ${kind}`);
    assertStandsOut(number, `the number of a ${kind}`);
    for (const [x, y] of found.strokes) assert.equal(scene.hitAt(hits, x + 0.5, y + 0.5).shipHit, hits[0]);
    for (const is of ["up", "unclear", "not told", undefined]) assert.equal(word(is).found, undefined, `${kind}, ${is}`);
  }
});

test("in a crowd, where there is no room for the word, a mark at its number tells who has taken a port", () => {
  for (const conns of [town(91), town(120), town(200)]) {
    const { scene } = openHarbour();
    const conn = conns[17];
    const [plain, taken] = ["up", "taken"].map((is) => sail(scene, conns, { expected: [held(is, conn)] }));
    assertStandsOut(taken.paper.read(conn.port, taken.of(conn)), String(conn.port));
    const { x, y, w, h } = taken.of(conn);
    const changed = [...taken.paper.pixels].filter(([spot, color]) => plain.paper.pixels.get(spot) !== color).map(([spot]) => [spot % 1000, Math.floor(spot / 1000)]);
    assert.ok(changed.length >= 5, `${conns.length}: ${changed.length} pixels`);
    for (const [left, top] of changed) assert.ok(left >= x - 6 && left <= x + w && top >= y && top <= y + h, `${left},${top}`);
    assertEachIsClear(scene, conns);
  }
});

const DARK = { background: "#0c141f", border: "#6fc3df", text: "#fefefe" };
const LIGHT = { background: "#ffffff", border: "#0f4a85", text: "#292929" };

test("a chosen berth has a ring around it that can be seen, also in a crowd and in any theme", () => {
  for (const [conns, count, margin] of [[[], 3, 0], [town(40), 50, 1], [town(150), 50, 1]]) for (const colors of [undefined, DARK, LIGHT]) {
    const { scene } = openHarbour();
    const expected = berths(count, 30_000);
    const key = keyOf(expected[count >> 1].port);
    const [plain, chosen] = [undefined, key].map((selected) => sail(scene, conns, { expected, selected, colors }));
    const { x, y, w, h } = chosen.hits.find((hit) => hit.key === key);
    const [left, top, right, bottom] = [x - margin, y - margin, x + w - 1 + margin, y + h - 1 + margin].map(Math.floor);
    const line = [];
    for (let at = left; at <= right; at++) line.push([at, top], [at, bottom]);
    for (let at = top + 1; at < bottom; at++) line.push([left, at], [right, at]);
    const isSeen = ([x, y]) => {
      const [before, now] = [plain, chosen].map(({ paper }) => paper.pixels.get(y * 1000 + x));
      // Where nothing was drawn, or only foam, there is water.
      return now !== before && (!before?.startsWith("#") || contrast(now, before) >= 3);
    };
    const what = `${conns.length} vessels, ${colors?.background}`;
    assert.ok(line.filter(isSeen).length >= 0.9 * line.length, `${what}: ${line.filter(isSeen).length} of ${line.length} pixels`);
    // It is one pixel wide, and leaves all numbers alone.
    for (const hit of plain.hits) for (const stroke of plain.paper.read(hit.port, hit).strokes) {
      assert.ok(!line.some((spot) => spot.join() === stroke.join()), `${what}: ${hit.port}`);
    }
  }
});

test("a high-contrast theme gives the boards of the harbour its own colours", () => {
  const colors = DARK;
  const { scene } = openHarbour();
  const conn = listener(4000, "node");
  for (const [conns, expected] of [[[conn], [missing(3000, "Web app"), held("taken", conn)]], [[...town(120), conn], [missing(3000, "Web app"), held("taken", conn)]]]) {
    const { paper, hits, of } = sail(scene, conns, { expected, colors });
    const empty = hits.find(({ port }) => port === 3000 && !conns.some(({ port }) => port === 3000)) ?? hits.find(({ key }) => key === keyOf(3000));
    const words = conns.length === 1
      ? [paper.read(3000, empty), find(scene, paper, "Web app", empty), find(scene, paper, "TAKEN", of(conn))]
      : [paper.read(3000, empty)];
    for (const found of words) assert.deepEqual([found?.ink, found?.ground], [colors.text, [colors.background]]);
  }
});

test("an empty berth has a lamp from dusk to dawn, and lies apart from the lighthouse", () => {
  const { scene } = openHarbour();
  const colors = (tod) => new Set(sail(scene, [], { tod, expected: [missing(3000)] }).paper.pixels.values());
  for (const tod of ["dawn", "dusk", "night"]) assert.notDeepEqual(colors(tod), colors("day"), tod);
  for (const count of [20, 50]) {
    const { paper, hits } = sail(scene, town(40), { expected: berths(count) });
    for (let x = 20; x <= 41; x++) for (let y = 200; y <= 252; y++) {
      assert.equal(paper.pixels.get(y * 1000 + x), undefined, `${count} at ${x},${y}`);
      assert.equal(scene.hitAt(hits, x, y).shipHit, undefined);
    }
  }
});

test("the mouse finds the words of an empty berth, and a click chooses it without a horn", async () => {
  const chosen = [];
  const { scene, move, click, draw, update } = await open([], { expected: [missing(3000, "Web app")], onSelect: (key) => chosen.push(key) });
  const horns = [];
  scene.audio.playHorn = (volume) => horns.push(volume);
  const [{ x, y, w, h }] = sail(openHarbour().scene, [], { expected: [missing(3000, "Web app")] }).hits;
  await move(x + w / 2, y + h / 2);
  assert.deepEqual(tooltip(await draw()), ["port 3000", "Expected here: Web app", "Nothing listens"]);
  await click(x + w / 2, y + h / 2);
  assert.deepEqual([chosen, horns], [[keyOf(3000)], []]);
  await update({ selectedKey: keyOf(3000) });
  assert.match(await draw(), /fill\(evenodd\)/, "it lies in the light");
});

test("what is expected of a port stands in the words of its vessel", async () => {
  const conn = listener(3000, "node", { framework: "Vite", clients: 0 });
  const words = async (...expected) => {
    const { goTo, here } = await open([conn], { expected });
    await goTo("port 3000");
    return here().split(", ").filter((line) => /expected|taken/i.test(line));
  };
  assert.deepEqual(await words(), []);
  assert.deepEqual(await words(held("up", conn)), ["Expected here: Web app"]);
  assert.deepEqual(await words(held("unclear", conn, "")), ["Expected here"]);
  assert.deepEqual(await words({ port: 3000, label: "Web app" }), ["Expected here: Web app"], "before anybody knows whose it is");
  assert.deepEqual(await words(held("taken", conn)), ["Taken. Expected here: Web app"]);
  assert.deepEqual(await words({ ...held("taken", conn, "Blog"), folder: "blog" }, { ...held("up", conn, "Shop"), folder: "shop" }),
    ["Taken. Expected here by blog: Blog", "Expected here by shop: Shop"]);
  // One scan has missed it, which does not count yet.
  const { options } = await open([], { expected: [held("taken", conn)] });
  assert.ok(options().map(label).includes("port 3000, Expected here: Web app, Nothing listens"));
});

test("the keyboard reaches an empty berth in its place among the vessels, and chooses it", async () => {
  const conns = town(8);
  const expected = berths(4);
  const chosen = [];
  const { scene, enter, here, key, goTo, options, withRole } = await open(conns, { expected, onSelect: (key) => chosen.push(key) });
  const rows = [...Map.groupBy(sail(scene, conns, { expected }).hits, ({ home }) => home.y)].sort(([one], [other]) => one - other)
    .map(([, hits]) => hits.sort((a, b) => a.home.x - b.home.x));
  await enter();
  const heard = [here()];
  while (heard.length < 12 && await key("ArrowRight")) heard.push(here());
  assert.deepEqual(heard.map(portOf), rows.flat().map(({ port }) => port));

  // Up and down lead to whoever is nearest in the next row, a vessel or not.
  const reached = new Set();
  for (const [i, row] of rows.entries()) {
    for (const { port, home: { x } } of row) {
      for (const [arrow, next = []] of [["ArrowUp", rows[i - 1]], ["ArrowDown", rows[i + 1]]]) {
        const least = Math.min(...next.map(({ home }) => Math.abs(home.x - x)));
        const near = next.filter(({ home }) => Math.abs(home.x - x) < least + 0.01).map(({ port }) => port);
        if (!near.length) continue;
        await goTo(`port ${port}`);
        await key(arrow);
        assert.ok(near.includes(portOf(here())), `${arrow} from ${port} to ${here()}, and not to ${near}`);
        reached.add(portOf(here()));
      }
    }
  }
  assert.ok(expected.some(({ port }) => reached.has(port)));
  assert.equal(withRole("group")[0].children.length, 12);
  assert.ok(options().map(label).includes("port 3000, Expected here: Web app, Nothing listens"));
  await goTo("port 3111");
  await key("Enter");
  assert.deepEqual(chosen, [keyOf(3111)]);
});

test("the keyboard stays at a berth while its server comes, starts again and goes", async () => {
  const conns = town(8);
  const expected = [missing(3500, "Web app"), missing(4500, "API")];
  const { goTo, here, scan } = await open(conns, { expected });
  await goTo("port 3500");
  for (const pid of [1, 2, 3]) {
    await scan([...conns, listener(3500, "node", { pid })], pid);
    assert.match(here(), new RegExp(`^port 3500, .*pid ${pid}\\b`));
  }
  await scan(conns, 4);
  assert.match(here(), /^port 3500, Expected here: Web app, Nothing listens$/);
});

test("the Tab key leads to an expected port that was chosen elsewhere, whoever is there", async () => {
  const conns = town(8);
  for (const [present, words] of [[conns, /^port 3500, .*Nothing listens$/],
    [[...conns, listener(3500, "node", { pid: 7 })], /^port 3500, .*pid 7\b/]]) {
    const { enter, here, update } = await open(present, { expected: [missing(3500, "Web app")] });
    await update({ selectedKey: keyOf(3500) });
    await enter();
    assert.match(here(), words);
  }
});

test("a berth that was chosen in the inspector stays in view and in the light while its server comes and goes", async () => {
  const conns = town(30);
  const expected = ["blog", "shop"].map((folder) => missing(3500, "Web app", { folder }));
  const { scene, canvas, resize, zoomIn, reset, update, scan, draw } = await open(conns, { expected });
  resize(200, 360);
  /** Where the middle of the berth is on a page of this width, as a part of it. */
  const place = (present) => {
    const { home } = sail(scene, present, { expected }).hits.find(({ port }) => port === 3500);
    return (parseFloat(canvas.style.left) + home.x * canvas.clientWidth / 640) / 200;
  };
  for (const key of [keyOf(3500), `${keyOf(3500)}:shop`]) {
    await reset();
    await update({ selectedKey: key });
    assert.match(await draw(2), /fill\(evenodd\)/, key);
    assert.ok(place(conns) > 0 && place(conns) < 1, `${key} at ${place(conns)}`);
    const server = [...conns, listener(3500, "node", { pid: 7 })];
    await scan(server);
    for (let i = 0; i < 4; i++) await zoomIn();
    assert.match(await draw(2), /fill\(evenodd\)/, key);
    assert.ok(place(server) > 0 && place(server) < 1, `${key} at ${place(server)} of an enlarged picture`);
    await scan(conns, 2);
  }
});

test("the picture counts what is there of what is expected, and a berth is no vessel on its map", async () => {
  const conn = listener(3000, "node");
  const drawn = async (expected) => {
    const { draw, update, scene } = await open([conn], { expected });
    await update({ sceneSettings: { ...scene.defaultSceneSettings(), networkGraph: true } });
    return draw();
  };
  const told = await drawn([held("up", conn), missing(4000), missing(5000), { ...held("unclear", conn), label: "again", folder: "b" }]);
  // A narrow view shows only the beginning of the line.
  assert.match(told, /fillText\(Port Harbour  expected=2\/4  listen=1  clients=\?  containers=0,/);
  assert.match(told, /fillText\(map 0c 1b,/);
  assert.doesNotMatch(told, /strokeStyle = rgba\(0,245,255/, "nothing is joined to an empty berth");
  assert.doesNotMatch(await drawn([]), /expected=/);
  assert.doesNotMatch(await drawn([{ port: 4000, label: "" }]), /expected=/, "nobody knows yet");
});

test("nothing is drawn for an expected port before the first scan", async () => {
  const { update, frame, options } = await open([], { expected: [missing(3000)] });
  assert.equal(options().filter((option) => label(option).startsWith("port 3000")).length, 1);
  await update({ snapshot: null });
  frame();
  await update({});
  assert.equal(options().filter((option) => label(option).startsWith("port 3000")).length, 0);
});
