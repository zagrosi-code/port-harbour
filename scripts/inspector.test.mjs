import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import { listener } from "./extension-host.mjs";

// The inspector's own components and React, bundled without a browser.
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { renderToStaticMarkup } from "react-dom/server";
      export { SelectedSocket } from "./inspector/SelectedSocket";
    `,
    resolveDir: fileURLToPath(new URL("../webview-ui/src/", import.meta.url))
  },
  bundle: true, write: false, platform: "node", format: "cjs"
});
const module = { exports: {} };
compileFunction(outputFiles[0].text, ["module", "exports", "require"])(module, module.exports, createRequire(import.meta.url));
const { renderToStaticMarkup, SelectedSocket } = module.exports;

const posted = [];
globalThis.window = { acquireVsCodeApi: () => ({ postMessage: (message) => posted.push(message) }) };

/** Every element below `node`. Components without state are called like functions. */
function* elements(node) {
  if (Array.isArray(node)) for (const child of node) yield* elements(child);
  else if (typeof node?.type === "function") yield* elements(node.type(node.props));
  else if (node?.props) {
    yield node;
    yield* elements(node.props.children);
  }
}
const text = (node) => renderToStaticMarkup(node).replace(/<[^>]*>/g, "");
const buttons = (node) => [...elements(node)].filter(({ type }) => type === "button");
const labels = (node) => buttons(node).map(text);

const inProject = listener({ project: "shop", project_root: "/srv/shop" });
const select = (conn, conns = [conn]) => SelectedSocket({ conn, conns, onClear() {} });

test("a selected socket offers what can work and leaves the rest out", () => {
  const forward = listener({ port: 9000, local: "127.0.0.1:9000", forward: { kind: "ssh", target_port: 80 } });
  for (const [conn, conns, expected] of [
    [inProject, [inProject], ["Open in browser", "Copy address", "Open project folder", "Open terminal", "Mark as forward", "Stop process", "Clear"]],
    [listener(), [listener()], ["Open in browser", "Copy address", "Mark as forward", "Stop process", "Clear"]],
    [listener({ service: "Redis" }), [], ["Copy address", "Mark as forward", "Stop process", "Clear"]],
    [listener({ pid: null }), [], ["Open in browser", "Copy address", "Mark as forward", "Clear"]],
    [forward, [forward], ["Open in browser", "Copy address", "Clear"]],
    [listener(), [listener(), forward], ["Open in browser", "Copy address", "Mark as forward", "Clear"]],
    [listener({ proto: "UDP", clients: undefined }), [], ["Stop process", "Clear"]]
  ]) assert.deepEqual(labels(select(conn, conns)), expected);
});

test("a button names the row it was drawn for and carries no path, address to open or command", () => {
  const { proto, ipv6, local, remote, pid, process, user } = inProject;
  for (const [label, action] of [["Open in browser", "open"], ["Copy address", "copy"],
    ["Open project folder", "folder"], ["Open terminal", "terminal"], ["Stop process", "stop"]]) {
    posted.length = 0;
    buttons(select(inProject)).find((button) => text(button) === label).props.onClick();
    assert.deepEqual(posted, [{ type: "rowAction", action, proto, ipv6, local, remote, pid, process, user }]);
  }
});
