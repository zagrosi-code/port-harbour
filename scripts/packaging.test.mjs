import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { noticesOf } from "./notices.mjs";
import { packagePlatformVsix } from "./package-platform-vsix.mjs";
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

/** All that a package holds, beside the scanner of its system. vsce gives three of them another name. */
const NEEDED = [
  "LICENSE.txt", "assets/harbour-activity.svg", "assets/icon.png", "changelog.md", "out/NOTICES-rust.html", "out/NOTICES.txt",
  "out/extension.js", "out/webview/assets/index.css", "out/webview/assets/index.js", "out/webview/assets/quay-bold.woff",
  "out/webview/assets/quay-print-bold.woff", "out/webview/assets/quay-print.woff", "out/webview/assets/quay.woff",
  "out/webview/index.html", "package.json", "readme.md"
];

test("a package holds what its user needs, and nothing that lies beside it", (t) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "port harbour package ")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, text = "") => {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const list = fs.readFileSync(".vscodeignore", "utf8");
  // Whatever the list names is there, so a file that is named without need shows up too.
  for (const [, file] of list.matchAll(/^!(.+?)\r?$/gm)) put(file);
  for (const file of [
    ".claude/CLAUDE.md", ".claude/worktrees/other/out/extension.js", ".env", ".github/workflows/ci.yml", ".npmrc", "CLAUDE.md",
    "assets/draft.png", "bin/portharbour-darwin-arm64", "bin/portharbour-win32-x64.exe",
    "dist/old.vsix", "docs/screenshots/harbour.png", "node_modules/private/index.js", "notes.md", "out/draft.js",
    "out/extension.js.map", "out/webview/assets/index.js.map", "out/webview/draft.html", "rust/src/main.rs",
    "rust/target/x86_64-unknown-linux-gnu/release/portharbour", "src/extension.ts"
  ]) put(file);
  put(".vscodeignore", list);
  // Its scripts would build the page and the extension first.
  put("package.json", JSON.stringify({ ...JSON.parse(fs.readFileSync("package.json", "utf8")), scripts: {} }));
  fs.mkdirSync(path.join(root, "node_modules", "@vscode"));
  fs.symlinkSync(path.resolve("node_modules/@vscode/vsce"), path.join(root, "node_modules", "@vscode", "vsce"), "junction");
  const files = filesIn(packagePlatformVsix({ root, target: "linux-x64", sources: process.cwd() }));
  assert.deepEqual(files.sort(), [
    "[Content_Types].xml", "extension.vsixmanifest", ...[...NEEDED, "bin/portharbour-linux-x64"].map((file) => `extension/${file}`)
  ].sort());
  // They were empty before.
  const notices = (file) => fs.readFileSync(path.join(root, "out", file), "utf8");
  assert.equal(notices("NOTICES.txt"), noticesOf("linux-x64"));
  assert.match(notices("NOTICES-rust.html"), /Rust Standard Library/);
});

/** The names in a ZIP file, from the directory at its end. */
function filesIn(archive) {
  const zip = fs.readFileSync(archive);
  const end = zip.lastIndexOf("PK\x05\x06");
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    const [name, extra, comment] = [28, 30, 32].map((place) => zip.readUInt16LE(at + place));
    const text = zip.toString("utf8", at + 46, at + 46 + name);
    at += 46 + name + extra + comment;
    return text;
  });
}

test("whatever the page is built of goes into the package", (t) => {
  const page = "out/webview";
  if (!fs.existsSync(page)) return t.skip("The page is not built yet");
  const built = fs.readdirSync(page, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => path.join(parentPath, name).replaceAll(path.sep, "/"));
  assert.deepEqual(built.filter((file) => !file.endsWith(".map") && !NEEDED.includes(file)), []);
});
