// Where the styles of the page put what lies over the picture, worked out for a view of some size.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../webview-ui/src/controls.css", import.meta.url), "utf8");

/** Three buttons and their frame, eight pixels from the right edge. */
const BUTTONS = { width: 84, height: 32, edge: 8 };
/** The closed sidebar is beside the picture, and part of the page. */
const SIDEBAR = 28;

/** What a pattern finds in the styles, as one or more sums of lengths. */
function sums(pattern) {
  const found = css.match(pattern);
  assert.ok(found, `the styles have no ${pattern}`);
  return found.slice(1);
}

/** The pixels of a sum in a picture of this size. */
function lengthOf(sum, [width, height]) {
  const units = { px: 1, "%": height / 100, cqw: width / 100, cqh: height / 100 };
  return [...sum.matchAll(/(- )?([\d.]+)(px|%|cqw|cqh)/g)].reduce((all, [, minus, size, unit]) => all + (minus ? -size : +size) * units[unit], 0);
}

const isLow = ([, height]) => height <= 300;

/** The zoom buttons, from the edges of the picture. */
export function zoomButtons(size) {
  const [wide, lack, below] = sums(/\.zoom-controls \{ --least: (\d+px); top: clamp\(var\(--least\), \((.*)\) \* 999, (.*)\); \}/);
  const [narrow] = sums(/@media \(max-width: 450px\) \{\n  \.zoom-controls \{ --least: (\d+px); \}/);
  const [low] = sums(/@container \(max-height: 300px\) \{\n  \.zoom-controls \{ top: (\d+px); \}/);
  const least = lengthOf(size[0] + SIDEBAR <= 450 ? narrow : wide, size);
  const top = isLow(size) ? lengthOf(low, size) : Math.max(least, Math.min(lengthOf(lack, size) * 999, lengthOf(below, size)));
  const right = size[0] - BUTTONS.edge;
  return { left: right - BUTTONS.width, right, top, bottom: top + BUTTONS.height };
}

/** Where the bar of a berth begins and ends if it has more to say than there is room for. */
export function berthBar(size) {
  if (isLow(size)) {
    const [top, most] = sums(/@container \(max-height: 300px\) \{\n  \.berth-bar \{ inset: (\d+px) 8px auto; max-height: calc\((.*)\); \}/);
    return { top: lengthOf(top, size), bottom: lengthOf(top, size) + lengthOf(most, size) };
  }
  const [foot, most] = sums(/\n\.berth-bar \{[^}]*inset: auto 8px (\d+px);[^}]*max-height: calc\((.*)\);/);
  const bottom = size[1] - lengthOf(foot, size);
  return { top: bottom - lengthOf(most, size), bottom };
}
