// The webview's own components and React, bundled without a browser, and ways to look into what they draw.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";

/**
 * Loads what `exports` names, written as a module of webview-ui/src. `posted` holds what goes to the host.
 * `page` stands in for what only a browser has, by name.
 */
export function loadWebview(exports, page = {}) {
  const { outputFiles } = buildSync({
    stdin: {
      contents: `
        export { createElement } from "react";
        export { renderToStaticMarkup } from "react-dom/server";
        ${exports}
      `,
      resolveDir: fileURLToPath(new URL("../webview-ui/src/", import.meta.url))
    },
    // A style sheet would need a file to go to, and nothing here draws.
    bundle: true, write: false, platform: "node", format: "cjs", loader: { ".css": "empty" }
  });
  const module = { exports: {} };
  const run = compileFunction(outputFiles[0].text, ["module", "exports", "require", ...Object.keys(page)]);
  run(module, module.exports, createRequire(import.meta.url), ...Object.values(page));
  const posted = [];
  globalThis.window = {
    acquireVsCodeApi: () => ({ postMessage: (message) => posted.push(message), getState: () => undefined, setState() {} })
  };

  const text = (node) => module.exports.renderToStaticMarkup(node).replace(/<[^>]*>/g, "");
  const find = (node, wanted) => [...elements(node)].filter(({ type }) => type === wanted);
  const buttons = (node) => find(node, "button");
  const labels = (node) => buttons(node).map(text);
  return { ...module.exports, posted, text, find, buttons, labels };
}

/** Every element below `node`. Components without state are called like functions. */
function* elements(node) {
  if (Array.isArray(node)) for (const child of node) yield* elements(child);
  else if (typeof node?.type === "function") yield* elements(node.type(node.props));
  else if (node?.props) {
    yield node;
    yield* elements(node.props.children);
  }
}
