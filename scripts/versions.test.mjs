// A release has one version, and several files say which.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { hostVsixTarget } from "./platforms.mjs";

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
/** The only scanner that the repository holds. */
const SCANNER = "bin/portharbour-darwin-arm64";

test("every file that says which version this is says the same", () => {
  for (const [file, place] of [
    ["package-lock.json", /^  "version": "(.+)"/m],
    ["package-lock.json", /^      "version": "(.+)"/m],
    ["webview-ui/package.json", /^  "version": "(.+)"/m],
    ["webview-ui/package-lock.json", /^  "version": "(.+)"/m],
    ["webview-ui/package-lock.json", /^      "version": "(.+)"/m],
    ["rust/Cargo.toml", /^version = "(.+)"/m],
    ["rust/Cargo.lock", /^name = "portharbour"\r?\nversion = "(.+)"/m],
    ["CHANGELOG.md", new RegExp(`^## (${RegExp.escape(version)}) `, "m")]
  ]) assert.equal(fs.readFileSync(file, "utf8").match(place)?.[1], version, `${file}, ${place}`);
});

test("the scanner in bin/ is of this version", (t) => {
  if (hostVsixTarget() !== "darwin-arm64") return t.skip("It runs only on a Mac with Apple silicon");
  assert.equal(execFileSync(SCANNER, ["--version"], { encoding: "utf8" }).trim(), `portharbour ${version}`);
});

test("the scanner in bin/ names no folder of the computer that built it", () => {
  const homes = new Set(fs.readFileSync(SCANNER, "latin1").match(/\/Users\/\w+/g));
  assert.equal(homes.size, 0, `A package made here leaves its own in that place. "git checkout ${SCANNER}" brings it back.`);
});
