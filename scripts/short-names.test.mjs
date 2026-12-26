// A long name is cut between two characters, never in the middle of one that takes two places, such as an emoji.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { folder, loadModule, openShop } from "./expected.mjs";

const { plainText, truncate } = await loadModule("src/text.ts");
const SHIP = "\u{1F6A2}";

test("a shortened text is whole wherever it is cut, and never longer than it may be", () => {
  const text = `Shop ${SHIP}${SHIP} of ${SHIP} é日${SHIP}`;
  for (let longest = 1; longest < text.length; longest++) {
    const short = truncate(text, longest);
    assert.ok(short.isWellFormed() && short.endsWith("…") && text.startsWith(short.slice(0, -1)), short);
    // At most the place of one half stays empty.
    assert.ok(short.length === longest || short.length === longest - 1, `${short} at ${longest}`);
  }
  assert.equal(truncate(text, text.length), text);
  assert.equal(plainText(SHIP.repeat(4), 7), `${SHIP.repeat(3)}…`);
  assert.equal(plainText(SHIP.repeat(4), 6), `${SHIP.repeat(2)}…`);
});

test("the settings get no half of a character from the name of a service or a package", async (t) => {
  const name = `${"x".repeat(38)}${SHIP}yy`;
  const root = folder("short", "names");
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name, scripts: { dev: "vite --port 3000" } }));
  const host = openShop(t, undefined, { folders: [root], pick: (items) => items });
  await host.command("harbour.suggestPorts");
  assert.deepEqual(host.updates.map(({ value }) => value), [{ 3000: `${"x".repeat(38)}…` }]);
  assert.deepEqual(host.expected().map(({ label }) => label), [`${"x".repeat(38)}…`]);
});
