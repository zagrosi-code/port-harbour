// What lies behind the vessels: the sea and what swims in it, the town and the ground that it stands on.
import assert from "node:assert/strict";
import test from "node:test";
import { openHarbour } from "./scene-harness.mjs";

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
