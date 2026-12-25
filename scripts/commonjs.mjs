// Loads modules of the extension and stands in for whatever they ask for.
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);

export const flush = () => new Promise((resolve) => setImmediate(resolve));

// Exercise the public modules with the same CommonJS boundary as the VS Code host.
export function compile(entry) {
  const { outputFiles } = buildSync({
    entryPoints: [entry], bundle: true, write: false, platform: "node", external: ["vscode"]
  });
  return compileFunction(outputFiles[0].text, ["module", "require", "setInterval", "clearInterval", "process"]);
}

export function load(moduleFunction, replacements, timers = globalThis) {
  const module = { exports: {} };
  moduleFunction(module, (id) => replacements[id] ?? require(id), timers.setInterval, timers.clearInterval, replacements.process ?? process);
  return module.exports;
}

export function makeProcess() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = (signal) => { child.signal = signal; return true; };
  return child;
}
