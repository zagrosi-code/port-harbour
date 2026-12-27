// A high-contrast theme of VS Code reaches everything around the picture, and what is written on it.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { sail } from "./scene-fleet.mjs";
import { contrast } from "./scene-paper.mjs";
import { followed, source, styles, usual } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\((?!")/gi;
/** What surrounds the sight that the keyboard is on. It lies on the picture, which looks the same in every theme. */
const mark = styles("harbor/scene.css").split("}").find((rule) => rule.includes('.sights [role="option"]:focus')) ?? "";

test("every colour around the picture has one name, which a high-contrast theme gives another value", () => {
  assert.ok(Object.keys(usual).length > 10);
  assert.deepEqual(Object.keys(followed).sort(), Object.keys(usual).sort());
  // Nothing glows there, and the letters are those that VS Code has for everybody.
  for (const [name, value] of Object.entries(followed)) assert.match(value, name.endsWith("-glow") ? /^transparent$/ : /^var\(--vscode-|^100%$|var\(--vscode-font-family\)$/, name);

  for (const sheet of ["controls.css", "harbor/scene.css", "inspector/log.css"]) assert.deepEqual(styles(sheet).replace(mark, "").match(LITERAL), null, sheet);
  const { NEON } = loadWebview('export { NEON } from "./inspector/colors";');
  for (const [name, value] of Object.entries(NEON)) {
    assert.ok(usual[/^var\((--[\w-]+)\)$/.exec(value)?.[1]], `${name} is ${value}`);
  }
  for (const file of ["App.tsx", "HelpDialog.tsx", "harbor/ZoomControls.tsx", "inspector/colors.ts", "inspector/controls.tsx",
    "inspector/SettingsTab.tsx", "inspector/AboutTab.tsx"]) assert.deepEqual(source(file).match(LITERAL), null, file);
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
