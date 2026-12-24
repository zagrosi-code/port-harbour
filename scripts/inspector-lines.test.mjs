// Where the lines of the inspector break when it is narrow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadWebview } from "./webview.mjs";

const { CONTAINER_SCOPES, LOG_SCOPES, SOCKET_SCOPES } = loadWebview(`
  export { LOG_SCOPES } from "../../src/log";
  export { SCOPES as CONTAINER_SCOPES } from "./inspector/containers";
  export { SCOPES as SOCKET_SCOPES } from "./inspector/sockets";
`);

test("no filter is left alone on a line in a sidebar of the usual width, whatever the font", () => {
  const css = readFileSync(new URL("../webview-ui/src/controls.css", import.meta.url), "utf8");
  const [, columns] = /^\.scopes \{[^}]*grid-template-columns: repeat\((\d+), minmax\(0, 1fr\)\)/m.exec(css) ?? [];
  assert.ok(columns);
  for (const scopes of [SOCKET_SCOPES, LOG_SCOPES, CONTAINER_SCOPES]) assert.notEqual(scopes.length % columns, 1, scopes.join());
});
