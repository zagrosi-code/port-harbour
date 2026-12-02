#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cargoBinaryCandidates, getPlatformPackage, platformTargets } from "./platforms.mjs";

export function stagePlatformBinary({ root = process.cwd(), target, source } = {}) {
  if (!target) {
    throw new Error(`Missing target. Expected one of: ${platformTargets.join(", ")}`);
  }

  const config = getPlatformPackage(target);
  const candidates = source
    ? [path.resolve(root, source)]
    : cargoBinaryCandidates(root, target);
  // A host can have both a native release and a target-triple release.
  // Package the most recently built candidate and prefer the explicit target on ties.
  let sourcePath;
  let newest = -Infinity;
  for (const candidate of candidates) {
    const stat = fs.statSync(candidate, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.mtimeMs > newest) {
      sourcePath = candidate;
      newest = stat.mtimeMs;
    }
  }

  if (!sourcePath) {
    throw new Error(
      [
        `Missing Rust scanner binary for ${target}.`,
        `Build it with: cd rust && cargo build --release --target ${config.rustTarget}`,
        "Checked:",
        ...candidates.map((candidate) => `  - ${candidate}`)
      ].join("\n")
    );
  }

  const binDir = path.join(root, "bin");
  const resolvedSourcePath = path.resolve(sourcePath);
  fs.mkdirSync(binDir, { recursive: true });

  const destinationPath = path.join(binDir, config.extensionBinary);
  if (resolvedSourcePath !== path.resolve(destinationPath)) {
    const tempDir = fs.mkdtempSync(path.join(binDir, ".stage-"));
    try {
      const staged = path.join(tempDir, config.extensionBinary);
      fs.copyFileSync(sourcePath, staged);
      if (!config.extensionBinary.endsWith(".exe")) fs.chmodSync(staged, 0o755);
      fs.renameSync(staged, destinationPath);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  } else if (!config.extensionBinary.endsWith(".exe")) {
    fs.chmodSync(destinationPath, 0o755);
  }

  return { sourcePath, destinationPath };
}

function parseArgs(argv) {
  const [target, ...rest] = argv;
  const sourceIndex = rest.indexOf("--source");
  if (sourceIndex >= 0 && !rest[sourceIndex + 1]) {
    throw new Error("--source requires a scanner path");
  }
  const source = sourceIndex >= 0 ? rest[sourceIndex + 1] : undefined;
  return { target, source };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = stagePlatformBinary(parseArgs(process.argv.slice(2)));
    console.log(`staged ${result.sourcePath} -> ${result.destinationPath}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
