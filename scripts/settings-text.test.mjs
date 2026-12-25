// What is ticked gets into the settings of a folder, and everything else in that file stays, its comments too.
import assert from "node:assert/strict";
import fs from "node:fs";
import { open, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { folder, loadModule, openShop } from "./expected.mjs";

const { withEntries } = await loadModule("src/settingsText.ts");
const KEY = "harbour.expectedPorts";
const ADDED = new Map([[4000, "api"], [5432, 'the "db"']]);
const NEW = { 4000: "api", 5432: 'the "db"' };

/** Reads a settings file as VS Code does, with another reader than the one under test. */
function read(text) {
  const { config, error } = ts.parseConfigFileTextToJson("settings.json", text);
  assert.equal(error, undefined, text);
  return config;
}

const lines = (...all) => all.join("\n");

test("new entries come after the others, and nothing else in the file changes", () => {
  for (const [what, before, after] of [
    ["comments", lines(
      "{", '  // "harbour.expectedPorts": { "1": "not this one" },', '  "editor.tabSize": 3, // three', '  "harbour.expectedPorts": {',
      "    // Why this port", '    "3000": "web" // The page', "    /* More to", "       come */", "  }", "}", ""
    ), lines(
      "{", '  // "harbour.expectedPorts": { "1": "not this one" },', '  "editor.tabSize": 3, // three', '  "harbour.expectedPorts": {',
      "    // Why this port", '    "3000": "web", // The page', "    /* More to", "       come */", '    "4000": "api",', '    "5432": "the \\"db\\""', "  }", "}", ""
    )],
    ["a comma at the end", lines("{", '\t"harbour.expectedPorts": {', '\t\t"9000": "z",', '\t\t"3000": "a",', "\t},", "}"),
      lines("{", '\t"harbour.expectedPorts": {', '\t\t"9000": "z",', '\t\t"3000": "a",', '\t\t"4000": "api",', '\t\t"5432": "the \\"db\\""', "\t},", "}")],
    ["one line", '{ "a": [{}, "}"], "harbour.expectedPorts": {"3000": "a, }"}, "b": {} }',
      '{ "a": [{}, "}"], "harbour.expectedPorts": {"3000": "a, }", "4000": "api", "5432": "the \\"db\\""}, "b": {} }'],
    ["nothing but a comment", lines("{", '  "harbour.expectedPorts": {', '    // "3000": "Web app"', "  }", "}"),
      lines("{", '  "harbour.expectedPorts": {', '    // "3000": "Web app"', '    "4000": "api",', '    "5432": "the \\"db\\""', "  }", "}")],
    ["nothing at all", '{"harbour.expectedPorts":{}}', '{"harbour.expectedPorts":{"4000": "api", "5432": "the \\"db\\""}}'],
    ["lines of Windows and its mark at the start", '\uFEFF{\r\n  "harbour.expectedPorts": {\r\n    "3000": "a"\r\n  }\r\n}\r\n',
      '\uFEFF{\r\n  "harbour.expectedPorts": {\r\n    "3000": "a",\r\n    "4000": "api",\r\n    "5432": "the \\"db\\""\r\n  }\r\n}\r\n'],
    ["the name of the setting elsewhere", lines("{", `  "x": { "${KEY}": { "1": "x" } },`, `  "y": "${KEY}",`, `  "${KEY}": {`, '    "odd": [1, { "a": null, }, ],', "  }", "}"),
      lines("{", `  "x": { "${KEY}": { "1": "x" } },`, `  "y": "${KEY}",`, `  "${KEY}": {`, '    "odd": [1, { "a": null, }, ],', '    "4000": "api",', '    "5432": "the \\"db\\""', "  }", "}")]
  ]) {
    const known = read(before.replace("\uFEFF", ""))[KEY];
    const changed = withEntries(before, KEY, ADDED);
    assert.equal(changed, after, what);
    assert.deepEqual(read(changed.replace("\uFEFF", "")), { ...read(before.replace("\uFEFF", "")), [KEY]: { ...known, ...NEW } }, what);
  }
});

test("a file that cannot be extended with certainty is left to VS Code", () => {
  for (const [what, text] of [
    ["no such setting", '{ "a": 1 }'], ["nothing", ""], ["another kind of value", `{ "${KEY}": ["3000"] }`],
    ["no end", `{ "${KEY}": { "3000": "web"`], ["something wrong elsewhere", `{ "${KEY}": { "3000": "web" } "b": 1 }`],
    ["a text without an end", `{ "${KEY}": { "3000": "web" }, "b": "c }`], ["a comment without an end", `{ "${KEY}": { "3000": "web" } } /* and`],
    ["not at the top", `{ "a": { "${KEY}": { "3000": "web" } } }`], ["a port with something else than a name", `{ "${KEY}": { "4000": 5 } }`]
  ]) assert.equal(withEntries(text, KEY, ADDED), undefined, what);
});

test("a port that has a name in the file keeps it, and gets no second entry", () => {
  const own = `{ "${KEY}": { "4000": "My API" } }`;
  assert.equal(withEntries(own, KEY, ADDED), `{ "${KEY}": { "4000": "My API", "5432": "the \\"db\\"" } }`);
  assert.equal(withEntries(own, KEY, new Map([[4000, "api"]])), own);
});

const NOTED = `{\n  "${KEY}": {\n    // Why this port\n    "3000": "web"\n  }\n}\n`;

/** A project with a script for port 4000 and with this settings file. Gives the paths of both. */
function project(name, settings) {
  const root = folder("settings", name);
  const file = path.join(folder("settings", name, ".vscode"), "settings.json");
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "api", scripts: { dev: "vite --port 4000" } }));
  if (settings !== undefined) fs.writeFileSync(file, settings);
  return { root, file };
}

/** Ticks every suggestion for these projects, of whose settings VS Code knows `expectedPorts`. */
async function tick(t, roots, expectedPorts, options) {
  const host = openShop(t, undefined, {
    folders: roots, folderSettings: Object.fromEntries(roots.map((root) => [root, { expectedPorts }])), pick: (items) => items, ...options
  });
  await host.command("harbour.suggestPorts");
  return host;
}

test("a ticked port joins the entries in the file of its folder, and their comments stay", async (t) => {
  const projects = [project("one", NOTED), project("two", NOTED)];
  const host = await tick(t, projects.map(({ root }) => root), { 3000: "web" }, { documents: [{ uri: { fsPath: projects[0].file }, isDirty: false }] });
  for (const { file } of projects) assert.equal(fs.readFileSync(file, "utf8"), NOTED.replace('"web"', '"web",\n    "4000": "api"'));
  assert.deepEqual([host.updates, host.notices], [[], [["status", "Expecting 2 more ports"]]]);
});

test("VS Code writes the setting itself where that loses nothing, or where it has to say what is wrong", async (t) => {
  const known = { 3000: "web" };
  for (const [what, settings, expectedPorts, options] of [
    ["no file", undefined, undefined], ["no such setting", '{ "a": 1 } // x', undefined],
    ["no UTF-8", Buffer.concat([Buffer.from(NOTED), Buffer.from([0x2f, 0x2f, 0xff])]), known],
    ["unsaved changes", NOTED, known, (file) => ({ documents: [{ uri: { fsPath: file }, isDirty: true }] })],
    ["a port with something else than a name", `{ "${KEY}": { "4000": 5 } }`, { 4000: 5 }]
  ]) {
    const { root, file } = project(what, settings);
    const { updates } = await tick(t, [root], expectedPorts, options?.(file));
    assert.deepEqual(updates.map(({ value }) => value), [{ ...expectedPorts, 4000: "api" }], what);
    if (settings !== undefined) assert.deepEqual(fs.readFileSync(file), Buffer.from(settings), what);
  }
  const { root, file } = project("a folder in place of the file");
  fs.mkdirSync(file);
  assert.equal((await tick(t, [root], known)).updates.length, 1);
});

test("what is new in the file stays, though VS Code has not read it yet", async (t) => {
  const newer = NOTED.replace('"web"', '"Shop",\n    "8000": "Docs"');
  const { root, file } = project("newer", newer);
  const host = await tick(t, [root], { 3000: "web" });
  assert.equal(fs.readFileSync(file, "utf8"), newer.replace('"Docs"', '"Docs",\n    "4000": "api"'));
  assert.deepEqual(host.updates, []);
});

test("a write that fails is told, and leaves the file as it was", async (t) => {
  const { root, file } = project("full", NOTED);
  const host = await tick(t, [root], { 3000: "web" }, {
    disk: {
      // On a full disk a file gets no more room than it has, and one that is emptied loses that.
      async writeFile(at, data, { flag = "w" } = {}) {
        const handle = await open(at, flag);
        const { size } = await handle.stat();
        await handle.write(Buffer.from(data).subarray(0, size));
        await handle.close();
        if (data.length > size) throw new Error("ENOSPC: no space left on device, write");
      }
    }
  });
  assert.equal(fs.readFileSync(file, "utf8"), NOTED);
  assert.deepEqual([host.updates, host.notices], [[], [["error", `${KEY} was not changed: ENOSPC: no space left on device, write`]]]);
});

test("a file that somebody else makes longer at the same moment can still be read", async (t) => {
  const { root, file } = project("raced", NOTED);
  await tick(t, [root], { 3000: "web" }, {
    disk: {
      async writeFile(at, ...rest) {
        fs.writeFileSync(at, NOTED.replace("{\n", `{\n  "editor.rulers": [${"80, ".repeat(20)}],\n`));
        await writeFile(at, ...rest);
      }
    }
  });
  assert.deepEqual(read(fs.readFileSync(file, "utf8"))[KEY], { 3000: "web", 4000: "api" });
});

test("a file that has the setting twice is not changed, for VS Code reads the last one and writes the first", async (t) => {
  for (const [first, last] of [['{ "3000": "web" }', '{ "5432": "db" }'], ["{}", "{}"], ['{ "3000": "web" }', "null"], ["5", '{ "4000": 5 }']]) {
    const text = `{ "${KEY}": ${first}, "editor.tabSize": 2, "${KEY}": ${last} }`;
    const { root, file } = project("twice", text);
    const host = await tick(t, [root], JSON.parse(last) ?? undefined);
    assert.deepEqual([fs.readFileSync(file, "utf8"), host.updates], [text, []], text);
    assert.deepEqual(host.notices.at(-1), ["error", `${KEY} was not changed: it stands in the file more than once`], text);
  }
});

test("a port that has been written meanwhile is not written again", async (t) => {
  const { root } = project("meanwhile");
  const host = openShop(t, undefined, {
    folders: [root],
    pick(items) {
      host.configure({ expectedPorts: { 4000: "My API" } }, root);
      return items;
    }
  });
  await host.command("harbour.suggestPorts");
  assert.deepEqual([host.picks.length, host.updates], [1, []]);
});
