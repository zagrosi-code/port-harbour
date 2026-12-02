#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hostVsixTarget, platformTargets } from "./platforms.mjs";
import { stagePlatformBinary } from "./stage-platform-binary.mjs";

export function packagePlatformVsix({ root = process.cwd(), target } = {}) {
  if (!target) {
    throw new Error(`Missing target. Expected one of: ${platformTargets.join(", ")}`);
  }

  const { destinationPath } = stagePlatformBinary({ root, target });

  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const outDir = path.join(root, "dist");
  const outputPath = path.join(outDir, `${manifest.name}-${manifest.version}-${target}.vsix`);
  const vsce = path.join(root, "node_modules", "@vscode", "vsce", "vsce");

  fs.mkdirSync(outDir, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(outDir, ".package-"));
  try {
    // Each package includes exactly its own scanner. Other staged targets
    // remain available for local runs and for packaging a different platform.
    const ignoreFile = path.join(tempDir, ".vscodeignore");
    const ignores = fs.readFileSync(path.join(root, ".vscodeignore"), "utf8");
    fs.writeFileSync(ignoreFile, [ignores, "bin/**", "!bin/" + path.basename(destinationPath), ""].join("\n"));
    const archive = path.join(tempDir, path.basename(outputPath));
    const result = spawnSync(process.execPath, [
      vsce, "package", "--target", target, "--ignoreFile", ignoreFile, "-o", archive
    ], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`vsce package failed (${result.signal ?? result.status})`);
    fs.renameSync(archive, outputPath);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  return outputPath;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const outputPath = packagePlatformVsix({ target: process.argv[2] ?? hostVsixTarget() });
    console.log(`packaged ${outputPath}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
