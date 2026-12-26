import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { platformTargets } from "./platforms.mjs";

const root = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const expectedTargets = ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"];

function hasCommand(command) {
  return manifest.contributes.commands.some((entry) => entry.command === command);
}

assert.equal(manifest.publisher, "zagrosi-code");
assert.equal(manifest.name, "port-harbour");
assert.deepEqual(platformTargets, expectedTargets);
assert.equal(manifest.icon, "assets/icon.png");
assert.ok(fs.existsSync(path.join(root, manifest.icon)), "Marketplace icon is missing");
assert.ok(fs.existsSync(path.join(root, "assets/harbour-activity.svg")), "Activity Bar icon is missing");

assert.ok(manifest.activationEvents.includes("onStartupFinished"));
assert.ok(manifest.activationEvents.includes("onCommand:harbour.show"));
assert.ok(manifest.activationEvents.includes("onCommand:harbour.openSidebar"));
assert.ok(manifest.activationEvents.includes("onView:harbour.sidebar"));

assert.ok(hasCommand("harbour.show"), "Open command is missing");
assert.ok(hasCommand("harbour.openSidebar"), "Sidebar command is missing");
assert.ok(hasCommand("harbour.findPort"), "Find Port command is missing");
assert.ok(hasCommand("harbour.stopProcess"), "Stop Process command is missing");
assert.ok(hasCommand("harbour.tidyUp"), "Tidy Up command is missing");
assert.ok(hasCommand("harbour.suggestPorts"), "Suggest Expected Ports command is missing");
for (const { command, title, category } of manifest.contributes.commands) {
  assert.ok(!title.startsWith(category), `VS Code itself puts "${category}: " before the title of ${command}`);
}
const show = manifest.contributes.commands.find(({ command }) => command === "harbour.show");
assert.equal(show.title, "Open in Editor", "The button above the sidebar shows this title alone, without the category");

const settings = manifest.contributes.configuration.properties;
assert.equal(settings["harbour.binaryPath"].scope, "machine", "The settings of a folder must not choose the program that runs");
const leftoverHours = settings["harbour.leftoverHours"];
// src/leftovers.ts has the same two numbers.
assert.deepEqual([leftoverHours.default, leftoverHours.minimum], [12, 1], "The setting for leftovers is wrong");
assert.match(leftoverHours.description, /not open in any window that Port Harbour knows of/, "It does not know every window");

const activityContainers = manifest.contributes.viewsContainers.activitybar;
assert.ok(
  activityContainers.some(
    (container) =>
      container.id === "port-harbour" &&
      container.title === "Port Harbour" &&
      container.icon === "assets/harbour-activity.svg"
  ),
  "Activity Bar container is missing"
);

const harbourViews = manifest.contributes.views["port-harbour"];
assert.ok(
  harbourViews.some(
    (view) =>
      view.type === "webview" &&
      view.id === "harbour.sidebar" &&
      view.name === "Harbour"
  ),
  "Harbour webview view is missing"
);

assert.ok(
  manifest.contributes.menus["view/title"].some(
    (menu) => menu.command === "harbour.show" && menu.when === "view == harbour.sidebar"
  ),
  "Sidebar title action is missing"
);

console.log("extension manifest checks passed");
