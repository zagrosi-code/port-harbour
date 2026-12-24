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
  forward: { forward: { kind: "ssh", target_port: 80 } }
};

/** This many listeners of every kind, some of them busy, on ports of two to five digits. */
function town(count) {
  const kinds = Object.values(SAMPLES);
  const ports = [80, 443, 3000, 8080, 49152];
  return Array.from({ length: count }, (_, i) =>
    listener(ports[i % 5] + i * 13, `process-${i % 9}`, { ...kinds[i % 7 % 6], ...(i % 4 ? { clients: i % 3 } : {}) }));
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

for (const count of [1, 2, 6, 12, 23, 40, 70]) {
  test(`each of ${count} listeners has a vessel with a number to read and to point at`, () => {
    const { scene } = openHarbour();
    const conns = town(count);
    for (let frame = 0; frame < 12_000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { frame, selected: conns[frame % count] });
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
  });
}

test("the framework, a forward or a container engine decides the vessel", () => {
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

test("no history crosses a number", () => {
  const { scene } = openHarbour();
  for (const conns of [town(12), town(40)]) {
    const clients = new Map(conns.map((conn, i) => [conn, 1 + i % 3]));
    for (let i = 0; i < 2; i++) scene.recordPortTraffic(clients);
    for (let frame = 0; frame < 4000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { frame });
      const numbers = () => hits.map((hit) => paper.read(hit.conn.port, hit));
      const before = numbers();
      scene.drawSparklines(paper.ctx, hits[frame % hits.length].key, hits);
      assert.deepEqual(numbers(), before);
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
