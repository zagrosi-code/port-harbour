// What lies behind the vessels: the sea and what swims in it, the town and the ground that it stands on.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";

/** Every rectangle of a picture, in the order in which they were painted. */
function* rectanglesIn(picture) {
  const styles = new Map();
  for (const [, canvas, style, ...box] of picture.matchAll(/^(\w+)\.fill(?:Style = (.*)|Rect\((.*),(.*),(.*),(.*)\))$/gm)) {
    if (style) styles.set(canvas, style);
    else yield { color: styles.get(canvas), box: box.map(Number) };
  }
}

/** Whether it hides what is below. The round shade over the whole picture does not. */
const isSolid = (color) => !/^(rgba\(|createRadialGradient)/.test(color);

test("the sea serpent swims on the water, where the mouse and the keyboard find it", async () => {
  const { visit, find } = openHarbour();
  const picture = (await visit()).frame();
  const [x, y] = find("serpent");
  // The hump in its middle, however far it is out of the water
  const [column, row] = [x + 26, y + 10];
  const painted = [...rectanglesIn(picture)].filter(({ color, box: [left, top, w, h] }) =>
    isSolid(color) && left <= column && column < left + w && top <= row && row < top + h);
  assert.equal(painted.at(-1).color, "#2a4a3a");
});

/** The calls that paint the town, if this picture did. It has a layer of its own. */
const townIn = (picture) => picture.match(/^canvas3\..*$/gm)?.join("\n");
/** How long the bells are. They swing towards whoever looks at them. */
const bellsOf = (town) => town.match(/= #a08038\n.*,2,(\d)\)\n.*,2,\1\)/)[1];
/** Only a process with several ports has a tower. */
const [house, tower] = [[listener(3000, "node")], [listener(3000, "node"), listener(3001, "node")]];

/** Opens a harbour at this time of the day. */
async function openAt(hour, minute, { conns = tower, ...given } = {}) {
  const harbour = openHarbour(given);
  const turn = (hour, minute) => { harbour.clock.date = new Date(2026, 5, 16, hour, minute); };
  turn(hour, minute);
  return { ...await harbour.visit({ snapshot: { conns } }), scene: harbour.scene, turn };
}

test("the tower clock goes, and its bells ring in the hour", async () => {
  const { frame, turn } = await openAt(12, 34);
  const shown = new Set([townIn(frame())]);
  for (const [hour, minute] of [[12, 45], [13, 0], [13, 1]]) {
    turn(hour, minute);
    const town = townIn(frame());
    assert.equal(town, townIn((await openAt(hour, minute)).frame()), `as in a harbour that is opened at ${hour}:${minute}`);
    assert.equal(bellsOf(town), minute ? "2" : "3");
    assert.equal(townIn(frame()), undefined, "once is enough for that minute");
    shown.add(town);
  }
  assert.equal(shown.size, 4);
});

test("in a harbour that stands still the clock goes on from hour to hour, and no bell swings", async () => {
  const still = { reducedMotion: true };
  const { frame, turn } = await openAt(12, 34, still);
  assert.equal(townIn(frame()), townIn((await openAt(12, 34)).frame()), "it is right at first");
  turn(12, 59);
  assert.equal(townIn(frame()), undefined);
  turn(13, 0);
  const town = townIn(frame());
  assert.equal(town, townIn((await openAt(13, 0, still)).frame()));
  assert.equal(bellsOf(town), "2");
});

test("a town without a tower is not painted for the time", async () => {
  const { frame, turn } = await openAt(12, 34, { conns: house });
  assert.notEqual(townIn(frame()), undefined);
  turn(12, 45);
  assert.equal(townIn(frame()), undefined);
});

test("the ground behind the quay is paved from edge to edge, however many houses stand on it", async () => {
  for (const count of [0, 1, 3, 6, 18]) {
    const { scene, frame } = await openAt(12, 34, { conns: Array.from({ length: count }, (_, i) => listener(3000 + i, `service-${i}`)) });
    // From the foot of the distant town down to the quay
    const ground = new Map(Array.from({ length: 640 * 8 }, (_, i) => [`${i % 640},${222 + Math.floor(i / 640)}`, undefined]));
    for (const { color, box: [x, y, w, h] } of rectanglesIn(townIn(frame()))) {
      for (let row = Math.max(222, y); row < Math.min(230, y + h); row++) for (let column = Math.floor(x); column < x + w; column++) ground.set(`${column},${row}`, color);
    }
    assert.deepEqual([...ground.keys()].filter((spot) => !ground.get(spot)), [], `behind ${count} houses`);
    // The houses end above its last row, and what stands behind them does not show below them. Only the palazzo stands on the quay.
    assert.deepEqual(new Set(Array.from({ length: scene.townEnd() }, (_, x) => ground.get(`${x},229`))), new Set([scene.PALETTE.seawallTop]));
  }
});
