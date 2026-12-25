import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { carried, noticesOf } from "./notices.mjs";
import { packagePlatformVsix } from "./package-platform-vsix.mjs";
import { getPlatformPackage, platformTargets } from "./platforms.mjs";

/** Each name with all the texts below it. */
function textsByName(notices) {
  const [, ...parts] = notices.split(`\n${"=".repeat(80)}\n`);
  const texts = new Map();
  for (let i = 0; i < parts.length; i += 2) {
    for (const name of parts[i].split("\n")) texts.set(name, (texts.get(name) ?? "") + parts[i + 1].trim());
  }
  return texts;
}

test("every package has the text of each crate that Cargo puts into its scanner", () => {
  for (const target of platformTargets) {
    const { rustTarget } = getPlatformPackage(target);
    // Another list than the one that the notices are made from.
    const tree = execFileSync("cargo", [
      "tree", "--locked", "--color", "never", "--target", rustTarget, "--edges", "normal", "--prefix", "none", "--format", "{p}"
    ], { cwd: "rust", encoding: "utf8" });
    const [scanner, ...crates] = new Set(tree.trim().split(/\r?\n/).map((line) => line.split(" ").slice(0, 2).join(" ")));
    assert.match(scanner, /^portharbour v/);
    assert.ok(crates.length > 50, `${crates.length} crates`);
    const texts = textsByName(noticesOf(target));
    // Some bring a few lines that only name the licence. Those alone would not do.
    assert.deepEqual(crates.filter((crate) => !(texts.get(crate.replace(" v", " "))?.length > 500)), [], target);
  }
});

test("whatever the page and the extension are bundled from is named", () => {
  const maps = ["out/webview/assets/index.js.map", "out/extension.js.map"];
  for (const map of maps) assert.ok(fs.existsSync(map), `${map} is missing: run \`npm run build\` first`);
  const sources = maps.flatMap((map) => JSON.parse(fs.readFileSync(map, "utf8")).sources);
  const bundled = sources.map((source) => /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source.replaceAll("\\", "/"))?.[1]).filter(Boolean);
  assert.ok(bundled.includes("react-dom"), "the map names what is in the page");
  const names = [...textsByName(noticesOf("linux-x64")).keys()].map((name) => name.split(" ")[0]);
  // The bundlers leave a few lines of their own.
  for (const name of new Set([...bundled, "vite", "rolldown", "esbuild"])) assert.ok(names.includes(name), name);
});

test("no text is kept by hand for longer than somebody needs it", () => {
  const all = platformTargets.flatMap((target) => carried(target));
  const kept = new Set(all.flatMap(({ byHand }) => byHand ?? []));
  assert.deepEqual([...kept].sort(), fs.readdirSync("scripts/notices").sort());
});

test("a dependency without a licence text stops the packaging and is named", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "port harbour notices "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, text = "") => {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const crate = (name) => `[package]\nname = "${name}"\nversion = "1.0.0"\nedition = "2021"\n`;
  put("rust/Cargo.toml", `${crate("scanner")}\n[dependencies]\nbare-crate = { path = "bare" }\n`);
  put("rust/Cargo.lock", `version = 4\n
[[package]]\nname = "bare-crate"\nversion = "1.0.0"\n
[[package]]\nname = "scanner"\nversion = "1.0.0"\ndependencies = [\n "bare-crate",\n]\n`);
  put("rust/bare/Cargo.toml", crate("bare-crate"));
  for (const file of ["rust/src/main.rs", "rust/bare/src/lib.rs"]) put(file);
  const lock = (packages) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...packages } });
  put("package-lock.json", lock({ "node_modules/only-for-tests": { version: "3.0.0", dev: true } }));
  put("webview-ui/package-lock.json", lock({ "node_modules/@bare/package": { version: "2.0.0", license: "MIT" } }));
  put("webview-ui/node_modules/@bare/package/index.js");
  put("rust/target/x86_64-unknown-linux-gnu/release/portharbour");

  const target = "linux-x64";
  const pack = () => packagePlatformVsix({ root, target });
  assert.throws(pack, /bare-crate 1\.0\.0 brings no licence text/);
  put("rust/bare/LICENSE", "\n");
  assert.throws(pack, /bare-crate 1\.0\.0 brings no licence text/, "an empty file is none");
  put("rust/bare/LICENSE", "The crate may be used.\r\n");
  assert.throws(pack, /@bare\/package 2\.0\.0 brings no licence text/);
  put("webview-ui/node_modules/@bare/package/license.md", "The package may be used.\n");
  assert.deepEqual(carried(target, root).map(({ name, texts }) => [name, texts]), [
    ["bare-crate", ["The crate may be used."]], ["@bare/package", ["The package may be used."]]
  ]);
  assert.equal(fs.existsSync(path.join(root, "bin")), false, "no scanner was replaced before that was clear");
});
