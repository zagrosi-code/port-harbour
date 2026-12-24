import assert from "node:assert/strict";
import test from "node:test";
import { flush, listener, makeView, openHost } from "./extension-host.mjs";

test("the status bar opens the sidebar, focuses it and starts one scanner", async () => {
  const host = openHost();
  assert.deepEqual(host.statusBarItem.args, ["port-harbour.open", 1, 90]);
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour");
  assert.equal(host.statusBarItem.command, "harbour.openSidebar");
  assert.ok(host.statusBarItem.shown);
  assert.equal(host.children.length, 0, "starting VS Code must not start a scan");

  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  await host.command("harbour.openSidebar");
  assert.deepEqual(host.executed, [["workbench.view.extension.port-harbour"], ["harbour.sidebar.focus"]]);
  assert.equal(view.title, "Harbour");
  assert.deepEqual(view.shown, { preserveFocus: false });
  assert.equal(host.children.length, 1);
  assert.equal(host.panels.length, 0);
});

test("a sidebar that cannot open falls back to the editor panel", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const host = openHost({ execute: () => { throw new Error("no such view"); } });
  await host.command("harbour.openSidebar");
  assert.equal(log.mock.callCount(), 1);
  assert.equal(host.panels.length, 1);
  assert.equal(host.children.length, 1);
});

test("a second open reveals the same panel, and a new sidebar outlives the old one", () => {
  const host = openHost();
  host.command("harbour.show");
  host.command("harbour.show");
  assert.equal(host.panels.length, 1);
  assert.ok(host.panels[0].revealed);
  const [old, current] = [makeView(), makeView()];
  host.sidebar.provider.resolveWebviewView(old);
  host.sidebar.provider.resolveWebviewView(current);
  old.dispose();
  host.panels[0].dispose();
  assert.equal(host.children[0].signal, undefined);
  host.publish(listener());
  assert.equal(current.messages.at(-1).type, "snapshot");
  current.dispose();
  assert.equal(host.children[0].signal, "SIGTERM");
});

test("deactivation closes the panel and stops the scanner while the sidebar is still mounted", () => {
  const host = openHost();
  host.sidebar.provider.resolveWebviewView(makeView());
  host.command("harbour.show");
  const [panel] = host.panels;
  const forget = panel.dispose;
  panel.dispose = () => { panel.disposed = true; forget(); };
  host.deactivate();
  assert.ok(panel.disposed);
  assert.equal(host.children[0].signal, "SIGTERM");
  assert.equal(host.children.length, 1);
});

test("a scanner that exits or cannot start says why, and opening again retries", () => {
  const host = openHost();
  host.command("harbour.show");
  const [panel] = host.panels;
  host.children[0].emit("close", 1, null);
  assert.deepEqual(panel.messages, [{ type: "info", message: "Scanner exited (code=1, signal=none)" }]);
  host.command("harbour.show");
  host.children[1].emit("error", new Error("not executable"));
  assert.deepEqual(panel.messages[1], { type: "error", message: "Scanner error: not executable" });

  const blocked = openHost({ spawn: () => { throw new Error("EACCES"); } });
  blocked.command("harbour.show");
  assert.deepEqual(blocked.panels[0].messages, [{ type: "error", message: "Failed to spawn scanner: EACCES" }]);
});

test("the scanner is asked for listeners only unless every socket is wanted", () => {
  for (const [showAll, args] of [[false, []], [true, ["--all"]]]) {
    const host = openHost({ settings: { showAll } });
    host.command("harbour.show");
    assert.deepEqual(host.children[0].args, ["--stream", "--interval", "700", ...args]);
  }
});

test("both views run scripts from the extension only, and a missing bundle explains itself", () => {
  const host = openHost();
  host.command("harbour.show");
  const [, , , options] = host.panels[0].args;
  assert.equal(options.retainContextWhenHidden, true);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  for (const { enableScripts, localResourceRoots } of [options, view.webview.options]) {
    assert.equal(enableScripts, true);
    assert.deepEqual(localResourceRoots.map((root) => root.fsPath.replaceAll("\\", "/")), ["out/webview", "assets"]);
  }
  assert.match(view.webview.html, /default-src 'none'/);

  const unbuilt = openHost({ exists: (file) => !file.endsWith("index.html") });
  unbuilt.command("harbour.show");
  assert.match(unbuilt.panels[0].webview.html, /webview bundle is missing/);
});

test("a closed harbour answers only its own controls, and a view that is gone answers nothing", () => {
  const host = openHost({ remoteName: "wsl", stored: { "harbour.muted": true } });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.command("harbour.show");
  const [panel] = host.panels;
  host.publish(listener());
  host.command("harbour.close");
  const controls = { type: "controls", muted: true, visible: true, closed: true, docker: false, remote: "wsl" };
  assert.deepEqual(view.messages.at(-1), controls);

  view.messages.length = 0;
  for (const message of [null, "ready", { type: "ready" }, { type: "restartScanner" }, { type: "mute", muted: false }]) {
    view.webview.send(message);
  }
  assert.deepEqual(view.messages, []);
  view.webview.send({ type: "syncControls" });
  assert.deepEqual(view.messages, [controls]);
  view.webview.send({ type: "reopen" });
  assert.deepEqual(view.messages.at(-1), { ...controls, closed: false });
  assert.equal(host.children.length, 2);

  panel.webview.send({ type: "restartScanner" });
  assert.equal(host.children.length, 2);
  view.webview.send({ type: "restartScanner" });
  assert.equal(host.children.length, 3);
  assert.equal(host.children[1].signal, "SIGTERM");
});

test("hiding a view reports it, and showing the sidebar again restarts a scanner that ended", () => {
  const host = openHost();
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.children[0].emit("close", 0, "SIGKILL");
  assert.equal(view.messages.at(-1).message, "Scanner exited (code=0, signal=SIGKILL)");
  view.visible = false;
  view.change();
  assert.equal(view.messages.at(-1).visible, false);
  assert.equal(host.children.length, 1);
  view.visible = true;
  view.change();
  assert.equal(host.children.length, 2);
});

test("Docker is watched only when enabled, for as long as a view is open", async () => {
  const started = [];
  const host = openHost({ settings: { docker: true }, spawn: (binary) => started.push(binary) });
  host.command("harbour.show");
  await flush();
  assert.deepEqual(started, ["portharbour", "docker"]);
  assert.equal(host.panels[0].messages.at(-1).type, "docker_snapshot");
  host.panels[0].dispose();
  const off = [];
  openHost({ spawn: (binary) => off.push(binary) }).command("harbour.show");
  assert.deepEqual(off, ["portharbour"]);
});
