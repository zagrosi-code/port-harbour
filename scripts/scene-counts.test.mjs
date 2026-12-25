// The line of counts and the small map, which stay in sight wherever the view goes.
import assert from "node:assert/strict";
import test from "node:test";
import { missing } from "./berths.mjs";
import { town } from "./scene-fleet.mjs";
import { openHarbour } from "./scene-harness.mjs";

const conns = town(12);
const expected = [missing(4000), missing(5000)];

/** Opens the harbour in a side bar, which shows less than a fifth of it. */
async function openNarrow(given, [width, height] = [300, 900]) {
  const { scene, visit } = openHarbour();
  const view = await visit({ snapshot: { conns }, expected, ...given });
  view.resize(width, height);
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
  const places = ["expected=0/2", "map 0c 12b"].map((words) => picture.match(new RegExp(`fillText\\(${words}.*,(\\d+),\\d+\\)`))?.[1]);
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

/** The first box of this colour: from the left, from the top, how wide and how high. */
const boxAfter = (picture, color) => picture.split(`fillStyle = ${color}\n`)[1].match(/fillRect\((.*?)\)/)[1].split(",").map(Number);

test("a view of any width shows every count, beside the zoom buttons and above the small map", async () => {
  for (const size of [[300, 900], [240, 800], [300, 700], [360, 820], [700, 1000], [1280, 820]]) {
    for (const given of [{}, { expected: [] }]) {
      const { follow, left } = await openNarrow(given, size);
      const picture = await follow(conns[7]);
      const lines = [...picture.matchAll(/fillText\((.*=.*),(\d+),(\d+)\)/g)].map(([, words, x, y]) => ({ words, x: +x, y: +y }));
      const counts = lines.flatMap(({ words }) => words.replace("Port Harbour  ", "").split("  "));
      assert.deepEqual(counts, [...(given.expected ? [] : ["expected=0/2"]), "listen=12", "clients=9+", "containers=0"], `${size}`);
      const [plate, map] = ["rgba(36,26,16,0.55)", "rgba(20,12,40,0.75)"].map((color) => boxAfter(picture, color));
      // The buttons take 92 pixels of the page.
      const end = left() + (size[0] - 92) / (size[1] / 360);
      for (const { words, x, y } of lines) {
        assert.ok(x + words.length * 3.7 <= Math.min(end, plate[0] + plate[2]), `${words} at ${x} of ${plate}, before ${end}`);
        assert.ok(y >= plate[1] && y + 6 <= plate[1] + plate[3], `${words} at ${y} of ${plate}`);
      }
      assert.equal(new Set(lines.map(({ y }) => Math.floor(y / 9))).size, lines.length, "no line lies on another");
      assert.ok(map[1] > plate[1] + plate[3], `the plate ${plate}, the map ${map}`);
      const isNamed = picture.includes("(Port Harbour  ");
      assert.ok(isNamed ? lines.length === 1 : size[0] < 1280, "the name stands only where there is room for all of it");
    }
  }
});

test("the word of a Docker event does not lie on the small map", async () => {
  const { follow, update, frame, left } = await openNarrow({ docker: { containers: [], images: [] } });
  await follow(conns[5]);
  assert.ok(left() > 120 && left() < 420, `the map lies where the word is, at ${left()}`);
  await update({ recentEvents: [{ action: "start", name: "web", id: "c1" }] });
  frame(600);
  const picture = frame();
  const [map, word] = ["rgba(20,12,40,0.75)", "rgba(36,26,16,0.82)"].map((color) => boxAfter(picture, color));
  const isApart = (side) => map[side] + map[side + 2] <= word[side] || word[side] + word[side + 2] <= map[side];
  assert.ok(isApart(0) || isApart(1), `the map at ${map}, the word at ${word}`);
});
