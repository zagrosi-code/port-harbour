// Where the styles of the page put what lies over the picture, worked out for a picture of some size.
import assert from "node:assert/strict";
import { source } from "./theme.mjs";

const css = ["window.css", "harbor/scene.css"].map(source).join("\n");

/** The numbers that a pattern finds in the styles */
function numbers(pattern) {
  const found = css.match(pattern);
  assert.ok(found, `the styles have no ${pattern}`);
  return found.slice(1).map(Number);
}

/** Where the zoom buttons begin and end, from the left and from the top of the picture */
export function zoomButtons([width, height]) {
  const [top, right, gap, padding] = numbers(/\.zoom-controls \{ position: absolute; top: (\d+)px; right: (\d+)px; display: flex; gap: (\d+)px; padding: (\d+)px;[^}]* border: 1px /);
  const [w, h] = numbers(/\.zoom-controls button \{[^}]* width: (\d+)px; height: (\d+)px;/);
  const [narrow, low] = numbers(/@container \(max-width: (\d+)px\) or \(max-height: (\d+)px\) \{\s+\.zoom-controls \{ gap: 0; padding: 0; border: 0; \}\s+\.zoom-controls button \+ button \{ margin-left: -1px; \}/);
  const [between, around] = width <= narrow || height <= low ? [-1, 0] : [gap, padding + 1];
  return { left: width - right - 2 * around - 3 * w - 2 * between, right: width - right, top, bottom: top + 2 * around + h };
}

/** What the sky has to say: where it begins, and how far across it can reach */
export function overSky(width) {
  const [inset] = numbers(/\.over-sky \{ position: absolute; inset: (\d+)px; display: flex; flex-direction: column; align-items: flex-start;/);
  const [room] = numbers(/\.over-sky > \* \{ max-width: calc\(100% - (\d+)px\); \}/);
  const [narrow, below] = numbers(/@container \(max-width: (\d+)px\) \{\s+\.over-sky \{ top: (\d+)px; \}\s+\.over-sky > \* \{ max-width: none; \}/);
  return width <= narrow ? { right: width - inset, top: below } : { right: width - inset - room, top: inset };
}
