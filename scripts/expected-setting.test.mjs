// The setting that names the ports of a project. A stranger may have written it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { BLOG, SHOP, folder, openShop, until } from "./expected.mjs";
import { flush } from "./extension-host.mjs";

const manifest = JSON.parse(fs.readFileSync("package.json", "utf8"));

/** The messages about entries that are left out. */
const told = (host) => host.notices.filter(([kind]) => kind === "warning").map(([, text]) => text);

/** What gets out of a value, and what is said about the rest. */
async function read(t, value) {
  const host = openShop(t, value);
  await flush();
  return { ports: host.expected().map(({ port, label }) => [port, label]), told: told(host) };
}

test("the ports of a project come with their names, in the order of their numbers", async (t) => {
  const host = openShop(t, { 5432: "Database", 3000: "Web app", 65535: "", 1: "One" });
  assert.deepEqual(host.expected(), [
    { port: 1, label: "One" }, { port: 3000, label: "Web app" }, { port: 5432, label: "Database" }, { port: 65535, label: "" }
  ], "before the first scan nobody knows who listens");
  host.publish();
  assert.deepEqual(host.expected()[1], { port: 3000, label: "Web app", now: { is: "missing" } });
  assert.deepEqual(host.notices, []);
});

test("an entry is a port and a name, whatever else a stranger writes", async (t) => {
  for (const key of ["0", "65536", "99999999999", "03000", "3e3", "0xbb8", "+3000", "-1", " 3000", "3000 ", "3000.0", "3000/tcp", "٣٠٠٠",
    "localhost:3000", "http://evil.example:3000", "", "constructor", "3000; rm -rf /"]) {
    const { ports, told: [said, ...more] } = await read(t, { [key]: "Web app", 4000: "API" });
    assert.deepEqual(ports, [[4000, "API"]], key);
    assert.match(said, /is not a port/, key);
    assert.deepEqual(more, []);
  }
  for (const name of [3000, true, null, ["Web app"], { command: "rm -rf /" }, { toString: "x" }]) {
    const { ports, told: [said] } = await read(t, { 3000: name, 4000: "API" });
    assert.deepEqual(ports, [[4000, "API"]], JSON.stringify(name));
    assert.match(said, /the name of 3000 is not text/, JSON.stringify(name));
  }
  // JSON can hold this key, which an object in code cannot.
  const proto = await read(t, JSON.parse('{ "__proto__": { "3000": "Web app" }, "4000": "API" }'));
  assert.deepEqual(proto.ports, [[4000, "API"]]);
});

test("a value that holds no entries is named, and nothing is taken from it", async (t) => {
  for (const value of ["3000", 3000, true, [3000], ["3000"], [{ port: 3000 }]]) {
    const { ports, told: [said, ...more] } = await read(t, value);
    assert.deepEqual(ports, [], JSON.stringify(value));
    assert.match(said, /harbour\.expectedPorts/);
    assert.match(said, /\{"3000": "Web app"\}/, "shows what it has to look like");
    assert.deepEqual(more, []);
  }
  for (const value of [undefined, null, {}]) assert.deepEqual(await read(t, value), { ports: [], told: [] });
});

test("a name is one short line that nothing can be hidden in", async (t) => {
  const names = {
    "Web\napp\u0007": "Web app",
    "\u202Eppa beW": "ppa beW",
    "[Web](command:workbench.action.quit)": "[Web] (command:workbench.action.quit)",
    "$(eye) Web": "$ (eye) Web",
    ["x".repeat(500)]: "x".repeat(39) + "…",
    "   ": ""
  };
  for (const [name, shown] of Object.entries(names)) {
    assert.deepEqual(await read(t, { 3000: name }), { ports: [[3000, shown]], told: [] });
  }
  const [said] = (await read(t, { "[Web](command:workbench.action.quit)": "x", ["y".repeat(500)]: "x" })).told;
  assert.ok(!said.includes("]("), said);
  assert.ok(said.length < 300, said);
});

test("a window has fifty expected ports at most, and says that the others are left out", async (t) => {
  const many = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [3000 + i, `Server ${i}`]));
  const host = openShop(t, many, { folders: [SHOP, BLOG], folderSettings: { [BLOG]: { expectedPorts: { 80: "Blog" } } } });
  await flush();
  assert.equal(host.expected().length, 50);
  assert.equal(told(host).length, 1);
  assert.match(told(host)[0], /first 50/);

  const wrong = await read(t, Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`port ${i}`, "x"])));
  assert.deepEqual(wrong.ports, []);
  assert.match(wrong.told[0], /"port 0" is not a port.* more/);
  assert.ok(wrong.told[0].length < 300, wrong.told[0]);
});

test("an entry that makes no sense is named once, with a way to the setting", async (t) => {
  const kept = {};
  const opened = [];
  const options = { kept, answer: (_, ...buttons) => buttons[0], execute: (...command) => { opened.push(command); } };
  const host = openShop(t, { web: "Web app", 3000: "Shop" }, { ...options, isShown: false });
  await flush();
  assert.deepEqual(host.notices, [], "whoever only opens a repository is left in peace");
  host.show();
  await flush();
  assert.equal(told(host).length, 1);
  assert.match(told(host)[0], /"web" is not a port/);
  assert.deepEqual(host.offers.at(-1), ["Open Setting"]);
  assert.deepEqual(opened.at(-1), ["workbench.action.openWorkspaceSettings", { query: "harbour.expectedPorts" }]);
  host.publish();
  host.publish();
  await flush();
  assert.equal(told(host).length, 1);

  const reloaded = openShop(t, { web: "Web app", 3000: 5 }, options);
  await flush();
  assert.equal(told(reloaded).length, 1);
  assert.match(told(reloaded)[0], /the name of 3000 is not text/);
  assert.ok(!told(reloaded)[0].includes('"web"'), "has been said before");

  reloaded.configure({ expectedPorts: { 3000: "Shop" } }, SHOP);
  await flush();
  assert.deepEqual(reloaded.lines(), ["3000 Shop"]);
  reloaded.configure({ expectedPorts: { web: "Web app" } }, SHOP);
  await flush();
  assert.equal(told(reloaded).length, 2, "it was put right in between");
});

test("every folder of a window brings its own ports, and two can expect the same one", async (t) => {
  const host = openShop(t, { 3000: "Shop", 5432: "Database" }, {
    folders: [SHOP, BLOG], folderSettings: { [BLOG]: { expectedPorts: { 3000: "Blog", x: "" } } }
  });
  await flush();
  assert.deepEqual(host.lines(), ["3000 Blog blog", "3000 Shop shop", "5432 Database shop"]);
  assert.match(told(host)[0], /"x" is not a port \(blog\)/, "says where");

  host.openFolders(BLOG);
  assert.deepEqual(host.lines(), ["3000 Blog"], "one folder needs no name");
  host.openFolders();
  assert.deepEqual(host.lines(), []);
});

test("two folders of one name are told apart, wherever their names are shown", async (t) => {
  const folders = ["client", "server"].map((parent) => folder("work", parent, "app"));
  const folderSettings = Object.fromEntries(folders.map((at) => [at, { expectedPorts: { 3000: "Web", x: "" } }]));
  for (const at of folders) fs.writeFileSync(path.join(at, "package.json"), '{ "scripts": { "dev": "vite --port 4000" } }');
  const host = openShop(t, undefined, { folders: [...folders, SHOP], folderSettings });
  assert.deepEqual(host.lines(), ["3000 Web app", "3000 Web app (2)"]);
  await flush();
  assert.match(told(host)[0], /"x" is not a port \(app\), "x" is not a port \(app \(2\)\)/);
  await host.command("harbour.suggestPorts");
  await until(() => host.picks.length === 1);
  assert.deepEqual(host.picks[0].items.map(({ description }) => description), ["app · app", "app · app (2)"]);

  const more = [folder("work", "third", "app (2)"), folder("work", "fourth", "app")];
  const all = [...folders, ...more];
  const crowded = openShop(t, undefined, { folders: all, folderSettings: Object.fromEntries(all.map((at) => [at, { expectedPorts: { 3000: "" } }])) });
  assert.equal(new Set(crowded.lines()).size, 4, `one of them is called like that: ${crowded.lines()}`);
});

test("what the user or the workspace expects holds for the whole window, and a folder goes first", async (t) => {
  const settings = { expectedPorts: { 3000: "Any app", 5432: "My database", 9000: "Mine" } };
  const workspaceSettings = { expectedPorts: { 5432: "Our database", 6379: "Cache", 9000: 1 } };
  const host = openShop(t, { 3000: "Shop" }, { settings, workspaceSettings, folders: [SHOP, BLOG] });
  assert.deepEqual(host.lines(), ["3000 Shop shop", "5432 Our database", "6379 Cache", "9000 Mine"]);

  const single = openShop(t, { 3000: "Shop" }, { settings });
  assert.deepEqual(single.lines(), ["3000 Shop", "5432 My database", "9000 Mine"]);
  const none = openShop(t, undefined, { settings, folders: undefined });
  assert.deepEqual(none.messages(), [], "without a folder there is no project");
});

test("a change in the settings or the folders shows at once, and the views hear only of changes", async (t) => {
  const host = openShop(t, undefined);
  host.publish();
  assert.deepEqual(host.messages(), [], "nothing is expected");
  host.configure({ expectedPorts: { 3000: "Shop" } }, SHOP);
  assert.deepEqual(host.lines(), ["3000 Shop missing"]);
  for (let i = 0; i < 3; i++) host.publish();
  host.configure({ leftoverHours: 5 });
  assert.equal(host.messages().length, 1);
  host.configure({ expectedPorts: {} }, SHOP);
  assert.deepEqual([host.messages().length, host.expected()], [2, []]);
});

test("a view that opens later is told what is expected before it draws the first vessel", async (t) => {
  const host = openShop(t, { 3000: "Shop" });
  host.publish();
  const { messages } = host.view;
  messages.length = 0;
  host.view.webview.send({ type: "ready" });
  const types = messages.map(({ type }) => type);
  assert.ok(types.indexOf("expected") >= 0 && types.indexOf("expected") < types.indexOf("snapshot"), types.join());
});

test("the inspector leads to the setting, in the folder that it belongs to", async (t) => {
  // The settings of a window with several folders do not show what the folders expect. VS Code asks for one of them.
  for (const [workspaceFile, command] of [[undefined, "openWorkspaceSettings"], ["/work/both.code-workspace", "openFolderSettings"]]) {
    const host = openShop(t, undefined, { workspaceFile });
    await host.send({ type: "openExpected" });
    assert.deepEqual(host.executed.at(-1), [`workbench.action.${command}`, { query: "harbour.expectedPorts" }]);
  }
  const none = openShop(t, undefined, { folders: undefined });
  await none.send({ type: "openExpected" });
  assert.deepEqual(none.executed, []);
  assert.match(none.notices.at(-1).join(), /^info,Open a folder first/);
});

test("VS Code's settings editor takes the same ports, as a table for each folder", () => {
  const setting = manifest.contributes.configuration.properties["harbour.expectedPorts"];
  assert.deepEqual([setting.type, setting.scope, setting.default, setting.additionalProperties], ["object", "resource", {}, false]);
  const [[pattern, name], ...more] = Object.entries(setting.patternProperties);
  assert.deepEqual([name.type, more], ["string", []]);
  const isPort = new RegExp(pattern);
  for (let port = -5; port < 70_000; port++) assert.equal(isPort.test(String(port)), port >= 1 && port <= 65535, String(port));
  for (const text of ["", "03000", "3000 ", "x3000", "3e3"]) assert.ok(!isPort.test(text), text);
});
