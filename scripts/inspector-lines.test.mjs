// Where the lines of the inspector break when it is narrow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadWebview } from "./webview.mjs";

const { CONTAINER_SCOPES, LOG_SCOPES, LogTab, SOCKET_SCOPES, createElement, renderToStaticMarkup } = loadWebview(`
  export { LOG_SCOPES } from "../../src/log";
  export { LogTab } from "./inspector/LogTab";
  export { SCOPES as CONTAINER_SCOPES } from "./inspector/containers";
  export { SCOPES as SOCKET_SCOPES } from "./inspector/sockets";
`);

test("no filter is left alone on a line in a sidebar of the usual width, whatever the font", () => {
  const css = readFileSync(new URL("../webview-ui/src/controls.css", import.meta.url), "utf8");
  const [, columns] = /^\.scopes \{[^}]*grid-template-columns: repeat\((\d+), minmax\(0, 1fr\)\)/m.exec(css) ?? [];
  assert.ok(columns);
  for (const scopes of [SOCKET_SCOPES, LOG_SCOPES, CONTAINER_SCOPES]) assert.notEqual(scopes.length % columns, 1, scopes.join());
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
