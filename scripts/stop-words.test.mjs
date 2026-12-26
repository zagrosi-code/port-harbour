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
    const host = openWindow(() => [forgotten()], { platform, lives: () => true });
    assert.deepEqual(await host.tidyUp(), [["warning", `Still running 5 seconds after ${after}: old-shop (5190).`]], platform);
    const [[question, { detail }]] = host.prompts;
    assert.equal(question, "Stop 1 leftover server?");
    assert.ok(detail.endsWith(`still needs it.${warning}`), detail);
  }
});

test("a process that has ended is not said to go on because nobody has collected it", async () => {
  const again = forgotten({ pid: 999 });
  const stat = (state, threads = 1) => {
    if (!state) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    return `200 (node (Z) dev) ${state} 1 200 200 0 -1 4228364 0 0 0 0 12 3 0 0 20 0 ${threads} 0 5190 0 0`;
  };
  const stays = ["warning", "Closed its port, but has not ended yet: old-shop (5190)."];
  for (const [what, found, said, after = [], platform = "linux"] of [
    ["nobody has collected it", ["Z"], ["info", "Stopped: old-shop (5190)."]],
    ["another one is at its port", ["Z"], ["warning", "Ended, but its port is in use again: old-shop (5190)."], [again]],
    ["only its first thread has ended", ["Z", 12], stays],
    ["it sleeps", ["S"], stays],
    ["it is halted", ["T"], stays],
    ["nobody may look", [], stays],
    ["only Linux tells", ["Z"], stays, [], "darwin"]
  ]) {
    const host = openWindow(() => (host.kills.length ? after : [forgotten()]), {
      platform, lives: () => true, read: (file) => (file === "/proc/200/stat" ? stat(...(host.kills.length ? found : ["S"])) : undefined)
    });
    assert.deepEqual(await host.tidyUp(), [said], what);
  }
});
