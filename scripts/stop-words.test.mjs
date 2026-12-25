// What is said about a stop: what it does on the system that runs the extension, and what has become of the process.
import assert from "node:assert/strict";
import test from "node:test";
import { flush, listener, makeView, openHost } from "./extension-host.mjs";
import { forgotten, openWindow } from "./leftovers.mjs";

/** Stops a server from its details, on this system. */
async function stop(platform) {
  const host = openHost({ platform, confirm: () => "Kill" });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  const row = listener({ project: "shop" });
  host.publish(row);
  view.webview.send({ ...row, type: "rowAction", action: "stop" });
  await flush();
  return host;
}

test("a stop says what it does: Windows ends a process at once, and the others ask it to end", async () => {
  for (const [platform, question, said] of [
    ["win32", ["Kill node · shop (PID 123)?",
      { modal: true, detail: "Windows ends a process at once, so it cannot save or clean up first." }, "Kill"], "Killed PID 123"],
    ["darwin", ["Send SIGTERM to node · shop (PID 123)?", { modal: true }, "Kill"], "SIGTERM sent to PID 123"],
    ["linux", ["Send SIGTERM to node · shop (PID 123)?", { modal: true }, "Kill"], "SIGTERM sent to PID 123"]
  ]) {
    const { prompts, notices, kills } = await stop(platform);
    assert.deepEqual([prompts, notices, kills], [[question], [["info", said]], [[123, "SIGTERM"]]], platform);
  }
});

test("Tidy Up says the same, before it stops anything and of whatever stays", async () => {
  for (const [platform, warning, after] of [
    ["win32", "\nWindows ends a process at once, so it cannot save or clean up first.", "Windows was told to end it"],
    ["darwin", "", "SIGTERM"], ["linux", "", "SIGTERM"]
  ]) {
    const host = openWindow([forgotten()], { platform, lives: () => true });
    assert.deepEqual(await host.tidyUp(), [["warning", `Still running 5 seconds after ${after}: old-shop (5190).`]], platform);
    const [[question, { detail }]] = host.prompts;
    assert.equal(question, "Stop 1 leftover server?");
    assert.ok(detail.endsWith(`still needs it.${warning}`), detail);
  }
});
