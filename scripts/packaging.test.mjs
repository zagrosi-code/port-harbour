import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cargoBinaryCandidates, getPlatformPackage, hostVsixTarget, platformTargets } from "./platforms.mjs";
import { stagePlatformBinary } from "./stage-platform-binary.mjs";

test("staging one target preserves the other scanners, including after a failed replacement", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "port harbour "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "built scanner");
  fs.writeFileSync(source, "macOS");
  const mac = stagePlatformBinary({ root, target: "darwin-arm64", source });
  fs.writeFileSync(source, "Linux");
  const linux = stagePlatformBinary({ root, target: "linux-x64", source });

  assert.equal(fs.readFileSync(mac.destinationPath, "utf8"), "macOS");
  assert.equal(fs.readFileSync(linux.destinationPath, "utf8"), "Linux");
  assert.throws(() => stagePlatformBinary({ root, target: "linux-x64", source: root }));
  assert.equal(fs.readFileSync(linux.destinationPath, "utf8"), "Linux");
});

test("only a native build may use the target-independent Cargo output", () => {
  const native = hostVsixTarget();
  assert.equal(native, [process.platform, process.arch].join("-"));
  for (const target of ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"]) {
    const candidates = cargoBinaryCandidates("repo", target);
    assert.equal(candidates.length, target === native ? 2 : 1);
    assert.ok(candidates[0].includes(getPlatformPackage(target).rustTarget));
  }
  assert.throws(() => getPlatformPackage("toString"), /Unknown VS Code target/);
});

test("a fresh native release wins over an older target-triple build", (t) => {
  const target = hostVsixTarget();
  if (!platformTargets.includes(target)) return t.skip("Host has no native VSIX target");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "port harbour builds "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [triple, native] = cargoBinaryCandidates(root, target);
  for (const file of [triple, native]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, path.basename(path.dirname(path.dirname(file))));
  }
  fs.utimesSync(triple, 1, 1);
  assert.equal(stagePlatformBinary({ root, target }).sourcePath, native);
  fs.utimesSync(native, 0, 0);
  assert.equal(stagePlatformBinary({ root, target }).sourcePath, triple);
});
