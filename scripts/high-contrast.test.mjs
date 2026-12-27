// A high-contrast theme of VS Code reaches everything around the picture, and what is written on it.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { sail } from "./scene-fleet.mjs";
import { contrast } from "./scene-paper.mjs";
import { files, followed, styles, usual } from "./theme.mjs";

const LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\((?!")/gi;
/** What surrounds the sight that the keyboard is on. It lies on the picture, which looks the same in every theme. */
const mark = styles("harbor/scene.css").split("}").find((rule) => rule.includes('.sights [role="option"]:focus')) ?? "";

test("every colour around the picture has one name, which a high-contrast theme gives another value", () => {
  assert.ok(Object.keys(usual).length > 10);
  assert.deepEqual(Object.keys(followed).sort(), Object.keys(usual).sort());
  // Nothing glows there, and the letters are those that VS Code has for everybody.
  for (const [name, value] of Object.entries(followed)) assert.match(value, name.endsWith("-glow") ? /^transparent$/ : /^var\(--vscode-|^100%$|var\(--vscode-font-family\)$/, name);

  // The picture has colours of its own, and so has the lighthouse beside the name.
  const isPainted = /^(harbor\/(?!scene\.css|ZoomControls\.tsx)|Harbor\.tsx|mark\.ts)/;
  for (const file of files) {
    if (file !== "theme.css" && !isPainted.test(file)) assert.deepEqual(styles(file).replace(mark, "").match(LITERAL), null, file);
  }
});

test("neither what is chosen nor the pointer hides the ring of the keyboard in a row", () => {
  const rules = styles("inspector/lists.css").split("}").filter((rule) => /\.vscode-high-contrast \.row[[:]/.test(rule));
  assert.equal(rules.length, 2);
  for (const rule of rules) if (rule.includes("outline")) assert.match(rule, /:hover:not\(:focus-visible\) \{/);
});

test("what is chosen has a ground of its own in every theme, and keeps it when Windows has a contrast theme, which takes all others", () => {
  const rules = files.filter((file) => file.endsWith(".css")).flatMap((file) => Array.from(styles(file).matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ([, selectors, body]) => [selectors.trim().split(/,\s+/), body]));
  const chosen = new Set(rules.flatMap(([selectors]) => selectors)
    .filter((selector) => /(\[aria-pressed="true"\]|:checked\))$/.test(selector) && !/^\.vscode-high-contrast|\) /.test(selector)));
  assert.deepEqual([...chosen].map((selector) => selector.split(/[ [:]/)[0]).sort(), [".choices", ".harbour-controls", ".row", ".scopes", ".tabs"]);
  for (const selector of chosen) {
    const own = rules.filter(([selectors]) => selectors.includes(selector)).map(([, body]) => body).join("");
    assert.match(own, /background: (var|linear-gradient)\(/, selector);
    assert.match(own, /forced-color-adjust: none;/, selector);
  }
  const strong = rules.map(([selectors, body]) => [selectors.join(", "), body])
    .filter(([selectors]) => /^\.vscode-high-contrast .*(\[aria-pressed="true"\]|:checked\))$/.test(selectors));
  assert.equal(strong.length, 2, "one for controls and one for rows");
  for (const [selectors, body] of strong) assert.match(body, /background: var\(--text\);|box-shadow: inset 0 0 0 1px var\(--text\), inset 6px 0 var\(--text\);/, selectors);
});

test("the mark of the keyboard stands out from every colour of the picture", () => {
  const [ring, edge] = mark.match(LITERAL) ?? [];
  const sides = [0, 51, 102, 153, 204, 255].map((side) => side.toString(16).padStart(2, "0"));
  for (const red of sides) for (const green of sides) for (const blue of sides) {
    const behind = `#${red}${green}${blue}`;
    assert.ok(Math.max(contrast(ring, behind), contrast(edge, behind)) >= 3, behind);
  }
  assert.ok(contrast(ring, edge) >= 3);
});

test("what the picture says takes the colours of a high-contrast theme, and gives them back", async () => {
  const { scene, visit, dress, find } = openHarbour();
  const conns = [listener(3000, "node")];
  const { frame, move, settle } = await visit({ snapshot: { conns } });
  frame();
  const said = async (place) => {
    await move(...place);
    const picture = frame();
    await settle();
    return picture.slice(picture.lastIndexOf(".scale("));
  };
  const [{ home }] = sail(scene, conns).hits;
  const places = { "a vessel": [home.x, home.y], "the scenery": find("lighthouse") };
  const before = {};
  for (const [what, place] of Object.entries(places)) before[what] = await said(place);

  const [ground, ink, edge] = ["#0c141f", "#fefefe", "#6fc3df"];
  const colors = {
    "--vscode-editorHoverWidget-background": ground, "--vscode-editorHoverWidget-foreground": ink, "--vscode-editorHoverWidget-border": edge
  };
  for (const classes of ["vscode-high-contrast", "vscode-high-contrast vscode-high-contrast-light"]) {
    dress(classes, colors);
    await settle();
    for (const [what, place] of Object.entries(places)) {
      const used = new Set([...(await said(place)).matchAll(/fillStyle = (.*)/g)].map(([, color]) => color));
      assert.deepEqual(used, new Set([ground, edge, ink]), what);
    }
  }

  dress("vscode-dark");
  await settle();
  for (const [what, place] of Object.entries(places)) assert.equal(await said(place), before[what], what);
});

test("a theme without colours for hovers still has words that can be read", async () => {
  const { visit, dress, find } = openHarbour();
  dress("vscode-high-contrast", { "--vscode-editor-background": "#000000", "--vscode-foreground": "#ffffff" });
  const { frame, move } = await visit();
  frame();
  await move(...find("lighthouse"));
  const picture = frame();
  const colors = [...picture.slice(picture.lastIndexOf(".scale(")).matchAll(/fillStyle = (.*)/g)].map(([, color]) => color);
  assert.ok(colors.length && colors.every((color) => color), JSON.stringify(colors));
  // The edge comes first, then the ground, and the words come last.
  assert.ok(contrast(colors[1], colors.at(-1)) >= 4.5);
});
