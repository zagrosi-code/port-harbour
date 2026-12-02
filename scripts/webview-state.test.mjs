import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// Load the same TypeScript modules used by the webview without a DOM or VS Code.
async function loadSource(entry) {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, format: "esm", write: false });
  const code = Buffer.from(outputFiles[0].contents).toString("base64");
  return import("data:text/javascript;base64," + code);
}

const { readAudioSettings, readSceneSettings } = await loadSource("webview-ui/src/settings.ts");
const { buildSkyline } = await loadSource("webview-ui/src/harbor/skyline.ts");

test("profile imports keep valid settings and fall back on unsupported values", () => {
  const base = readSceneSettings({ theme: "tokyo", paused: true });
  assert.deepEqual(readSceneSettings({ theme: "retired", weather: "fog", paused: "no" }, base), {
    ...base, weather: "fog"
  });
  assert.deepEqual(readAudioSettings({ master: Infinity, music: false }), readAudioSettings(null));
  assert.equal(readAudioSettings({ master: 12 }).master, 1);
});

test("switching themes recolors an unchanged skyline without moving its buildings", () => {
  const sockets = [{ process: "node", port: 3000 }, { process: "postgres", port: 5432 }];
  const day = buildSkyline(sockets, "mediterranean");
  const tokyo = buildSkyline(sockets, "tokyo");
  const geometry = (buildings) => buildings.map(({ x, width, height, process }) => [x, width, height, process]);

  assert.ok(day.length >= sockets.length);
  assert.deepEqual(geometry(day), geometry(tokyo));
  assert.notDeepEqual(day.map((b) => b.wallColor), tokyo.map((b) => b.wallColor));
  assert.deepEqual(buildSkyline(sockets, "mediterranean"), day);
});
