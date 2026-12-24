// A high-contrast theme of VS Code reaches everything around the picture, and what is written on it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { sail } from "./scene-fleet.mjs";
import { contrast } from "./scene-paper.mjs";
import { loadWebview } from "./webview.mjs";

const source = (file) => readFileSync(new URL(`../webview-ui/src/${file}`, import.meta.url), "utf8");
const css = source("controls.css").replace(/\/\*.*?\*\//gs, "");
const LITERAL = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\((?!")/gi;

/** The custom properties that the rule of this selector sets. */
function colorsOf(selector) {
  const rule = css.split("}").find((rule) => rule.split("{")[0].trim() === selector) ?? "";
  return Object.fromEntries([...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const usual = colorsOf(":root");
const followed = colorsOf(".vscode-high-contrast");
/** What surrounds the sight that the keyboard is on. It lies on the picture, which looks the same in every theme. */
const mark = css.split("}").find((rule) => rule.includes('.sights [role="option"]:focus')) ?? "";

// What the two high-contrast themes that come with VS Code say.
const THEMES = {
  dark: {
    "--vscode-foreground": "#ffffff", "--vscode-descriptionForeground": "#b3b3b3", "--vscode-editor-background": "#000000",
    "--vscode-errorForeground": "#f48771", "--vscode-contrastBorder": "#6fc3df", "--vscode-focusBorder": "#f38518",
    "--vscode-contrastActiveBorder": "#f38518"
  },
  light: {
    "--vscode-foreground": "#292929", "--vscode-descriptionForeground": "#696969", "--vscode-editor-background": "#ffffff",
    "--vscode-errorForeground": "#b5200d", "--vscode-contrastBorder": "#0f4a85", "--vscode-focusBorder": "#006bbd",
    "--vscode-contrastActiveBorder": "#006bbd"
  }
};

test("every colour around the picture has one name, which a high-contrast theme gives another value", () => {
  assert.ok(Object.keys(usual).length > 10);
  assert.deepEqual(Object.keys(followed).sort(), Object.keys(usual).sort());
  for (const [name, value] of Object.entries(followed)) assert.match(value, /^var\(--vscode-|^100%$/, name);

  assert.deepEqual(css.slice(css.indexOf("}")).replace(mark, "").match(LITERAL), null, "controls.css");
  const { NEON } = loadWebview('export { NEON } from "./inspector/colors";');
  for (const [name, value] of Object.entries(NEON)) {
    assert.ok(usual[/^var\((--[\w-]+)\)$/.exec(value)?.[1]], `${name} is ${value}`);
  }
  for (const file of ["App.tsx", "HelpDialog.tsx", "harbor/ZoomControls.tsx", "inspector/colors.ts", "inspector/controls.tsx",
    "inspector/SettingsTab.tsx", "inspector/AboutTab.tsx"]) assert.deepEqual(source(file).match(LITERAL), null, file);
});

test("text keeps a contrast of 4.5 and lines of 3 in both high-contrast themes", () => {
  const colors = Object.keys(followed).filter((name) => !followed[name].endsWith("%"));
  const grounds = ["--ground", "--panel", "--bar", "--tabs", "--hover", "--glass"];
  assert.ok(colors.length > 2 * grounds.length);
  for (const [theme, given] of Object.entries(THEMES)) {
    const colorOf = (name) => {
      const color = given[/^var\((--vscode-[\w-]+)\)$/.exec(followed[name])?.[1]];
      assert.ok(color, `the ${theme} theme has a colour for ${name}`);
      return color;
    };
    for (const name of colors) {
      if (grounds.includes(name)) continue;
      const least = /line|edge|focus|thumb/.test(name) ? 3 : 4.5;
      for (const ground of grounds) {
        const found = contrast(colorOf(name), colorOf(ground));
        assert.ok(found >= least, `${name} on ${ground} in the ${theme} theme: ${found}`);
      }
    }
  }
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
  assert.ok(contrast(colors[0], colors.at(-1)) >= 4.5);
});
