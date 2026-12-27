// Whatever is written or drawn around the picture can be told from its ground: 4.5 for text, 3 for signs and edges.
import assert from "node:assert/strict";
import test from "node:test";
import { contrast } from "./scene-paper.mjs";
import { files, styles, THEMES, usual } from "./theme.mjs";

const [TEXT, SIGN] = [4.5, 3];
/** Where rows and details stand, from the darkest to the brightest */
const GROUNDS = ["--ground", "--panel", "--dusk", "--chosen", "--hover", "--half-lit", "--lit"];

/** What stands on what, how well it has to be seen, and in which themes that is so if not in all */
const PAIRS = [
  [TEXT, ["--text", "--on", "--dim", "--accent", "--ok", "--bad", "--warn", "--wreck"], GROUNDS],
  [SIGN, ["--hover-edge", "--focus", "--calm", "--button-edge", "--close-edge"], GROUNDS],
  // On the brightest ground the rim of this lamp tells it, which is in the line above. In high contrast the rim does so everywhere.
  [SIGN, ["--calm-body"], GROUNDS.slice(0, -1), /usual/],
  // Between rows a line tells nothing, unless it is all that parts them.
  [SIGN, ["--line", "--bar-line"], GROUNDS, /high contrast/],
  [SIGN, ["--thumb"], ["--bar", "--panel"]],
  [TEXT, ["--text", "--dim"], ["--bar", "--tabs"]],
  [TEXT, ["--bar-text"], ["--bar"]],
  [TEXT, ["--placeholder"], ["--panel"]],
  [TEXT, ["--on-accent"], ["--accent"]],
  [TEXT, ["--in-on"], ["--on"]],
  // The line that parts the ring of the keyboard from what is filled
  [SIGN, ["--ground"], ["--accent", "--on", "--text"]],
  // The name ends before the light gets weaker than this.
  [TEXT, ["--on-beam"], ["--beam-a", "--beam-b", "--beam-c"]]
];

for (const [theme, colorOf] of Object.entries(THEMES)) {
  test(`text has a contrast of 4.5, and signs and edges of 3: ${theme}`, () => {
    for (const name of Object.keys(usual)) assert.doesNotMatch(colorOf(name), /^var\(/, `the theme has a colour for ${name}`);
    for (const [least, inks, grounds, only = /./] of PAIRS) {
      if (!only.test(theme)) continue;
      for (const ink of inks) for (const ground of grounds) {
        const found = contrast(colorOf(ink), colorOf(ground));
        assert.ok(found >= least, `${ink} on ${ground}: ${found.toFixed(2)}`);
      }
    }
  });
}

/** What tells nothing by itself: the parts of a lamp, a window and the beam, and sizes */
const DECORATION = /^--(core|unlit|frame|pane|beam-(edge-[a-f]|[d-f])|[a-z]+-glow|body|small)$/;
/** What the help and the zoom buttons still call their colours */
const OLD_NAMES = /^--(pink|yellow)$/;

test("every colour of the page is measured, unless it only decorates", () => {
  const measured = new Set([...PAIRS.flatMap(([, inks, grounds]) => [...inks, ...grounds]), "--glass"]);
  assert.deepEqual(Object.keys(usual).filter((name) => !measured.has(name) && !DECORATION.test(name) && !OLD_NAMES.test(name)), []);
  assert.deepEqual([...measured].filter((name) => !(name in usual)), []);
});

test("nothing on the page asks for a colour that has no name", () => {
  const all = files.map(styles).join("\n");
  const given = new Set(Array.from(all.matchAll(/(--[\w-]+):/g), ([, name]) => name));
  const asked = new Set(Array.from(all.matchAll(/var\((--(?!vscode-)[\w-]+)[,)]/g), ([, name]) => name));
  assert.ok(asked.size > 20);
  assert.deepEqual([...asked].filter((name) => !given.has(name)), []);
});

test("a filled control keeps its ground under the pointer, and parts it from the ring of the keyboard", () => {
  const rules = Array.from(styles("controls.css").matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => [selectors.trim(), body]);
  const selectorsOf = (declaration) => rules.filter(([, body]) => body.includes(declaration)).map(([selectors]) => selectors).join();
  assert.match(selectorsOf("background: var(--hover);"), /> button:not\(\[aria-disabled="true"\], \.primary\):hover/);
  const parted = selectorsOf("box-shadow: inset 0 0 0 4px var(--ground)");
  for (const filled of [
    ".row-actions .primary:focus-visible", '.harbour-controls button[aria-pressed="true"]:focus-visible', ".choices label:has(:checked:focus-visible)",
    '.vscode-high-contrast :is(.tabs, .scopes) button[aria-pressed="true"]:focus-visible'
  ]) assert.ok(parted.includes(filled), filled);
});

test("the counts can be read over the brightest part of the picture", () => {
  const [red, green, blue, share] = usual["--glass"].match(/[\d.]+/g).map(Number);
  const overWhite = `#${[red, green, blue].map((part) => Math.round(part * share + 255 * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
  for (const ink of ["--text", "--dim", "--ok", "--bad", "--warn", "--accent"]) assert.ok(contrast(usual[ink], overWhite) >= TEXT, ink);
});
