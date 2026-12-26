import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { flush, frame, listenerAt, makeView, openHost } from "./extension-host.mjs";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 5, 16, 12);
const place = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "tidy-up-")));
after(() => fs.rmSync(place, { recursive: true }));
const [here, ...roots] = ["shop", "old-admin", "old-api", "old-docs"].map((name) => {
  const at = path.join(place, name);
  fs.mkdirSync(at);
  return at;
});

const server = (nth, extra) => listenerAt(5190 + nth, {
  pid: 200 + nth, framework: "Vite", project: path.basename(roots[nth]), project_root: roots[nth],
  started_at: NOW - (13 + 24 * nth) * HOUR, ...extra
});
const [admin, api, docs] = [0, 1, 2].map((nth) => server(nth));
const ours = listenerAt(3000, { framework: "Vite", project: "shop", project_root: here, started_at: NOW - 99 * HOUR });
const at = (...rows) => ({ ...frame(...rows), ts: NOW });

/** Waits for something that happens by itself, and gives up after half a second. */
async function until(happened) {
  for (let i = 0; i < 250 && !happened(); i++) await new Promise((resolve) => setTimeout(resolve, 2));
  assert.ok(happened(), String(happened));
}

/**
 * A window without a view whose user picks every leftover and says yes. A signal ends its process at once.
 * `rows` is what listens before that, and can be a function of the scan's number.
 */
function open(rows, options) {
  const listening = (nth) => (typeof rows === "function" ? rows(nth) : rows);
  const host = openHost({
    folders: [here], home: path.join(place, "home"), uptime: 30 * 24 * 3600,
    pick: (items) => items, confirm: () => "Stop",
    scan: (nth) => at(...listening(nth).filter(({ pid }) => !host.ended.has(pid))), ...options
  });
  return host;
}
const tidyUp = async (host) => {
  await host.command("harbour.tidyUp");
  return host.notices;
};

test("Tidy up lists the leftovers with nothing ticked, and asks once for all that were chosen", async () => {
  const host = open([docs, ours, admin, api], { pick: (items) => items.slice(0, 2) });
  assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (5190), old-api (5191)."]]);
  const [{ items, options }] = host.picks;
  assert.deepEqual(items.map(({ label, description, detail, picked }) => [label, description, detail, picked]), [
    ["old-admin", "port 5190 · Vite · started 13 h ago", roots[0], undefined],
    ["old-api", "port 5191 · Vite · started 37 h ago", roots[1], undefined],
    ["old-docs", "port 5192 · Vite · started 2 days ago", roots[2], undefined]
  ]);
  // It stays open while the user looks at one of the servers elsewhere.
  assert.deepEqual([options.canPickMany, options.ignoreFocusOut], [true, true]);
  assert.match(options.placeHolder, /None has a client right now/);
  assert.deepEqual(host.prompts, [["Stop 2 leftover servers?", {
    modal: true,
    detail: "old-admin (PID 200) · port 5190 · started 13 h ago\nold-api (PID 201) · port 5191 · started 37 h ago\n\n"
      + "Make sure that no other window or editor still needs them."
  }, "Stop"]]);
  assert.deepEqual(host.kills, [[200, "SIGTERM"], [201, "SIGTERM"]]);
  assert.deepEqual(host.scans.map(({ args }) => args.slice(1)), [[], ["--all"], ["--all"], ["--all"]]);
});

test("nothing is signalled without a choice and a yes", async () => {
  for (const [options, prompts] of [
    [{ pick: () => undefined }, 0], [{ pick: () => [] }, 0], [{ confirm: () => undefined }, 1]
  ]) {
    const host = open([admin, api], options);
    assert.deepEqual(await tidyUp(host), []);
    assert.deepEqual([host.prompts.length, host.kills], [prompts, []]);
  }
});

test("with nothing left over it says what would be", async () => {
  assert.match((await tidyUp(open([ours])))[0].join(" "), /^info No leftover servers\. .*not open in any window that Port Harbour knows of, .*more than 12 h ago/);
  assert.match((await tidyUp(open([admin], { settings: { leftoverHours: 100 } })))[0][1], /more than 100 h ago/);
  const remote = { scheme: "vscode-vfs", fsPath: here, toString: () => "vscode-vfs://github/shop" };
  for (const [folders, said] of [
    [undefined, /^info Open a folder first\. .*cannot tell/], [[here, remote], /^info .*cannot look up every project folder/]
  ]) {
    const host = open([admin], { folders });
    assert.match((await tidyUp(host))[0].join(" "), said);
    assert.deepEqual([host.picks, host.prompts], [[], []]);
  }
});

test("a server with several ports is one entry and gets one signal", async () => {
  const twin = server(0, { local: "[::1]:5190", ipv6: true });
  const second = server(0, { port: 80, local: "127.0.0.1:80" });
  const host = open([admin, twin, second]);
  assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (80, 5190)."]]);
  assert.deepEqual(host.picks[0].items.map(({ description }) => description), ["ports 80, 5190 · Vite · started 13 h ago"]);
  assert.match(host.prompts[0][1].detail, /^old-admin \(PID 200\) · ports 80, 5190 · started 13 h ago\n/);
  assert.equal(host.prompts[0][0], "Stop 1 leftover server?");
  assert.deepEqual(host.kills, [[200, "SIGTERM"]]);
});

test("each is looked at again right before its own signal, and the others go on", async () => {
  const elsewhere = listenerAt(9999, { pid: 201 });
  for (const [change, present, said] of [
    ["a client came", [server(1, { clients: 1 })], "Left alone, may be in use again: old-api (5191)."],
    ["the count became unknown", [server(1, { clients: undefined })], "Left alone, may be in use again: old-api (5191)."],
    ["it runs a forward now", [api, listenerAt(9000, { pid: 201, forward: { kind: "ssh" } })],
      "Left alone, may have changed since you chose: old-api (5191)."],
    ["another process has the port", [server(1, { pid: 999 }), elsewhere], "Left alone, may have changed since you chose: old-api (5191)."],
    ["it left the port", [elsewhere], "Left alone, may have changed since you chose: old-api (5191)."],
    ["the number went to a later process", [server(1, { started_at: NOW - HOUR })],
      "Left alone, may have changed since you chose: old-api (5191)."],
    ["it ended", [], "Had already ended: old-api (5191)."],
    ["it started again", [server(1, { pid: 999, started_at: NOW })], "Had already ended: old-api (5191)."]
  ]) {
    // The second scan is made for the first server, the third for the second one.
    const host = open((nth) => {
      if (nth === 3 && said.startsWith("Had already ended")) host.ended.add(api.pid);
      return nth < 3 ? [admin, api, docs] : [admin, ...present, docs];
    });
    const [[, text]] = await tidyUp(host);
    assert.equal(text, `${said} Stopped: old-admin (5190), old-docs (5192).`, change);
    assert.deepEqual(host.kills.map(([pid]) => pid), [200, 202], change);
  }
});

test("a start that two scans read a second apart is the same start", async () => {
  const host = open((nth) => nth === 1 ? [admin] : [server(0, { started_at: admin.started_at + 1000 })]);
  assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (5190)."]]);
  const older = open((nth) => nth === 1 ? [admin] : [server(0, { started_at: undefined })]);
  await tidyUp(older);
  assert.deepEqual(older.kills, [], "without a start nothing is left over");
});

test("what was seen while the list or the question was open counts, however briefly", async () => {
  const connected = [server(0, { clients: 1 }), api];
  const hidden = [server(0, { clients: undefined }), api];
  const gone = [api];
  const other = [server(0, { pid: 999 }), api];
  for (const [when, meanwhile, said] of [
    ["list", connected, "Left alone, may be in use again: old-admin (5190)."],
    ["question", connected, "Left alone, may be in use again: old-admin (5190)."],
    ["question", hidden, "Left alone, may be in use again: old-admin (5190)."],
    ["question", gone, "Left alone, may have changed since you chose: old-admin (5190)."],
    ["question", other, "Left alone, may have changed since you chose: old-admin (5190)."]
  ]) {
    const waiting = Promise.withResolvers();
    const host = open([admin, api], when === "list"
      ? { pick: async (items) => { await waiting.promise; return items; } }
      : { confirm: async () => { await waiting.promise; return "Stop"; } });
    const view = makeView();
    host.sidebar.provider.resolveWebviewView(view);
    host.now = NOW;
    host.publish(admin, api);
    const tidied = tidyUp(host);
    await until(() => (when === "list" ? host.picks : host.prompts).length);
    host.publish(...meanwhile);
    host.publish(admin, api);
    waiting.resolve();
    const [[kind, text]] = await tidied;
    assert.deepEqual([kind, text], ["warning", `${said} Stopped: old-api (5191).`]);
    assert.deepEqual(host.kills.map(([pid]) => pid), [201]);
  }
});

test("a folder opened after the choice protects its servers", async () => {
  const host = open([admin, api], { confirm: () => { host.folders = [here, roots[0]]; return "Stop"; } });
  assert.deepEqual(await tidyUp(host), [["warning", "Left alone, may be in use again: old-admin (5190). Stopped: old-api (5191)."]]);
});

test("a scanner that starts while the servers are stopped changes nothing for them", async () => {
  for (const crashed of [false, true]) {
    const host = open([admin, api], { kill: () => { host.command("harbour.show"); return true; } });
    if (crashed) {
      host.sidebar.provider.resolveWebviewView(makeView());
      host.children[0].emit("close", 1, null);
    }
    assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (5190), old-api (5191)."]]);
    assert.equal(host.children.length, crashed ? 2 : 1);
  }
});

test("one that cannot be looked at or signalled does not hold up the rest", async () => {
  const refused = open([admin, api], { kill: (pid) => { if (pid === 200) throw new Error("kill EPERM"); return true; } });
  assert.deepEqual(await tidyUp(refused), [["warning", "Failed: old-admin (5190), kill EPERM. Stopped: old-api (5191)."]]);

  const blind = open((nth) => { if (nth === 2) throw new Error("out of memory"); return [admin, api]; });
  assert.deepEqual(await tidyUp(blind), [["warning", "Failed: old-admin (5190), out of memory. Stopped: old-api (5191)."]]);
  assert.deepEqual(blind.kills.map(([pid]) => pid), [201]);
});

test("a sent signal is not yet a stopped server", async () => {
  const again = server(0, { pid: 999, started_at: NOW });
  let host;
  for (const [what, options, after, said] of [
    ["it takes three seconds", { lives: () => host.waited < 3000 }, [], ["info", "Stopped: old-admin (5190)."]],
    ["it stays", { lives: () => true }, [admin], ["warning", "Still running 5 seconds after SIGTERM: old-admin (5190)."]],
    ["it only closes its port", { lives: () => true }, [], ["warning", "Closed its port, but has not ended yet: old-admin (5190)."]],
    ["something starts it again", {}, [again], ["warning", "Ended, but its port is in use again: old-admin (5190)."]],
    ["another address has the port", {}, [server(0, { pid: 999, local: "[::1]:5190", ipv6: true })],
      ["info", "Stopped: old-admin (5190)."]]
  ]) {
    host = open([], { ...options, scan: (nth) => at(...(nth < 3 ? [admin] : after)) });
    assert.deepEqual(await tidyUp(host), [said], what);
  }
});

test("a stop that is still being checked holds up no tidying", async () => {
  const slow = Promise.withResolvers();
  const host = open([], {
    confirm: (question, options, yes) => yes,
    scan: (nth) => nth === 1 ? slow.promise : at(...[ours, admin].filter(({ pid }) => !host.ended.has(pid)))
  });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.now = NOW;
  host.publish(ours, admin);
  view.webview.send({ ...ours, type: "rowAction", action: "stop" });
  assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (5190)."]]);
  slow.resolve(at(ours));
  await until(() => host.kills.length === 2);
  assert.deepEqual(host.kills, [[200, "SIGTERM"], [ours.pid, "SIGTERM"]]);
});

test("a last scan that fails takes nothing back", async () => {
  const host = open((nth) => { if (nth === 3) throw new Error("out of memory"); return [admin]; });
  assert.deepEqual(await tidyUp(host), [["info", "Stopped: old-admin (5190)."]]);
});

test("a scan that fails is told, and lists nothing", async () => {
  const host = open(() => { throw new Error("out of memory"); });
  assert.deepEqual(await tidyUp(host), [["error", "Scan failed: out of memory"]]);
  assert.deepEqual(host.picks, []);
});

test("names from a project's files can neither run a command nor draw an icon", async () => {
  const host = open([server(0, { project: "[old](command:harbour.close) $(alert)" })]);
  const [[, text]] = await tidyUp(host);
  for (const shown of [text, host.picks[0].items[0].label, host.prompts[0][1].detail]) {
    assert.doesNotMatch(shown, /\]\(|\$\(/);
    assert.match(shown, /old/);
  }
});

test("a list that another takes the place of leaves the keyboard to it", async () => {
  const lists = [Promise.withResolvers(), Promise.withResolvers()];
  const host = open([admin], { pick: () => lists[host.picks.length - 1].promise });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.now = NOW;
  host.publish(admin);
  for (const nth of [1, 2]) {
    view.webview.send({ type: "tidyUp" });
    await until(() => host.picks.length === nth);
  }
  lists[0].resolve();
  await flush();
  assert.equal(view.shown, undefined);
  host.command("harbour.leaveList");
  lists[1].resolve();
  await until(() => view.shown);
});

test("the inspector starts it too, and gets the keyboard back after the list and after the question", async () => {
  let host;
  for (const [options, kills] of [[{ pick: () => host.command("harbour.leaveList") }, 0], [{ confirm: () => undefined }, 0], [{}, 1]]) {
    host = open([admin], options);
    const view = makeView();
    host.sidebar.provider.resolveWebviewView(view);
    host.now = NOW;
    host.publish(admin);
    view.webview.send({ type: "tidyUp" });
    await until(() => view.shown);
    assert.deepEqual(view.shown, { preserveFocus: undefined });
    await until(() => host.kills.length === kills);
    assert.match(host.picks[0].options.placeHolder, /No client seen since .* under 1 min ago/);
  }
});
