// Where the lines of the inspector break when it is narrow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadWebview } from "./webview.mjs";

const { CONTAINER_SCOPES, LOG_SCOPES, LogTab, SOCKET_SCOPES, readGlyphs, createElement, renderToStaticMarkup } = loadWebview(`
  export { readGlyphs } from "./harbor/glyphs";
  export { LOG_SCOPES } from "../../src/log";
  export { LogTab } from "./inspector/LogTab";
  export { SCOPES as CONTAINER_SCOPES } from "./inspector/containers";
  export { SCOPES as SOCKET_SCOPES } from "./inspector/sockets";
`);

test("no filter is left alone on a line in a sidebar of the usual width, whatever the font", () => {
  const css = readFileSync(new URL("../webview-ui/src/controls.css", import.meta.url), "utf8");
  assert.match(css, /^\.vscode-high-contrast \.scopes \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/m);
  assert.match(css, /^\.scopes \{ display: flex; flex-wrap: wrap; gap: 0 2px;/m);
  assert.match(css, /^\.scopes button \{[^}]*padding: 2px 5px; font: var\(--small\);/m);
  const glyphs = readGlyphs(readFileSync(new URL("../webview-ui/fonts/quay-print.txt", import.meta.url), "utf8"));
  const width = (letter) => letter === " " ? 3 : Math.max(...glyphs.get(letter).rows.map((row) => row.length)) + 1;
  for (const scopes of [SOCKET_SCOPES, LOG_SCOPES, CONTAINER_SCOPES]) {
    assert.notEqual(scopes.length % 3, 1, scopes.join());
    const labels = scopes.map((scope) => scope === "Leftover" || scopes === CONTAINER_SCOPES ? `${scope} 12` : scope);
    const buttons = labels.map((label) => [...label].reduce((sum, letter) => sum + width(letter), 10));
    assert.ok(buttons.reduce((sum, button) => sum + button, 2 * (buttons.length - 1)) <= 324, labels.join());
  }
});

test("no line of the log ends between a number and its unit", () => {
  const minute = 60_000;
  for (const [ms, age] of [[0, "1 min"], [59 * minute, "59 min"], [60 * minute, "1 h"], [72 * 60 * minute, "3 days"]]) {
    for (const change of [{ kind: "stopped" }, { kind: "restarted", restarts: 2, from: 1 }, { kind: "replaced", previous: {} }]) {
      const entry = { id: 1, port: 3000, server: { program: "node" }, at: 2, up: { ms, atLeast: false }, ...change };
      const html = renderToStaticMarkup(createElement(LogTab, { log: [entry], watches: [], visible: true, query: "", setQuery() {} }));
      assert.ok(html.includes(` ${age.replace(" ", "\u00a0")}`), html.slice(html.indexOf("had been up")));
    }
  }
});
