// A window whose projects expect some ports, with folders of its own on the disk.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { compileFunction } from "node:vm";
import { build } from "esbuild";
import { flush, listenerAt, makeView, openHost } from "./extension-host.mjs";

const place = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "expected-")));
after(() => fs.rmSync(place, { recursive: true }));

/** Makes a folder of the test's own, and with it those that it lies in. */
export function folder(...parts) {
  const at = path.join(place, ...parts);
  fs.mkdirSync(at, { recursive: true });
  return at;
}

export const SHOP = folder("work", "shop");
export const BLOG = folder("work", "blog");

const require = createRequire(import.meta.url);

/** Loads a module of the extension that needs no VS Code. `mocks` stand in for modules of node. */
export async function loadModule(entry, mocks = {}) {
  const { outputFiles: [{ text }] } = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "cjs" });
  const module = { exports: {} };
  compileFunction(text, ["module", "require"])(module, (id) => mocks[id] ?? require(id));
  return module.exports;
}

/** A server that somebody has started in this folder. */
export const serverOf = (project_root, port, extra) =>
  listenerAt(port, { pid: port, framework: "Vite", project: path.basename(project_root), project_root, ...extra });

/** Lets the disk and the ports answer until something has happened. On a busy computer that can take a while. */
export async function until(happened) {
  for (const end = Date.now() + 10_000; Date.now() < end; await flush()) if (happened()) return;
  assert.fail(`not within ten seconds: ${happened}`);
}

/** A window that has the shop open, whose settings hold `expectedPorts`. It has a view unless `isShown` is false. */
export function openShop(t, expectedPorts, { isShown = true, folderSettings, ...options } = {}) {
  const host = openHost({ folders: [SHOP], folderSettings: { [SHOP]: { expectedPorts }, ...folderSettings }, ...options });
  t.after(host.deactivate);
  const view = makeView();
  const messages = () => view.messages.filter(({ type }) => type === "expected");
  Object.assign(host, {
    view, messages,
    show() {
      host.sidebar.provider.resolveWebviewView(view);
      view.webview.send({ type: "ready" });
    },
    async send(message) {
      view.webview.send(message);
      await flush();
    },
    /** What the view was told last. */
    expected: () => messages().at(-1)?.ports ?? [],
    /** The same, as one line for each port. */
    lines: () => host.expected().map(({ port, label, folder, now }) => [port, label, folder, now?.is].filter(Boolean).join(" ")),
    /** The port that is offered in place of the first one that is taken. */
    free: () => host.expected().find(({ now }) => now?.is === "taken")?.free,
    /** Shows a frame, waits until every folder of its servers has been looked up, and gives the lines. */
    async see(...rows) {
      host.publish(...rows);
      await host.command("harbour.tidyUp");
      return host.lines();
    }
  });
  if (isShown) host.show();
  return host;
}
