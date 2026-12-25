// Expected ports with and without a server, and ways to read what the picture says of them.
import assert from "node:assert/strict";
import { sail } from "./scene-fleet.mjs";
import { contrast, openPaper } from "./scene-paper.mjs";

export const missing = (port, name = "", extra) => ({ port, label: name, now: { is: "missing" }, ...extra });
const NAMES = ["Web app", "API", "", "Postgres", "Mail", "Admin"];
/** This many expected ports without a server. */
export const berths = (count, first = 3000) => Array.from({ length: count }, (_, i) => missing(first + i * 111, NAMES[i % NAMES.length]));
/** What is said of a port at which this listener is. */
export const held = (is, conn, name = "Web app") => {
  const { proto, ipv6, local, remote, pid, process, user } = conn;
  return { port: conn.port, label: name, now: { is, by: { program: process }, row: { proto, ipv6, local, remote, pid, process, user } } };
};
export const keyOf = (port) => `expected:${port}`;

/** Where these words can be read in full within a box, in which ink and on what ground. */
export function find(scene, paper, words, { x, y, w, h }) {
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

export function assertStandsOut(found, what) {
  assert.ok(found, `${what} can be read`);
  for (const ground of found.ground) assert.ok(ground && contrast(found.ink, ground) >= 4.5, `${what} stands out from ${ground}`);
}

/** Every listener has a vessel and every port without one a berth, all in the harbour and with a number to read and to point at. */
export function assertEachHasPlace(scene, conns, expected) {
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
