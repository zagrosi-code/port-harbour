// The line of counts and the small map, which stay in sight wherever the view goes.
import assert from "node:assert/strict";
import test from "node:test";
import { missing } from "./berths.mjs";
import { town } from "./scene-fleet.mjs";
import { openHarbour } from "./scene-harness.mjs";

const conns = town(12);
const expected = [missing(4000), missing(5000)];

/** Opens the harbour in a side bar, which shows less than a fifth of it. */
async function openNarrow(given) {
  const { scene, visit } = openHarbour();
  const view = await visit({ snapshot: { conns }, expected, ...given });
  view.resize(300, 900);
  view.frame();
  const { canvas, frame, update } = view;
  return {
    ...view,
    /** Lets the view follow a vessel, and draws until it has. */
    async follow(conn) {
      await update({ selectedKey: scene.connKey(conn) });
      frame();
      return frame();
    },
    /** Where the part in view begins, in pixels of the scene. */
    left: () => Math.ceil(-parseFloat(canvas.style.left) / (canvas.clientWidth / 640))
  };
}

function assertInSight(picture, left) {
  const places = ["Port Harbour  expected=0/2 ", "map 0c 12b"].map((words) => picture.match(new RegExp(`fillText\\(${words}.*,(\\d+),\\d+\\)`))?.[1]);
  assert.deepEqual(places, [`${left + 8}`, `${left + 8}`]);
}

test("the counts and the small map begin where the view does, whatever vessel it follows", async () => {
  const { follow, frame, left } = await openNarrow();
  assertInSight(frame(), 0);
  const places = new Set();
  for (const conn of conns) {
    assertInSight(await follow(conn), left());
    places.add(left());
  }
  assert.ok(places.size > 5 && Math.max(...places) > 300, `the view was at ${[...places]}`);
});

test("they do not tremble while somebody drags the picture", async () => {
  const { press, move, frame, left } = await openNarrow();
  await press(250, 100);
  for (const x of [200, 140, 90, 91, 20]) {
    await move(x, 100);
    // Long before the next picture is due
    assertInSight(frame(5), left());
    assert.equal(frame(5), "", "one picture is enough");
  }
  assert.equal(left(), 92);
});

test("the word of a Docker event does not lie on the small map", async () => {
  const { follow, update, frame, left } = await openNarrow({ docker: { containers: [], images: [] } });
  const boxAfter = (picture, color) =>
    picture.split(`fillStyle = ${color}\n`)[1].match(/fillRect\((.*?)\)/)[1].split(",").map(Number);
  await follow(conns[5]);
  assert.ok(left() > 120 && left() < 420, `the map lies where the word is, at ${left()}`);
  await update({ recentEvents: [{ action: "start", name: "web", id: "c1" }] });
  frame(600);
  const picture = frame();
  const [map, word] = ["rgba(20,12,40,0.75)", "rgba(36,26,16,0.82)"].map((color) => boxAfter(picture, color));
  const isApart = (side) => map[side] + map[side + 2] <= word[side] || word[side] + word[side + 2] <= map[side];
  assert.ok(isApart(0) || isApart(1), `the map at ${map}, the word at ${word}`);
});
