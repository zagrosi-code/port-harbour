// `portharbour check` in a terminal says the same as the harbour. The scanner's own tests read these tables too.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { SHOP, folder, loadModule, openShop } from "./expected.mjs";
import { flush, listenerAt } from "./extension-host.mjs";

const table = (name) => JSON.parse(fs.readFileSync(`rust/tests/${name}.json`, "utf8"));
const { files, values } = table("settings");
const { folders, files: texts, links, compared, servers } = table("projects");
const { withEntries } = await loadModule("src/settingsText.ts");
const { serverLabel } = await loadModule("src/log.ts");

const KEY = "harbour.expectedPorts";
const place = path.resolve(SHOP, "../..");
const at = (name) => path.join(place, ...name.split("/"));

/** What the harbour takes from a value of the setting, and what it says about the rest. */
async function read(t, value) {
  const host = openShop(t, value);
  await flush();
  const told = host.notices.filter(([kind]) => kind === "warning").map(([, text]) => text);
  assert.ok(told.length < 2, told.join());
  // A page shows half a character as a sign of its own.
  return { ports: host.expected().map(({ port, label }) => [port, label.toWellFormed()]), left_out: told[0] ?? null };
}

const warning = (left_out) => (left_out ? `Left out of ${KEY}: ${left_out}.` : null);

test("a settings file says the same to the scanner as to the extension", async (t) => {
  for (const { is, text, ports, left_out } of files) {
    // Nothing is missing from what has been read already, so the text stays as it is. Without the setting there is no place.
    assert.equal(withEntries(text, KEY, new Map(ports ?? [[1, "x"]])), ports && text.includes(KEY) ? text : undefined, is);
    if (!ports) continue;
    const { config } = ts.parseConfigFileTextToJson("settings.json", text);
    assert.deepEqual(await read(t, config[KEY]), { ports, left_out: warning(left_out) }, is);
  }
});

test("the same ports and names get out of a value, and the same is said about the rest", async (t) => {
  for (const { is, value, ports, left_out } of values) {
    assert.deepEqual(await read(t, value), { ports, left_out: warning(left_out) }, is);
  }
});

test("a server belongs to the same project for both", async (t) => {
  for (const name of folders) folder(...name.split("/"));
  for (const [name, text] of Object.entries(texts)) {
    folder(...path.posix.dirname(name).split("/"));
    fs.writeFileSync(at(name), text.replace("{place}", place));
  }
  for (const [name, target] of Object.entries(links)) fs.symlinkSync(at(target), at(name), "dir");
  const cases = [
    ...compared.map(({ is, open, root, state }) =>
      ({ is, open, state, who: "Vite · shop", rows: [{ pid: 7, framework: "Vite", project: "shop", project_root: root }] })),
    ...servers.map((each) => ({ open: "work/shop", ...each }))
  ];
  for (const { is, open, rows, state, who } of cases) {
    const host = openShop(t, {}, { folders: [at(open)], folderSettings: { [at(open)]: { expectedPorts: { 3000: "" } } } });
    const line = await host.see(...rows.map(({ project_root, ...row }) =>
      listenerAt(3000, { ...row, ...(project_root && { project_root: at(project_root) }), ...((row.proto || row.state) && { clients: undefined }) })));
    assert.deepEqual(line, [`3000 ${state}`], is);
    const { by } = host.expected()[0].now;
    assert.equal(by ? serverLabel(by) : null, who, is);
  }
});
