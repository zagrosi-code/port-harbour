// The notices of whatever a package holds that others wrote. They are made from what Cargo and npm list for its system, and from
// the texts that these dependencies bring along.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getPlatformPackage } from "./platforms.mjs";

/** The texts for dependencies that bring none, by the repository that they name. */
const BY_HAND = {
  "https://github.com/DoumanAsh/clipboard-win": "clipboard-win.txt",
  "https://github.com/madsmtm/objc2": "objc2.txt"
};

/** They only build the page and the extension, but leave a few lines of their own in there. */
const BUNDLERS = ["vite", "rolldown", "esbuild"];

const RUST_LIBRARY = "NOTICES-rust.html";

/** Writes the notices for the package of one system into `folder`. */
export function writeNotices({ target, sources, folder }) {
  const notices = noticesOf(target, sources);
  const rust = path.join(run("rustc", ["--print", "sysroot"], sources).trim(), "share", "doc", "rust", "COPYRIGHT-library.html");
  if (!fs.existsSync(rust)) throw new Error(`This Rust came without the notices of its library. rustup installs one that has ${rust}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "NOTICES.txt"), notices);
  fs.copyFileSync(rust, path.join(folder, RUST_LIBRARY));
}

/** All notices for the package of one system but those of Rust's own library. */
export function noticesOf(target, sources = process.cwd()) {
  const all = carried(target, sources);
  // Many have the same text.
  const owners = new Map();
  for (const { name, version, texts } of all) {
    for (const text of texts) owners.set(text, [...(owners.get(text) ?? []), `${name} ${version}`]);
  }
  const list = (isCrate) => all.filter((one) => one.isCrate === isCrate)
    .map(({ name, version, license }) => `  ${name} ${version}${license ? ` (${license})` : ""}\n`).join("");
  const line = "=".repeat(80);
  return `Port Harbour is under the licence in LICENSE.txt. This package also holds the work of others.

The scanner, ${getPlatformPackage(target).extensionBinary}, is built with these crates, and with Rust's own library, whose notices are in
${RUST_LIBRARY}:

${list(true)}
The page and the extension are built with these packages and hold parts of them:

${list(false)}
Their texts follow, each below the names that it belongs to.
${[...owners].map(([text, names]) => `\n${line}\n${names.join("\n")}\n${line}\n\n${text}\n`).join("")}`;
}

/** What the package of one system holds, with the texts of each. */
export function carried(target, sources = process.cwd()) {
  return [...crates(target, sources), ...npmPackages(sources, "webview-ui"), ...npmPackages(sources, ".")].map(withTexts);
}

/** The crates that Cargo puts into the scanner of one system. */
function crates(target, sources) {
  const { packages, resolve } = JSON.parse(run("cargo", [
    "metadata", "--locked", "--format-version", "1", "--filter-platform", getPlatformPackage(target).rustTarget
  ], path.join(sources, "rust")));
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  // This grows while it is read.
  const found = new Set([resolve.root]);
  for (const id of found) {
    for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) {
      // The others only help to build or to test it.
      if (kinds.some(({ kind }) => kind === null)) found.add(pkg);
    }
  }
  found.delete(resolve.root);
  return packages.filter(({ id }) => found.has(id)).map(({ name, version, license, repository, manifest_path: manifest }) => (
    { isCrate: true, name, version, license, repository, folder: path.dirname(manifest) }
  ));
}

/** The packages that npm installs in one place for more than building and testing. */
function npmPackages(sources, place) {
  const { packages } = JSON.parse(fs.readFileSync(path.join(sources, place, "package-lock.json"), "utf8"));
  return Object.entries(packages).flatMap(([folder, { version, license, dev }]) => {
    const name = folder.split("node_modules/").at(-1);
    if (!name || (dev && !BUNDLERS.includes(name))) return [];
    return { isCrate: false, name, version, license, folder: path.join(sources, place, folder) };
  });
}

function withTexts(dependency) {
  const { name, version, repository, folder } = dependency;
  const files = fs.readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(entry.name));
  const texts = files.map((file) => read(path.join(folder, file.name))).filter(Boolean);
  const byHand = texts.length ? undefined : BY_HAND[repository];
  if (byHand) texts.push(read(path.join(import.meta.dirname, "notices", byHand)));
  if (!texts.length) {
    throw new Error(`${name} ${version} brings no licence text. If its repository has one, keep that in scripts/notices`);
  }
  return { ...dependency, texts, byHand };
}

function read(file) {
  // What Vite adds is for those who hand on all of Vite.
  const [text] = fs.readFileSync(file, "utf8").split("\n# Licenses of bundled dependencies");
  return text.replaceAll("\r\n", "\n").replace(/^\s*\n/, "").trimEnd();
}

function run(program, args, cwd) {
  const { error, status, stdout, stderr } = spawnSync(program, args, { cwd, encoding: "utf8", maxBuffer: 2 ** 26 });
  if (error) throw new Error(`The notices need ${program}: ${error.message}`);
  if (status !== 0) throw new Error(`${program} ${args[0]} failed:\n${stderr}`);
  return stdout;
}
