import test from "node:test";
import assert from "node:assert/strict";
import { listener, openHarbour } from "./scene-harness.mjs";
import { openPaper } from "./scene-paper.mjs";

// Every label the scanner gives.
const LABELS = {
  frontend: [
    "Angular", "Astro", "Next.js", "Nuxt", "React", "React (Vite)", "Remix", "Storybook", "SvelteKit", "Vite",
    "webpack-dev-server"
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
const SAMPLES = {
  plain: {},
  frontend: { framework: "Vite" },
  api: { framework: "Express" },
  database: { framework: "Redis" },
  container: { container_engine: "docker" },
  forward: { forward: { kind: "ssh", target_port: 80 } },
  ghost: { framework: "Vite", leftover: true }
};

/** This many listeners of every kind, some of them busy, on ports of two to five digits. */
function town(count) {
  const kinds = Object.values(SAMPLES);
  const ports = [80, 443, 3000, 8080, 49152];
  return Array.from({ length: count }, (_, i) =>
    listener(ports[i % 5] + i * 13, `process-${i % 9}`, { ...kinds[i % 8 % 7], ...(i % 4 ? { clients: i % 3 } : {}) }));
}

/** Forwards have the longest vessels. The boats among them lie where the last forward leaves the least room. */
function forwards(count) {
  const kindOf = (i) => i === count - 1 || i < count - 5 ? SAMPLES.forward : SAMPLES.plain;
  return Array.from({ length: count }, (_, i) => listener(20_000 + i, "ssh", { ...kindOf(i), clients: i % 3 }));
}

/** Draws the vessels of these listeners, and nothing else. */
function sail(scene, conns, { frame = 0, selected, tod = "day" } = {}) {
  const front = scene.buildSkyline(conns, "mediterranean").filter((b) => !b.back);
  const clients = new Map(conns.filter((c) => c.clients !== undefined).map((c) => [c, c.clients]));
  const paper = openPaper();
  const hits = scene.drawBoats(paper.ctx, front, clients, selected ? scene.connKey(selected) : null, frame, tod, conns);
  return { paper, hits, of: (conn) => hits.find((hit) => hit.key === scene.connKey(conn)) };
}

/** Everything a drawing covers, whatever its colour. */
const outline = ({ paper }) => [...paper.pixels.keys()].sort().join(" ");

function contrast(one, other) {
  const [darker, lighter] = [one, other].map((color) => {
    const [r, g, b] = color.match(/[\da-f]{2}/gi).map((part) => {
      const value = parseInt(part, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }).sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

function assertEachIsClear(scene, conns) {
  for (let frame = 0; frame < 12_000; frame += 397) {
    const { paper, hits } = sail(scene, conns, { frame, selected: conns[frame % conns.length] });
    assert.deepEqual(hits.map(({ conn }) => conn.port).sort(), conns.map(({ port }) => port).sort());
    for (const hit of hits) {
      const what = `${hit.conn.port} in frame ${frame}`;
      assert.ok(hit.x >= 0 && hit.x + hit.w <= 640 && hit.y >= 230 && hit.y + hit.h <= 352, `${what} is in the harbour`);
      const number = paper.read(hit.conn.port, hit);
      assert.ok(number, `${what} can be read`);
      for (const ground of number.ground) assert.ok(contrast(number.ink, ground) >= 4.5, `${what} stands out from ${ground}`);
      for (const [x, y] of number.strokes) assert.equal(scene.hitAt(hits, x + 0.5, y + 0.5).shipHit, hit, `${what} answers`);
    }
  }
}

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
    const [first, ...others] = [3000, 80, 5432, 60000].map((port) => outline(sail(scene, [listener(port, "node", extra)])));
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

  const [{ x, w }] = sail(scene, [again]).hits;
  assert.equal(x + w / 2, 273, "the last one has the harbour to itself");
});

test("the vessel on top answers, but a mast hides no hull", () => {
  const { scene } = openHarbour();
  const box = { w: 36, h: 26 };
  const behind = { ...box, key: "behind", x: 100, y: 100, deck: 118 };
  const beside = { ...box, key: "beside", x: 120, y: 100, deck: 118 };
  const before = { ...box, key: "before", x: 100, y: 122, deck: 140 };
  const at = (x, y) => scene.hitAt([behind, beside, before], x, y).shipHit?.key;
  assert.equal(at(110, 120), "behind");
  assert.equal(at(125, 120), "beside");
  assert.equal(at(110, 124), "behind", "under the mast of the one before it");
  assert.equal(at(110, 130), "before");
  assert.equal(at(99, 120), undefined);
});

test("vessels lie still with reduced motion", () => {
  const { scene } = openHarbour({ reducedMotion: true });
  const conns = town(12);
  const picture = (frame) => [...sail(scene, conns, { frame }).paper.pixels].join(" ");
  assert.equal(picture(1000), picture(0));
  const moving = openHarbour().scene;
  assert.notEqual(outline(sail(moving, conns, { frame: 1000 })), outline(sail(moving, conns)));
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
      const chosen = hits[frame % hits.length];
      scene.drawSparklines(paper.ctx, chosen.key, hits);
      assert.deepEqual(numbers(), before);
      const lowest = Math.max(...[...paper.pixels.keys()].map((place) => Math.floor(place / 1000)));
      assert.ok(lowest < 350, `row ${lowest} is under the Docker events`);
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
    return takeCalls("vessels").filter((call) => call.endsWith("stroke()")).length;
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
    const { style, clientWidth } = view.canvas;
    const scale = clientWidth / 640;
    const [left, top] = [parseFloat(style.left) + x * scale, parseFloat(style.top) + y * scale];
    return { left, top, right: left + w * scale, bottom: top + h * scale };
  };
  draw();
  return {
    ...view, chosen, draw, boxOf,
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
    /** Vessels are never quite still, so a pixel or two may be missing. */
    inView(conn) {
      const { left, top, right, bottom } = boxOf(conn);
      const spare = (2 * view.canvas.clientWidth) / 640;
      return left >= -spare && top >= -spare && right <= page.width + spare && bottom <= page.height + spare;
    }
  };
}

test("a listener chosen in the inspector comes into view and into the light at every zoom", async () => {
  const conns = town(40);
  const { zoomIn, zoomOut, choose, inView, draw } = await watch(conns);
  for (let i = 0; i < 2; i++) await zoomOut();
  for (let zoom = 0.5; zoom <= 3; zoom += 0.25) {
    for (const conn of [conns[0], conns[39], conns[20]]) {
      const picture = await choose(conn);
      assert.ok(inView(conn), `${conn.port} at a zoom of ${zoom}`);
      assert.match(picture, /fill\(evenodd\)/);
    }
    await zoomIn();
    draw();
    assert.ok(inView(conns[20]), `still in view after zooming in from ${zoom}`);
  }
});

test("the picture stays where it is when the chosen vessel is in view already", async () => {
  const conns = town(40);
  const { zoomIn, choose, inView, offset } = await watch(conns);
  for (let i = 0; i < 4; i++) await zoomIn();
  await choose(conns[39]);
  const place = offset();
  assert.ok(inView(conns[38]));
  assert.ok(!inView(conns[0]));
  await choose(conns[38]);
  assert.deepEqual(offset(), place);
  await choose(conns[0]);
  assert.notDeepEqual(offset(), place);
});

test("moving the picture by hand lets go of the chosen vessel", async () => {
  const conns = town(40);
  const { zoomIn, zoomOut, choose, inView, offset, drag, reset } = await watch(conns);
  for (let i = 0; i < 4; i++) await zoomIn();
  for (const letGo of [() => drag(100, 100, 900, 900), reset]) {
    await choose(conns[0]);
    await choose(conns[39]);
    assert.ok(inView(conns[39]));
    await letGo();
    assert.deepEqual(offset(), ["0px", "0px"]);
    await zoomOut();
    await zoomIn();
    await zoomIn();
    assert.deepEqual(offset(), ["0px", "0px"]);
  }
});

test("choosing the same listener again brings its vessel back into view", async () => {
  const conns = town(40);
  const { zoomIn, choose, inView, drag } = await watch(conns);
  for (let i = 0; i < 4; i++) await zoomIn();
  await choose(conns[39]);
  await drag(100, 100, 900, 900);
  assert.ok(!inView(conns[39]));
  assert.match(await choose(conns[39]), /fill\(evenodd\)/);
  assert.ok(inView(conns[39]));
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
  const { resize, choose, move, draw, boxOf } = await watch(conns);
  await resize(270, 720);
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
  const { canvas, resize, zoomIn, reset, choose, move, draw, boxOf, inView } = await watch(conns);
  for (const [width, height, zoom] of [[270, 720, 1], [270, 720, 2], [640, 360, 3]]) {
    await resize(width, height);
    await reset();
    for (let i = 1; i < zoom; i += 0.25) await zoomIn();
    for (const chosen of [conns[0], conns[11], conns[20], conns[39]]) {
      await choose(chosen);
      for (const conn of new Set([chosen, ...conns.filter(inView)])) {
        const { left, right, bottom } = boxOf(conn);
        const scale = canvas.clientWidth / 640;
        await move((left + right) / 2, bottom - 4 * scale);
        const said = draw().split("= rgba(36,26,16,0.85)\n")[1];
        const [x, y, w, h] = said.match(/fillRect\((.*)\)/)[1].split(",").map(Number);
        const what = `${conn.port} on a page of ${width} by ${height}, enlarged ${zoom} times: ${[x, y, w, h]}`;
        const [boxLeft, boxTop] = [parseFloat(canvas.style.left) + x * scale, parseFloat(canvas.style.top) + y * scale];
        assert.ok(boxLeft >= 0 && boxLeft + w * scale <= width && boxTop >= 0 && boxTop + h * scale <= height, what);
        const lines = [...said.matchAll(/fillText\((.*),([\d.]+),[\d.]+\)/g)];
        assert.equal(lines[0][1].split(" ")[0], "port");
        // A letter is three pixels wide here.
        for (const [, text, start] of lines) assert.ok(Number(start) + text.length * 3 < x + w, `${what}, ${text}`);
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
  const said = [...draw().split("= rgba(36,26,16,0.85)\n")[1].matchAll(/fillText\((.*?),/g)].map(([, line]) => line);
  assert.deepEqual(said.slice(0, 3), ["port 5190  Vite", "Leftover", "13 h old · Idle"]);
});

test("choosing in the harbour itself does not move the picture", async () => {
  const conns = town(40);
  const { zoomIn, update, click, choose, chosen, draw, boxOf, offset } = await watch(conns);
  for (let i = 0; i < 4; i++) await zoomIn();
  await choose(conns[39]);
  // Half of this one is beyond the left edge.
  const edge = conns.find((conn) => boxOf(conn).left < 0 && boxOf(conn).right > 10);
  const place = offset();
  const { right, top, bottom } = boxOf(edge);
  await click(right - 6, (top + bottom) / 2);
  await update({ selectedKey: chosen[0] });
  assert.match(draw(), /fill\(evenodd\)/);
  assert.equal(chosen.length, 1);
  assert.deepEqual(offset(), place);
});
