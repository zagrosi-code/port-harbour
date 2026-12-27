// Expected ports with and without a server, and ways to read what the picture says of them.
import assert from "node:assert/strict";
import { sail } from "./scene-fleet.mjs";
import { contrast } from "./scene-paper.mjs";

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
  return paper.read(words, { x, y, w, h });
}

export function assertStandsOut(found, what) {
  assert.ok(found, `${what} can be read`);
  for (const ground of found.ground) assert.ok(ground && contrast(found.ink, ground) >= 4.5, `${what} stands out from ${ground}`);
}

/**
 * Four corners stand around what is chosen, in a colour of their own with a rim that sets them off from whatever lies there. Where
 * the plates of others lie as close as they can, one arm of each is enough.
 */
export function assertHasCorners({ plain, chosen, key, colors, arms = 2 }, what) {
  const [rim, line] = colors ? [colors.background, colors.border] : ["#1d1712", "#fff4d6"];
  assert.ok(contrast(rim, line) >= 3, what);
  const at = ({ paper }, x, y) => paper.pixels.get(y * 1000 + x);
  const { x, y, w, h } = chosen.hits.find((hit) => hit.key === key);
  for (const [corner, across, down] of [["upper left", x, y], ["upper right", x + w, y], ["lower left", x, y + h], ["lower right", x + w, y + h]]) {
    const seen = [];
    for (let row = Math.floor(down) - 8; row <= down + 8; row++) for (let column = Math.floor(across) - 8; column <= across + 8; column++) {
      if (at(chosen, column, row) === line && at(plain, column, row) !== line) seen.push([column, row]);
    }
    const whole = [0, 1].filter((side) => new Set(seen.map((spot) => spot[side])).size >= 7);
    assert.ok(whole.length >= arms, `${what}: ${seen.length} pixels at the ${corner} corner`);
    for (const [column, row] of seen) {
      const around = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => at(chosen, column + dx, row + dy));
      assert.ok(around.includes(rim), `${what}: the rim at ${column},${row}`);
    }
  }
  // They leave every number alone.
  for (const hit of plain.hits) {
    const [before, now] = [plain, chosen].map(({ paper }) => paper.read(hit.port, hit));
    assert.deepEqual(now?.strokes, before.strokes, `${what}: ${hit.port}`);
  }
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
      assert.ok(hit.x >= 0 && hit.x + hit.w <= 640 && hit.y >= 230 && hit.y + hit.h <= 354, `${what} is in the harbour`);
      const number = paper.read(hit.port, hit);
      assert.ok(number, `${what} can be read`);
      // The smoke of a ferry may pass the hulls behind it, but no board.
      if (!hit.conn) assertStandsOut(number, what);
      // Up to this many there is room for the word.
      const word = taken.has(hit.port) && hits.length <= scene.legible() && find(scene, paper, "TAKEN", { x: hit.x - 6, y: hit.deck, w: hit.w + 12, h: hit.y + hit.h + 14 - hit.deck });
      if (word !== false) assertStandsOut(word, `TAKEN on ${what}`);
      for (const [x, y] of [...number.strokes, ...(word ? word.strokes : [])]) {
        assert.equal(scene.hitAt(hits, x + 0.5, y + 0.5).shipHit, hit, `${what} answers`);
      }
    }
  }
}
