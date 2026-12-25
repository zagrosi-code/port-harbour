// What lies behind the vessels: the sea and what swims in it, the town and the ground that it stands on.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";

/** The colours that rectangles have left on this pixel of the scene, the last one on top. */
function paintedAt(picture, x, y) {
  const colors = [];
  const styles = new Map();
  for (const [, canvas, style, left, top, w, h] of picture.matchAll(/^(\w+)\.fill(?:Style = (.*)|Rect\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\))$/gm)) {
    if (style) styles.set(canvas, style);
    else if (x >= left && x < +left + +w && y >= top && y < +top + +h) colors.push(styles.get(canvas));
  }
  return colors;
}

/** Whether it hides what is below. The round shade over the whole picture does not. */
const isSolid = (color) => !/^(rgba\(|createRadialGradient)/.test(color);

test("the sea serpent swims on the water, where the mouse and the keyboard find it", async () => {
  const { visit, find } = openHarbour();
  const picture = (await visit()).frame();
  const [x, y] = find("serpent");
  // The hump in its middle
  assert.equal(paintedAt(picture, x + 26, y + 11).findLast(isSolid), "#2a4a3a");
});

/** The calls that paint the town, if this picture did. It has a layer of its own. */
const townIn = (picture) => picture.split("canvas3.clearRect(0,0,640,360)\n")[1]?.match(/^canvas3.*$/gm).join("\n");
/** How long the bells are. They swing towards whoever looks at them. */
const bellsOf = (town) => town.match(/= #a08038\n.*,2,(\d)\)\n.*,2,\1\)/)[1];
/** Only a process with several ports has a tower. */
const [house, tower] = [[listener(3000, "node")], [listener(3000, "node"), listener(3001, "node")]];

/** Opens a harbour at this time of the day. */
async function openAt(hour, minute, { conns = tower, ...given } = {}) {
  const harbour = openHarbour(given);
  const turn = (hour, minute) => { harbour.clock.date = new Date(2026, 5, 16, hour, minute); };
  turn(hour, minute);
  return { ...await harbour.visit({ snapshot: { conns } }), turn };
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
