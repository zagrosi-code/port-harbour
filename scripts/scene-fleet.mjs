// Harbours full of vessels, and what must hold for each vessel in them.
import assert from "node:assert/strict";
import { listener } from "./scene-harness.mjs";
import { contrast, openPaper } from "./scene-paper.mjs";

/** A listener of every kind of vessel. */
export const SAMPLES = {
  plain: {},
  frontend: { framework: "Vite" },
  api: { framework: "Express" },
  database: { framework: "Redis" },
  container: { container_engine: "docker" },
  forward: { forward: { kind: "ssh", target_port: 80 } },
  ghost: { framework: "Vite", leftover: true }
};

/** This many listeners of every kind, some of them busy, on ports of two to five digits. */
export function town(count) {
  const kinds = Object.values(SAMPLES);
  const ports = [80, 443, 3000, 8080, 49152];
  return Array.from({ length: count }, (_, i) =>
    listener(ports[i % 5] + i * 13, `process-${i % 9}`, { ...kinds[i % 8 % 7], ...(i % 4 ? { clients: i % 3 } : {}) }));
}

/** Forwards have the longest vessels. The boats among them lie where the last forward leaves the least room. */
export function forwards(count) {
  const kindOf = (i) => i === count - 1 || i < count - 5 ? SAMPLES.forward : SAMPLES.plain;
  return Array.from({ length: count }, (_, i) => listener(20_000 + i, "ssh", { ...kindOf(i), clients: i % 3 }));
}

const countedIn = (conns) => new Map(conns.filter((c) => c.clients !== undefined).map((c) => [c, c.clients]));

/** Everything that a picture covers, whatever its colour. Light, shade and foam cover nothing. */
export const outline = ({ paper }) => [...paper.pixels].flatMap(([spot, color]) => color.startsWith("rgba") ? [] : [spot]).sort().join(" ");

/** Draws the vessels of these listeners and the berths of expected ports, and nothing else. `selected` can be a key. */
export function sail(scene, conns, { frame = 0, selected, tod = "day", clients = countedIn(conns), ...look } = {}) {
  const front = scene.buildSkyline(conns, "mediterranean").filter((b) => !b.back);
  const paper = openPaper();
  const key = typeof selected === "object" ? scene.connKey(selected) : selected ?? null;
  const hits = scene.drawBoats(paper.ctx, front, clients, key, frame, tod, { listenConns: conns, ...look });
  return { paper, hits, of: (conn) => hits.find((hit) => hit.key === scene.connKey(conn)) };
}

/** Whether the whole area is on the page at the current scale and offset. */
export function inView(scene, canvas, [width, height], { x, y, w, h }) {
  const scale = canvas.clientWidth / canvas.width;
  const left = parseFloat(canvas.style.left) + x * scale;
  const top = parseFloat(canvas.style.top) + (y - scene.SKY_TOP) * scale;
  return left >= 0 && left + w * scale <= width && top >= 0 && top + h * scale <= height;
}

export function platesInView(scene, canvas, page, conns, expected = []) {
  return sail(scene, conns, { expected }).hits.filter(({ signs: [plate] }) => inView(scene, canvas, page, plate)).map(({ port }) => port);
}

/** Whether the brightest part of what the lighthouse throws falls on this place, by the calls that drew the picture */
export function isLit(picture, { x, y }) {
  const [, core = ""] = /= rgba\(255,(?:240,190|206,120),.*\n((?:.*fillRect.*\n)*)/.exec(picture) ?? [];
  return [...core.matchAll(/fillRect\(([\d,]+)\)/g)].map(([, row]) => row.split(",").map(Number))
    .some(([from, top, wide]) => top === Math.round(y) && x >= from && x < from + wide);
}

/** Each lies in the harbour, with a number that can be read and pointed at. */
export function assertEachIsClear(scene, conns) {
  for (let frame = 0; frame < 12_000; frame += 397) {
    const { paper, hits } = sail(scene, conns, { frame, selected: conns[frame % conns.length] });
    assert.deepEqual(hits.map(({ conn }) => conn.port).sort(), conns.map(({ port }) => port).sort());
    for (const hit of hits) {
      const what = `${hit.conn.port} in frame ${frame}`;
      assert.ok(hit.x >= 0 && hit.x + hit.w <= 640 && hit.y >= 230 && hit.y + hit.h <= 354, `${what} is in the harbour`);
      const number = paper.read(hit.conn.port, hit);
      assert.ok(number, `${what} can be read`);
      for (const ground of number.ground) assert.ok(contrast(number.ink, ground) >= 4.5, `${what} stands out from ${ground}`);
      assert.ok(number.strokes.every(([x, y]) => scene.hitAt(hits, x + 0.5, y + 0.5).shipHit === hit), `${what} answers`);
    }
  }
}
