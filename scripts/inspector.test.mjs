import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import { listener, listenerAt } from "./extension-host.mjs";

// The inspector's own components and React, bundled without a browser.
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { createElement } from "react";
      export { renderToStaticMarkup } from "react-dom/server";
      export { SelectedSocket } from "./inspector/SelectedSocket";
      export { SocketsTab } from "./inspector/SocketsTab";
      export { SettingsTab } from "./inspector/SettingsTab";
      export { readAudioSettings, readSceneSettings } from "./settings";
    `,
    resolveDir: fileURLToPath(new URL("../webview-ui/src/", import.meta.url))
  },
  bundle: true, write: false, platform: "node", format: "cjs"
});
const module = { exports: {} };
compileFunction(outputFiles[0].text, ["module", "exports", "require"])(module, module.exports, createRequire(import.meta.url));
const { renderToStaticMarkup, SelectedSocket, SocketsTab, SettingsTab, readAudioSettings, readSceneSettings, createElement } = module.exports;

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
const find = (node, wanted) => [...elements(node)].filter(({ type }) => type === wanted);
const buttons = (node) => find(node, "button");
const labels = (node) => buttons(node).map(text);

const inProject = listener({ project: "shop", project_root: "/srv/shop" });
const select = (conn, conns = [conn], published) => SelectedSocket({ conn, conns, published, onClear() {} });

test("a selected socket offers what can work and leaves the rest out", () => {
  const forward = listenerAt(9000, { forward: { kind: "ssh", target_port: 80 } });
  for (const [conn, conns, expected] of [
    [inProject, [inProject], ["Open in browser", "Copy address", "Open project folder", "Open terminal", "Mark as forward", "Stop process", "Clear"]],
    [listener(), [listener()], ["Open in browser", "Copy address", "Mark as forward", "Stop process", "Clear"]],
    [listenerAt(6379), [], ["Copy address", "Mark as forward", "Stop process", "Clear"]],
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

const web = {
  id: "c0de".repeat(16), name: "shop-web-1", image: "shop/web:1", state: "running", status: "Up 2 minutes",
  ports: [{ host_ip: "0.0.0.0", host_port: 8080, container_port: 80, proto: "TCP" }]
};
const engine = { pid: 900, process: "com.docker.backend", container_engine: "docker" };
const publishedRow = listener({ port: 8080, local: "*:8080", ...engine });

test("a published port names its container and offers to stop that, never Docker itself", () => {
  const details = select(publishedRow, [publishedRow], { container: web, port: 80 });
  assert.deepEqual(labels(details), ["Open in browser", "Copy address", "Mark as forward", "Stop container", "Clear"]);
  assert.match(text(details), /containershop-web-1.*imageshop\/web:1.*routeContainer → 80/);
  posted.length = 0;
  buttons(details).find((button) => text(button) === "Stop container").props.onClick();
  assert.equal(posted[0].action, "stopContainer");
  assert.ok(!JSON.stringify(posted).includes(web.id), "the host finds the container by itself");

  const stopping = select(publishedRow, [publishedRow], { container: { ...web, busy: "stop" }, port: 80 });
  const button = buttons(stopping).find((each) => text(each) === "Stopping…");
  assert.equal(button.props["aria-disabled"], true);
  posted.length = 0;
  button.props.onClick();
  assert.deepEqual(posted, []);

  const nameless = select(publishedRow);
  assert.deepEqual(labels(nameless), ["Open in browser", "Copy address", "Mark as forward", "Clear"]);
  assert.match(text(nameless), /This process runs every container/);
  const unowned = { pid: null, process: "?" };
  const marked = listenerAt(9000, { ...unowned, marked: true, forward: { kind: "marked" } });
  assert.match(text(select(marked)), /Stop forwarding/);
  assert.doesNotMatch(text(select(listener(unowned), [listener(unowned), marked])), /Stop forwarding/, "two unknown owners need not be one");
});

test("the list of sockets shows a port under its container's name and finds it by that name", () => {
  const list = (filterText, rows = [publishedRow, listener()]) => text(createElement(SocketsTab, {
    snapshot: { conns: rows }, containers: [web], selected: null, filterText, setFilterText() {}, onSelect() {}
  }));
  assert.match(list(""), /8080TCPshop-web-1Container → 80Idle/);
  assert.match(list("shop-web"), /SOCKETS \(1\)/);
  assert.match(list("container →"), /SOCKETS \(1\)/);
  assert.match(list("backend"), /SOCKETS \(1\)/, "the process still finds it");
  const dns = listener({ port: 53, local: "*:53", proto: "UDP", clients: undefined, ...engine });
  const resolver = { ...web, name: "dns", ports: [{ host_ip: "0.0.0.0", host_port: 53, container_port: 5353, proto: "UDP" }] };
  assert.match(text(createElement(SocketsTab, {
    snapshot: { conns: [dns] }, containers: [resolver], selected: null, filterText: "", setFilterText() {}, onSelect() {}
  })), /53UDPdnsContainer → 5353/);
});

/** The Settings tab's radio groups by name, each with its options and the one that is checked. */
function pickers(sceneSettings, onSceneChange = () => {}) {
  const tab = SettingsTab({ sceneSettings, audioSettings: readAudioSettings(), onSceneChange, onAudioChange() {} });
  return Object.fromEntries(find(tab, "fieldset").map((group) => {
    const options = find(group, "label").map((label) => ({ name: text(label), input: find(label, "input")[0].props }));
    return [text(find(group, "legend")[0]), options];
  }));
}

test("the Settings tab offers every theme and weather and shows the current ones", () => {
  const groups = pickers(readSceneSettings({ theme: "caribbean", weather: "fog" }));
  assert.deepEqual(Object.entries(groups).map(([group, options]) => [group, options.map(({ name }) => name)]), [
    ["theme", ["mediterranean", "tokyo", "caribbean", "scandinavian"]],
    ["weather", ["clear", "rain", "storm", "fog"]]
  ]);
  const options = Object.values(groups).flat();
  assert.ok(options.every(({ input }) => input.type === "radio"));
  assert.deepEqual(options.filter(({ input }) => input.checked).map(({ name }) => name), ["caribbean", "fog"]);
  const names = Object.values(groups).map((group) => [...new Set(group.map(({ input }) => input.name))]);
  assert.ok(names.every(({ length }) => length === 1) && names[0][0] !== names[1][0], "arrow keys move within one group");
});

test("a theme or weather applies at once, changes nothing else and survives being saved", () => {
  const scene = readSceneSettings({ heatMap: true, networkGraph: true });
  for (const group of ["theme", "weather"]) {
    for (const { name } of pickers(scene)[group]) {
      const changes = [];
      pickers(scene, (next) => changes.push(next))[group].find((option) => option.name === name).input.onChange();
      assert.deepEqual(changes, [{ ...scene, [group]: name }]);
      assert.deepEqual(readSceneSettings(JSON.parse(JSON.stringify(changes[0]))), changes[0]);
    }
  }
});
