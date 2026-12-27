import test from "node:test";
import assert from "node:assert/strict";
import { assertEachIsClear, forwards, isLit, outline, sail, SAMPLES, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { openPaper } from "./scene-paper.mjs";

// Every label the scanner gives.
const LABELS = {
  frontend: [
    "Angular", "Astro", "Next.js", "Nuxt", "React", "React (Vite)", "React Router", "Remix", "Storybook", "SvelteKit",
    "Vite", "webpack-dev-server"
  ],
  api: [
    "ASP.NET", "Bun", "Deno", "Django", "Express", "FastAPI", "Fastify", "Flask", "Go", "Gunicorn", "Jupyter",
    "Laravel", "NestJS", "nginx", "Ollama", "PHP", "Phoenix", "Puma", "Rails", "Rust", "Spring Boot", "Streamlit",
    "Uvicorn"
  ],
  database: [
    "Elasticsearch", "Kafka", "MariaDB", "Memcached", "MinIO", "MongoDB", "MySQL", "PostgreSQL", "RabbitMQ", "Redis"
  ]
};

/** The outline of a single vessel, without the place of a plate with five figures */
const hullOf = ({ paper, hits: [{ x, deck }] }) => outline({ paper: { pixels: [...paper.pixels].filter(([spot]) => {
  const [column, row] = [spot % 1000 - x, Math.floor(spot / 1000) - deck];
  return column < 4 || column >= 49 || row < 0 || row >= 11;
}) } });

for (const [who, conns] of [
  ...[1, 2, 6, 12, 23, 40, 70, 90].map((count) => [`${count} listeners`, town(count)]),
  ...[40, 48, 60, 90].map((count) => [`${count} listeners, mostly forwards,`, forwards(count)])
]) {
  test(`each of ${who} has a vessel with a number to read and to point at`, () => {
    assertEachIsClear(openHarbour().scene, conns);
  });
}

test("numbers have room again when a crowd thins out", () => {
  const { scene } = openHarbour();
  const conns = town(120);
  sail(scene, conns);
  assertEachIsClear(scene, conns.slice(30));
});

test("the framework, a forward, a container engine or having been left over decides the vessel", () => {
  const { scene } = openHarbour();
  const kindOf = (extra) => scene.vesselKind(listener(3000, "node", extra));
  for (const [kind, labels] of Object.entries(LABELS)) {
    for (const framework of labels) assert.equal(kindOf({ framework }), kind, framework);
  }
  for (const framework of [undefined, "", "Vite 9", "constructor"]) assert.equal(kindOf({ framework }), "plain", framework);
  for (const kind of ["ssh", "socks", "kubectl", "marked"]) {
    assert.equal(kindOf({ framework: "Express", forward: { kind } }), "forward", `${kind}, target unknown`);
  }
  assert.equal(kindOf({ framework: "nginx", container_engine: "docker" }), "container");
  assert.equal(kindOf({ forward: { kind: "marked" }, container_engine: "podman" }), "container");
  assert.equal(kindOf({ framework: "Vite", leftover: true }), "ghost");
});

test("every kind has an outline of its own, the same on any port", () => {
  const { scene } = openHarbour();
  const outlines = Object.values(SAMPLES).map((extra) => {
    const [first, ...others] = [3000, 80, 5432, 60000].map((port) => hullOf(sail(scene, [listener(port, "node", extra)])));
    for (const other of others) assert.equal(other, first);
    return first;
  });
  assert.equal(new Set(outlines).size, outlines.length);
});

test("a vessel changes its shape in place", () => {
  const { scene } = openHarbour();
  const conns = town(40);
  const before = sail(scene, conns);
  const found = conns.map((conn, i) => i === 7 ? { ...conn, framework: "Vite" } : conn);
  const after = sail(scene, found);
  assert.notEqual(scene.vesselKind(conns[7]), scene.vesselKind(found[7]));
  assert.notEqual(outline(after), outline(before));
  assert.deepEqual(after.hits.map(({ conn, ...place }) => place), before.hits.map(({ conn, ...place }) => place));
});

test("vessels stay at their berths while others come and go", () => {
  const { scene } = openHarbour();
  const conns = town(40);
  const places = (listeners) => new Map(sail(scene, listeners).hits.map(({ key, x, y }) => [key, `${x},${y}`]));
  const before = places(conns);
  const left = conns.splice(12, 1)[0];
  const without = places(conns);
  assert.equal(without.size, 39);
  for (const [key, place] of without) assert.equal(place, before.get(key));

  // A server that starts again is a new process, and the scanner may list it first.
  const again = { ...left, pid: 4242 };
  const after = places([again, ...conns]);
  assert.equal(after.get(scene.connKey(again)), before.get(scene.connKey(left)));
  for (const [key, place] of without) assert.equal(after.get(key), place);

  const placeIn = (harbour) => sail(harbour, [again]).hits.map(({ x, y }) => [x, y]);
  assert.deepEqual(placeIn(scene), placeIn(openHarbour().scene), "the last one lies where the first one lay");
});

test("the vessel on top answers, but a mast hides no hull, and nothing a plate", () => {
  const { scene } = openHarbour();
  const vessel = (key, x, y) => ({ key, x, y, w: 36, h: 26, deck: y + 18, signs: [{ x: x + 1, y: y + 18, w: 28, h: 7 }] });
  const [behind, beside, before] = [vessel("behind", 100, 100), vessel("beside", 120, 100), vessel("before", 100, 122)];
  const at = (x, y) => scene.hitAt([behind, beside, before], x, y).shipHit?.key;
  assert.equal(at(110, 120), "behind");
  assert.equal(at(125, 120), "beside");
  assert.equal(at(110, 124), "behind", "under the mast of the one before it");
  assert.equal(at(110, 130), "before");
  assert.equal(at(99, 120), undefined);
  assert.equal(at(120.5, 125.5), "beside", "its hull lies over the end of the one behind");
  assert.equal(scene.hitAt([beside, behind], 128.5, 120).shipHit?.key, "behind");
  assert.equal(scene.hitAt([beside, { ...behind, signs: [] }], 125, 120).shipHit?.key, "beside", "its number");
});

test("vessels lie still with reduced motion", () => {
  const { scene } = openHarbour({ reducedMotion: true });
  const conns = town(12);
  const picture = (frame) => [...sail(scene, conns, { frame }).paper.pixels].join(" ");
  assert.equal(picture(1000), picture(0));
  const moving = openHarbour().scene;
  assert.notEqual(outline(sail(moving, conns, { frame: 1000 })), outline(sail(moving, conns)));
});

test("a yacht without clients lies at its buoy, and leaves it when somebody comes", () => {
  const { scene } = openHarbour();
  for (const count of [1, 90]) {
    const buoys = (clients) => {
      const conns = forwards(count).map((conn) => ({ ...conn, clients }));
      const { paper, hits } = sail(scene, conns);
      const { x, y, deck } = hits.find(({ conn }) => conn.forward);
      return [...paper.pixels].filter(([spot, color]) => color === scene.PALETTE.hullRed && spot % 1000 < x + 1 && Math.floor(spot / 1000) >= y && Math.floor(spot / 1000) < deck + 14).length;
    };
    assert.ok(buoys(0) > 0, `one of ${count}`);
    assert.equal(buoys(2), 0, `one of ${count} under way`);
  }
});

test("lamps are lit from dusk to dawn", () => {
  const { scene } = openHarbour();
  for (const [kind, extra] of Object.entries(SAMPLES)) {
    const colors = (tod) => new Set(sail(scene, [listener(3000, "node", { ...extra, clients: 1 })], { tod }).paper.pixels.values());
    for (const tod of ["dawn", "dusk", "night"]) assert.notDeepEqual(colors(tod), colors("day"), `${kind} at ${tod}`);
    assert.deepEqual(colors("goldenHour"), colors("day"), kind);
  }
});

test("no history crosses a number or the Docker events", () => {
  const { scene } = openHarbour();
  for (const conns of [town(12), town(40)]) {
    const clients = new Map(conns.map((conn, i) => [conn, 1 + i % 3]));
    for (let i = 0; i < 2; i++) scene.recordPortTraffic(clients);
    for (let frame = 0; frame < 4000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { frame });
      const numbers = () => hits.map((hit) => paper.read(hit.conn.port, hit));
      const before = numbers();
      const events = 360 - scene.TICKER.height;
      const histories = openPaper();
      scene.drawSparklines(histories.ctx, null, hits, true);
      assert.ok(histories.pixels.size, `${conns.length} vessels have histories`);
      const lowest = Math.max(...[...histories.pixels.keys()].map((place) => Math.floor(place / 1000)));
      assert.ok(lowest < events, `row ${lowest} is under the Docker events`);
      // The one of the chosen vessel is larger, and has a ground of its own there.
      const chosen = hits[frame % hits.length];
      scene.drawSparklines(paper.ctx, chosen.key, hits, true);
      assert.deepEqual(numbers(), before);
      const text = openPaper();
      scene.drawSparklines(text.ctx, chosen.key, [chosen], true);
      for (const [place, color] of text.pixels) {
        const row = Math.floor(place / 1000);
        assert.ok(row < 360 && (row < events || !color.startsWith("rgba")), `${color} in row ${row}, history of ${chosen.port}`);
      }
    }
  }
});

test("the network graph joins neighbours in a crowd, and everyone in a small harbour", () => {
  const { scene, createCanvas, takeCalls } = openHarbour();
  const lines = (count) => {
    const conns = town(count);
    const { hits } = sail(scene, conns);
    takeCalls("vessels");
    scene.drawNetworkGraph(createCanvas().getContext("2d"), hits, new Map(), 0);
    // A light runs along each line.
    return takeCalls("vessels").filter((call) => call.endsWith(`fillStyle = ${scene.PALETTE.lampGlow}`)).length;
  };
  assert.deepEqual([1, 2, 6, 40].map(lines), [0, 1, 15, 185]);
});

/** Opens a harbour on a page of 640 by 360, and tells where its vessels are on that page. */
async function watch(conns, ts) {
  let present = conns;
  const { scene, visit } = openHarbour();
  const chosen = [];
  const view = await visit({ snapshot: { ts, conns }, onSelect: (key) => chosen.push(key) });
  const page = { width: 640, height: 360 };
  let drawn = 0;
  const draw = () => {
    drawn++;
    return view.frame();
  };
  const boxOf = (conn) => {
    const { x, y, w, h } = sail(scene, present, { frame: drawn }).of(conn);
    const { style, clientWidth, width: columns } = view.canvas;
    const scale = clientWidth / columns;
    const [left, top] = [parseFloat(style.left) + x * scale, parseFloat(style.top) + (y - scene.SKY_TOP) * scale];
    return { left, top, right: left + w * scale, bottom: top + h * scale };
  };
  draw();
  return {
    ...view, scene, chosen, draw, boxOf,
    offset: () => [view.canvas.style.left, view.canvas.style.top],
    async choose(conn) {
      await view.update({ selectedKey: scene.connKey(conn) });
      return draw();
    },
    async meet(conns) {
      present = conns;
      await view.update({ snapshot: { conns } });
      draw();
      await view.update({});
    },
    async resize(width, height) {
      Object.assign(page, { width, height });
      view.resize(width, height);
      await view.update({});
    },
    /** Whether the lighthouse shines on it, once the light has got there */
    inLight(conn) {
      const { home } = sail(scene, present).of(conn);
      for (let i = 0; i < 40; i++) draw();
      return isLit(draw(), home);
    },
    /** Vessels are never quite still, so a pixel or two may be missing. */
    inView(conn) {
      const { left, top, right, bottom } = boxOf(conn);
      const spare = (2 * view.canvas.clientWidth) / view.canvas.width;
      return left >= -spare && top >= -spare && right <= page.width + spare && bottom <= page.height + spare;
    }
  };
}

test("a listener chosen in the inspector comes into view and into the light at every zoom", async () => {
  const conns = town(40);
  const { canvas, resize, zoomIn, zoomOut, choose, inView, inLight, draw } = await watch(conns);
  await resize(1280, 720);
  await zoomOut();
  const widths = new Set();
  for (let step = -1; step <= 4; step++) {
    widths.add(canvas.style.width);
    for (const conn of [conns[0], conns[39], conns[20]]) {
      await choose(conn);
      assert.ok(inView(conn), `${conn.port} after ${step} steps closer`);
      assert.ok(inLight(conn), `${conn.port} lies in the light after ${step} steps closer`);
    }
    await zoomIn();
    draw();
    assert.ok(inView(conns[20]), `still in view after the step that follows ${step}`);
  }
  assert.equal(widths.size, 5, "one step back shows more of the harbour at the same width, and four go closer");
});

test("the picture stays where it is when the chosen vessel is in view already", async () => {
  const conns = town(40);
  const { zoomIn, choose, inView, offset, boxOf } = await watch(conns);
  await zoomIn();
  await choose(conns[39]);
  const place = offset();
  const middle = (conn) => Math.abs((boxOf(conn).left + boxOf(conn).right) / 2 - 320);
  const beside = conns.filter((conn) => conn !== conns[39] && boxOf(conn).top > 20 && boxOf(conn).bottom < 340).sort((a, b) => middle(a) - middle(b))[0];
  assert.ok(!inView(conns[0]));
  await choose(beside);
  assert.deepEqual(offset(), place);
  await choose(conns[0]);
  assert.notDeepEqual(offset(), place);
});

test("moving the picture by hand lets go of the chosen vessel", async () => {
  const conns = town(40);
  const { zoomIn, choose, inView, offset, drag, reset, draw } = await watch(conns);
  await zoomIn();
  await choose(conns[0]);
  await choose(conns[39]);
  assert.ok(inView(conns[39]));
  await drag(100, 100, 9000, 9000);
  assert.deepEqual(offset(), ["0px", "0px"]);
  await zoomIn();
  draw();
  assert.deepEqual(offset(), ["-160px", "-90px"], "the next step goes to the middle of what was in view");

  await choose(conns[39]);
  await reset();
  assert.deepEqual(offset(), ["0px", "0px"]);
  await zoomIn();
  draw();
  assert.ok(inView(conns[39]), "it was in view again, and is still chosen");
});

test("choosing the same listener again brings its vessel back into view", async () => {
  const conns = town(40);
  const { zoomIn, choose, inView, inLight, drag } = await watch(conns);
  await zoomIn();
  await choose(conns[39]);
  await drag(100, 100, 900, 900);
  assert.ok(!inView(conns[39]));
  assert.ok(inLight(conns[39]), "the light stays with it");
  await choose(conns[39]);
  assert.ok(inView(conns[39]));
  assert.ok(inLight(conns[39]));
});

test("a vessel chosen while the inspector covers the harbour is in view once it closes", async () => {
  const conns = town(40);
  const { resize, choose, inView, boxOf } = await watch(conns);
  await resize(0, 700);
  await choose(conns[39]);
  await resize(328, 700);
  assert.ok(inView(conns[39]));
  await resize(170, 700);
  assert.ok(inView(conns[39]));

  // It closes in steps, and a vessel at the very edge would be easy to miss.
  await choose(conns[20]);
  for (const width of [0, 40, 120, 240, 328]) await resize(width, 700);
  const { left, right } = boxOf(conns[20]);
  assert.ok(left > 60 && right < 268, `from ${left} to ${right}`);
});

test("a chosen vessel is followed to another berth", async () => {
  const conns = town(40);
  const { resize, zoomIn, choose, meet, inView } = await watch(conns.slice(0, 12));
  await resize(270, 720);
  await choose(conns[11]);
  for (const count of [15, 23, 40, 12]) {
    await meet(conns.slice(0, count));
    assert.ok(inView(conns[11]), `with ${count} listeners`);
  }
  // One scan misses it, and meanwhile the harbour is enlarged.
  await meet(conns.slice(0, 11));
  await zoomIn();
  await meet(conns.slice(0, 12));
  assert.ok(inView(conns[11]), "back at its berth");
});

test("the picture lies still while a chosen vessel drifts, and when its clients come and go", async () => {
  const conns = town(12);
  const chosen = conns.findIndex((conn) => conn.forward);
  const { resize, choose, meet, draw, update, offset } = await watch(conns);
  // The light just fits in.
  await resize(300, 900);
  await choose(conns[chosen]);
  const place = offset();
  for (const clients of [0, 1, 0]) {
    await meet(conns.map((conn, i) => i === chosen ? { ...conn, clients } : conn));
    for (let i = 0; i < 160; i++) draw();
    await update({});
    assert.deepEqual(offset(), place, `with ${clients} clients`);
  }
});

test("a mouse at rest points at whatever the picture brings under it", async () => {
  const conns = town(40);
  const { resize, choose, move, draw, boxOf, zoomIn } = await watch(conns);
  await resize(270, 720);
  await zoomIn(); await zoomIn();
  await choose(conns[20]);
  const { left, right, bottom } = boxOf(conns[20]);
  await move((left + right) / 2, bottom - 8);
  const told = new RegExp(`fillText\\(port ${conns[20].port}\\b`);
  assert.match(draw(), told);
  assert.doesNotMatch(await choose(conns[0]), told);
  assert.match(await choose(conns[20]), told);
});

test("what a vessel says stays in view in a narrow harbour and in an enlarged one", async () => {
  const conns = town(40);
  const talkative = { clients: 3, project: "p".repeat(60), service: "a-service", forward: { kind: "ssh", target_port: 80 } };
  for (const i of [0, 11, 20, 39]) conns[i] = { ...conns[i], ...talkative, framework: undefined, container_engine: undefined };
  const { scene, canvas, resize, zoomIn, reset, choose, move, draw, boxOf, inView } = await watch(conns);
  for (const [width, height, zoom] of [[270, 720, 1], [270, 720, 2], [640, 360, 3], [640, 360, 5], [300, 260, 3]]) {
    await resize(width, height);
    await reset();
    for (let i = 1; i < zoom; i++) await zoomIn();
    for (const chosen of [conns[0], conns[11], conns[20], conns[39]]) {
      await choose(chosen);
      for (const conn of new Set([chosen, ...conns.filter(inView)])) {
        const { left, right, bottom } = boxOf(conn);
        const scale = canvas.clientWidth / canvas.width;
        await move((left + right) / 2, bottom - 4 * scale);
        const said = draw().split(".scale(1,1)\n").at(-1);
        const [x, y, w, h] = said.match(/fillRect\((.*)\)/)[1].split(",").map(Number);
        const what = `${conn.port} on a page of ${width} by ${height}, enlarged ${zoom} times: ${[x, y, w, h]}`;
        const [boxLeft, boxTop] = [parseFloat(canvas.style.left) + x * scale, parseFloat(canvas.style.top) + (y - scene.SKY_TOP) * scale];
        // In the closest look the view is lower than some boxes. Then it shows how they begin.
        assert.ok(boxLeft >= 0 && boxLeft + w * scale <= width && boxTop >= 0 && (boxTop + h * scale <= height || h * scale > height), what);
        const lines = [...said.matchAll(/fillText\((.*),([\d.]+),[\d.]+\)/g)];
        assert.equal(lines[0][1].split(" ")[0], "port");
        for (const [, painted] of said.matchAll(/fillRect\((.*)\)/g)) {
          const [from, top, wide] = painted.split(",").map(Number);
          assert.ok(from >= x && from + wide <= x + w && top >= y && top < y + h, `${what}, ${painted}`);
        }
      }
    }
  }
});

test("a ghost ship says that it was left over, and how old it is", async () => {
  const hour = 3_600_000;
  const conn = listener(5190, "node", { framework: "Vite", clients: 0, leftover: true, started_at: 10 * hour });
  const { move, draw, boxOf } = await watch([conn], 23.5 * hour);
  const { left, right, bottom } = boxOf(conn);
  await move((left + right) / 2, bottom - 8);
  const said = [...draw().split(".scale(1,1)\n").at(-1).matchAll(/fillText\((.*?),/g)].map(([, line]) => line);
  assert.deepEqual(said.slice(0, 3), ["port 5190  Vite", "Leftover", "13 h old · Idle"]);
});

test("choosing in the harbour itself does not move the picture", async () => {
  const conns = town(40);
  const { zoomIn, update, click, choose, chosen, boxOf, inLight, offset } = await watch(conns);
  await zoomIn();
  await choose(conns[39]);
  // Half of this one is beyond the left edge.
  const edge = conns.find((conn) => boxOf(conn).left < 0 && boxOf(conn).right > 10);
  const place = offset();
  const { right, top, bottom } = boxOf(edge);
  await click(right - 6, (top + bottom) / 2);
  await update({ selectedKey: chosen[0] });
  assert.equal(chosen.length, 1);
  assert.deepEqual(offset(), place);
  assert.ok(inLight(edge), "but the light");
});
