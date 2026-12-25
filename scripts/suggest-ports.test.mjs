// The ports that the palette suggests from the files of a project. It reads them, and runs nothing of what they say.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import * as fsPromises from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { BLOG, folder, loadModule, openShop, serverOf, until } from "./expected.mjs";
import { flush } from "./extension-host.mjs";

const WORKSPACE_FOLDER = 3;
const dev = (port) => ({ scripts: { dev: `vite --port ${port}` } });

/** A project with these files, by their paths in it. A file that is no text becomes JSON. */
function project(name, files) {
  const root = folder("suggested", name);
  for (const [file, content] of Object.entries(files)) {
    const at = path.join(root, file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}

/** Opens these folders, and ticks in the list what `tick` chooses. Without it the list is closed. */
async function suggest(t, roots, { tick, ...options } = {}) {
  const host = openShop(t, undefined, { folders: roots, pick: (items) => tick && items.filter(tick), ...options });
  await host.command("harbour.suggestPorts");
  await flush();
  const [{ items = [], options: shown = {} } = {}] = host.picks;
  return Object.assign(host, { items, shown, ports: items.map(({ label }) => Number(label)) });
}

const SHOP = {
  "package.json": { name: "@shop/web", scripts: { dev: "vite --port 3000", storybook: "storybook dev -p 6006", build: "vite build" } },
  "compose.yaml": 'services:\n  db:\n    ports:\n      - "5432:5432"\n  web:\n    ports: ["3000:80"]\n',
  "apps/api/package.json": { name: "@shop/api", scripts: { dev: "PORT=4000 node ." } }
};

test("the palette lists what scripts and Compose files say, and adds only what is ticked", async (t) => {
  const root = project("shop", SHOP);
  const host = await suggest(t, [root], { tick: ({ label }) => ["3000", "5432"].includes(label) });
  assert.deepEqual(host.items.map(({ label, description, detail, picked }) => [label, description, detail, Boolean(picked)]), [
    ["3000", "web", "compose.yaml, package.json", false], ["4000", "api", "apps/api/package.json", false],
    ["5432", "db", "compose.yaml", false], ["6006", "web storybook", "package.json", false]
  ]);
  assert.equal(host.shown.canPickMany, true);
  assert.deepEqual(host.updates, [
    { folder: root, key: "expectedPorts", value: { 3000: "web", 5432: "db" }, target: WORKSPACE_FOLDER }
  ]);
  assert.deepEqual(host.lines(), ["3000 web", "5432 db"], "and they are expected at once");
  assert.deepEqual([host.scans, host.dockerRuns, host.terminals, host.executed, host.tried, host.kills], [[], [], [], [], [], []], "nothing runs");
  assert.equal(host.children.length, 1, "but the scanner");
});

test("closing the list or ticking nothing writes nothing", async (t) => {
  const root = project("closed", SHOP);
  for (const tick of [undefined, () => false]) {
    const host = await suggest(t, [root], { tick });
    assert.equal(host.picks.length, 1);
    assert.deepEqual([host.updates, host.notices], [[], []]);
  }
});

test("what is expected already is not suggested, and stays as it is written", async (t) => {
  const root = project("known", SHOP);
  const own = { 3000: "My web app", "not a port": { odd: true } };
  const host = await suggest(t, [root], { tick: ({ label }) => label === "4000", folderSettings: { [root]: { expectedPorts: own } } });
  assert.deepEqual(host.ports, [4000, 5432, 6006]);
  assert.deepEqual(host.updates.map(({ value }) => value), [{ ...own, 4000: "api" }]);

  const all = { 3000: "", 4000: "", 5432: "", 6006: "" };
  const full = await suggest(t, [root], { folderSettings: { [root]: { expectedPorts: all } } });
  assert.deepEqual([full.picks, full.notices.map(([kind]) => kind)], [[], ["info"]]);
  assert.match(full.notices[0][1], /expected already/);
});

test("only what is the folder's own gets into its settings, and what was written meanwhile stays", async (t) => {
  const root = project("own", SHOP);
  const host = openShop(t, undefined, {
    folders: [root], settings: { expectedPorts: { 9000: "Mine everywhere" } },
    pick(items) {
      host.configure({ expectedPorts: { 8000: "Written meanwhile" } }, root);
      return items.slice(0, 1);
    }
  });
  await host.command("harbour.suggestPorts");
  assert.deepEqual(host.updates.map(({ value }) => value), [{ 8000: "Written meanwhile", 3000: "web" }]);
});

test("a setting that holds something else is not written over, and a write that fails is told", async (t) => {
  const root = project("odd", SHOP);
  for (const value of ["3000", [3000], 5]) {
    const host = await suggest(t, [root], { tick: () => true, folderSettings: { [root]: { expectedPorts: value } } });
    assert.deepEqual(host.updates, [], JSON.stringify(value));
    assert.match(host.notices.at(-1).join(), /^error,.*harbour\.expectedPorts/);
  }
  const host = await suggest(t, [root], { tick: () => true, update: () => { throw new Error("EACCES: permission denied"); } });
  assert.match(host.notices.at(-1).join(), /^error,.*EACCES: permission denied/);
});

test("the words of VS Code about a write that failed make no link, though they name the folder", async (t) => {
  const said = "Please open the '[Fix it](command:x) $(alert)' folder settings to correct errors/warnings in it and try again.";
  const host = await suggest(t, [project("broken", SHOP)], { tick: () => true, update: () => { throw new Error(said); } });
  const [kind, text] = host.notices.at(-1);
  assert.equal(kind, "error");
  assert.match(text, /harbour\.expectedPorts was not changed: Please open the .*Fix it.* and try again\.$/);
  assert.doesNotMatch(text, /\]\(|\$\(/);
});

test("several folders get their own suggestions and settings", async (t) => {
  const [shop, blog] = [project("one/shop", SHOP), project("one/blog", { "package.json": dev(3000) })];
  const host = await suggest(t, [shop, blog], { tick: ({ label }) => label === "3000" });
  assert.deepEqual(host.items.map(({ label, description }) => `${label} ${description}`), [
    "3000 blog · blog", "3000 web · shop", "4000 api · shop", "5432 db · shop", "6006 web storybook · shop"
  ]);
  assert.deepEqual(host.updates.map(({ folder, value }) => [folder, value]).sort(), [[blog, { 3000: "blog" }], [shop, { 3000: "web" }]]);
});

test("without a folder or without a port in it, the palette says so", async (t) => {
  for (const folders of [undefined, []]) {
    const { notices, picks } = await suggest(t, folders);
    assert.deepEqual([picks.length, notices.map(([kind]) => kind)], [0, ["info"]]);
    assert.match(notices[0][1], /Open a folder first/);
  }
  const { notices, offers, picks } = await suggest(t, [project("empty", { "package.json": { scripts: { dev: "vite" } } })]);
  assert.deepEqual([picks.length, notices.map(([kind]) => kind)], [0, ["info"]]);
  assert.match(notices[0][1], /No port/);
  assert.deepEqual(offers.at(-1), ["Open Setting"]);

  const remote = { scheme: "vscode-vfs", fsPath: folder("suggested", "empty"), toString: () => "vscode-vfs://github/shop" };
  assert.match((await suggest(t, [remote])).notices[0][1], /No port/, "a folder elsewhere is not read");
});

test("dependencies, build output, hidden folders and .env are passed over", async (t) => {
  const root = project("passed", {
    "package.json": dev(3000), "node_modules/vite/package.json": dev(3001), "vendor/x/package.json": dev(3002), "dist/package.json": dev(3003),
    "build/package.json": dev(3004), "target/x/package.json": dev(3005), "out/package.json": dev(3006), ".next/package.json": dev(3007),
    ".git/compose.yaml": "services:\n  x:\n    ports: [3008:80]\n", ".env": "PORT=3009\n", "apps/.env.local": "PORT=3010\n",
    "package.json.bak": dev(3011), "notcompose.yaml": "services:\n  x:\n    ports: [3012:80]\n",
    "apps/web/package.json": dev(3013), "docker-compose.dev.yml": "services:\n  x:\n    ports: [3014:80]\n",
    "docker-compose-ci.yaml": "services:\n  x:\n    ports: [3015:80]\n"
  });
  assert.deepEqual((await suggest(t, [root])).ports, [3000, 3013, 3014, 3015]);
});

test("no link is followed, and only what is a file is opened", async (t) => {
  const outside = project("outside", { "package.json": dev(3001), "secret.yaml": "services:\n  x:\n    ports: [3002:80]\n" });
  const root = project("linked", { "package.json": dev(3000) });
  fs.symlinkSync(outside, path.join(root, "linked"));
  fs.symlinkSync(path.join(outside, "secret.yaml"), path.join(root, "compose.yaml"));
  fs.symlinkSync(root, path.join(root, "again"));
  fs.mkdirSync(path.join(root, "docker-compose.yml"));
  // Whoever opens a pipe waits for ever. Windows has none in a folder.
  if (process.platform !== "win32") execFileSync("mkfifo", [path.join(root, "compose.yml")]);
  assert.deepEqual((await suggest(t, [root])).ports, [3000]);
});

test("an open folder that is itself a link is read", async (t) => {
  const link = path.join(folder("suggested"), "link-to-shop");
  fs.symlinkSync(project("behind", { "package.json": dev(3000) }), link);
  assert.deepEqual((await suggest(t, [link])).ports, [3000]);
});

test("a project that is too large is read in part, and the list says so", async (t) => {
  const whole = await suggest(t, [project("small", { "package.json": dev(3000) })]);
  assert.doesNotMatch(whole.shown.placeHolder, /left out/);
  const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`packages/p${i}/package.json`, dev(4000 + i)]));
  for (const [what, files, count] of [
    ["a huge file", { "package.json": dev(3000), "compose.yaml": `services:\n  x:\n    ports: [3001:80]\n${"#".repeat(256 * 1024)}` }, 1],
    ["many files", many, 100],
    ["many folders", { "package.json": dev(3000), ...Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`data/d${i}/x`, ""])) }, 1]
  ]) {
    const host = await suggest(t, [project(what, files)]);
    assert.equal(host.ports.length, count, what);
    assert.match(host.shown.placeHolder, /left out/, what);
  }
});

test("a project is read four folders deep, as the list says", async (t) => {
  const root = project("deep", { "package.json": dev(3000), "a/b/c/d/package.json": dev(3001), "a/b/c/d/e/package.json": dev(3002) });
  const { ports, shown } = await suggest(t, [root]);
  assert.deepEqual(ports, [3000, 3001]);
  assert.match(shown.placeHolder, /4 folders deep/);
});

/** Reads the package files of a project for this many milliseconds, and gives their names and whether something was left out. */
async function read({ ms, take = () => {}, disk }) {
  const { readProject } = await loadModule("src/projectFiles.ts", { "node:fs/promises": { ...fsPromises, ...disk } });
  const root = project("slow", SHOP);
  const names = [];
  const isPartial = await readProject(root, (name) => name === "package.json", performance.now() + ms, (file, text) => {
    names.push(file);
    take(text);
  });
  return [names, isPartial];
}

test("a disk that does not answer is waited for only until the time is over", async () => {
  assert.deepEqual(await read({ ms: 60_000 }), [["package.json", "apps/api/package.json"], false]);
  let asked = 0;
  const never = () => {
    asked++;
    return new Promise(() => {});
  };
  // The extension's own timer keeps no process running.
  const alive = setTimeout(() => {}, 60_000);
  for (const disk of [{ opendir: never }, { open: never }]) {
    assert.deepEqual(await read({ ms: 200, disk }), [[], true], Object.keys(disk).join());
  }
  assert.equal(asked, 2, "each of them was asked");
  clearTimeout(alive);
});

test("the time for a project also counts what it takes to make sense of its files", async (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  assert.deepEqual(await read({ ms: 5000, take: () => { clock += 4000; } }), [["package.json", "apps/api/package.json"], false]);
  assert.deepEqual(await read({ ms: 1000, take: () => { clock += 4000; } }), [["package.json"], true]);
});

test("nothing that a project calls itself makes an icon, a link or a second line", async (t) => {
  const root = project("rude $(eye)", {
    "package.json": { name: "[web](command:x)\n$(trash)\u202E", scripts: { "$(eye) [a](b)": "vite --port 3000" } },
    "a $(eye)/compose.yaml": "services:\n  $(eye)x:\n    ports: [3001:80]\n"
  });
  const host = await suggest(t, [root, project("second", {})], { tick: () => true });
  assert.deepEqual(host.ports, [3000, 3001]);
  for (const text of [...host.items.flatMap(({ label, description, detail }) => [label, description, detail]), ...Object.values(host.updates[0].value)]) {
    assert.doesNotMatch(text, /\$\(|\]\(|[\n\u202E]/, text);
  }
  assert.ok(Object.values(host.updates[0].value).every((label) => label.length <= 40));
});

test("the inspector opens the same list", async (t) => {
  const host = openShop(t, undefined, { folders: [project("inspected", SHOP)] });
  await host.send({ type: "suggestPorts" });
  await until(() => host.picks.length === 1);
});

test("a list that another one takes the place of leaves the keyboard to it", async (t) => {
  const root = project("twice", SHOP);
  const old = serverOf(BLOG, 4000, { started_at: 1 });
  for (const first of ["tidyUp", "suggestPorts"]) {
    const lists = [Promise.withResolvers(), Promise.withResolvers()];
    const host = openShop(t, undefined, { folders: [root], uptime: 1e6, pick: () => lists[host.picks.length - 1].promise });
    host.now = 1e9;
    host.publish(old);
    for (const [i, type] of [first, "suggestPorts"].entries()) {
      await host.send({ type });
      await until(() => host.picks.length === i + 1);
    }
    lists[0].resolve();
    await flush();
    assert.equal(host.view.shown, undefined, first);
    host.command("harbour.leaveList");
    lists[1].resolve();
    await until(() => host.view.shown);
  }
});
