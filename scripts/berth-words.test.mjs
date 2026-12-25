// What the mouse, the keyboard and the lines above the picture say of expected ports, and what choosing a berth does.
import assert from "node:assert/strict";
import test from "node:test";
import { berths, held, keyOf, missing } from "./berths.mjs";
import { sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { label, open, portOf, tooltip } from "./scene-keyboard.mjs";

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
