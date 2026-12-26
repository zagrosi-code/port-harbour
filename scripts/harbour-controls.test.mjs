import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { compileFunction } from "node:vm";
import test from "node:test";
import { buildSync } from "esbuild";
import { makeTabs } from "./tab-host.mjs";
import { makeTasks } from "./task-host.mjs";

function load(entry, mocks = {}) {
  const { outputFiles } = buildSync({ entryPoints: [entry], bundle: true, write: false, platform: "node", external: ["vscode"] });
  const require = createRequire(import.meta.url);
  const module = { exports: {} };
  compileFunction(outputFiles[0].text, ["module", "require", "process"])(module, name => mocks[name] ?? require(name), mocks.process ?? process);
  return module.exports;
}

function view() {
  const messages = [];
  return {
    webview: {
      onDidReceiveMessage(handler) { this.send = handler; return { dispose() {} }; },
      async postMessage(message) { messages.push(structuredClone(message)); return true; }
    },
    visible: true, messages,
    reveal() {}, show() {},
    onDidChangeViewState(handler) { this.change = () => handler({ webviewPanel: this }); },
    onDidChangeVisibility(handler) { this.change = handler; },
    onDidDispose(handler) { this.dispose = handler; }
  };
}

test("mute follows both views, close releases the scanner, reopening starts exactly one", async () => {
  const commands = new Map();
  const children = [];
  const storage = new Map();
  const panel = view(), sidebar = view();
  let provider;
  const prompts = [];
  const signals = [];
  const confirm = Promise.withResolvers();
  const { api, window } = makeTasks();
  const vscode = {
    ...api,
    ExtensionMode: { Development: 2 }, StatusBarAlignment: { Left: 1 }, ViewColumn: { Active: 1 },
    env: { remoteName: "ssh-remote" }, Uri: { joinPath: () => ({ fsPath: "" }) },
    commands: { registerCommand: (id, callback) => commands.set(id, callback) },
    workspace: {
      onDidChangeConfiguration() {}, onDidChangeWorkspaceFolders() {},
      getConfiguration: () => ({ get: key => ({ binaryPath: "portharbour", docker: false })[key] })
    },
    window: Object.assign(window, {
      tabGroups: makeTabs().tabGroups,
      createStatusBarItem: () => ({ show() {} }),
      registerWebviewViewProvider: (_, value) => { provider = value; },
      createWebviewPanel: () => panel,
      showWarningMessage: (...args) => { prompts.push(args); return confirm.promise; },
      showInformationMessage() {}
    })
  };
  const extension = load("src/extension.ts", {
    vscode, process: { kill: pid => signals.push(pid) }, "node:fs": { existsSync: () => false },
    "node:child_process": { execFile() {}, spawn() {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(), stderr: new PassThrough(), kill() { this.stopped = true; }
      });
      children.push(child);
      return child;
    } }
  });
  extension.activate({
    subscriptions: [], extensionMode: 1,
    globalState: { get: key => storage.get(key), update: async (key, value) => storage.set(key, value) }
  });
  commands.get("harbour.show")();
  provider.resolveWebviewView(sidebar);
  assert.equal(children.length, 1);
  sidebar.webview.send({ type: "mute", muted: true });
  assert.equal(storage.get("harbour.muted"), true);
  assert.ok([panel, sidebar].every(v => v.messages.at(-1).muted));
  panel.visible = false;
  panel.change();
  assert.equal(panel.messages.at(-1).visible, false);
  await commands.get("harbour.toggleMute")();
  assert.equal(sidebar.messages.at(-1).muted, false);
  assert.equal(panel.messages.at(-1).visible, false);

  const row = listener({ clients: 0 });
  children[0].stdout.write(JSON.stringify(frame(row)) + "\n");
  sidebar.webview.send({ ...row, type: "markForward", marked: true });
  assert.equal(panel.messages.at(-1).data.conns[0].forward.kind, "marked");
  panel.webview.send({ ...row, type: "rowAction", action: "stop" });
  assert.deepEqual(prompts, []);
  sidebar.webview.send({ ...row, type: "markForward", marked: false });
  panel.webview.send({ ...row, type: "rowAction", action: "stop" });
  assert.equal(prompts.length, 1);
  children[0].stdout.write(JSON.stringify(frame()) + "\n");
  children[0].stdout.write(JSON.stringify(frame(listener({ local: "*:3000", port: 3000 }))) + "\n");
  confirm.resolve("Kill");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(signals, [], "replacement process must survive confirmation");
  sidebar.webview.send({ type: "close" });
  assert.equal(sidebar.messages.at(-1).closed, true);
  assert.equal(children[0].stopped, true);
  sidebar.webview.send({ type: "restartScanner" });
  sidebar.change();
  assert.equal(children.length, 1);
  sidebar.webview.send({ type: "reopen" });
  assert.equal(sidebar.messages.at(-1).closed, false);
  assert.equal(children.length, 2);
  commands.get("harbour.close")();
  assert.equal(children[1].stopped, true);
  sidebar.dispose();
});

function listener(extra = {}) {
  return { pid: 7, process: "ssh", port: 9000, proto: "TCP", state: "LISTEN", user: "dev", service: "",
    local: "*:9000", remote: "*:*", ipv6: false, ...extra };
}
const frame = (...conns) => ({ ts: 1000, scan_ms: 1, listening_only: true, conns });
const { observe, validSnapshot, setForwardMark } = load("src/listeners.ts");

test("marks and last connection times expire on listener removal, family or owner change", () => {
  const first = frame(listener({ clients: 2 }));
  observe(first);
  assert.equal(setForwardMark(first, { ...listener(), marked: true }), true);
  const second = frame(listener({ clients: 0 }), listener({ ipv6: true }), listener({ pid: 8 }));
  second.ts += 3000;
  observe(second, first);
  assert.equal(second.conns[0].lastConnected, first.ts);
  assert.equal(second.conns[0].forward.kind, "marked");
  assert.equal(setForwardMark(second, { ...listener({ process: "old" }), marked: false }), false);
  for (const row of second.conns.slice(1)) {
    assert.equal(row.lastConnected, undefined);
    assert.equal(row.forward, undefined);
  }
  const reopened = frame(listener());
  observe(reopened, frame());
  assert.equal(reopened.conns[0].lastConnected, undefined);
  assert.equal(reopened.conns[0].forward, undefined);
});

test("legacy and unknown counts remain distinct from idle, only the host can mark", () => {
  const legacy = frame(listener());
  assert.equal(validSnapshot(legacy), true);
  observe(legacy);
  assert.equal(legacy.conns[0].clients, undefined);
  for (const extra of [{ clients: -1 }, { clients: 0.2 }, { clients: 0, proto: "UDP" },
    { forward: { kind: "marked" } }, { forward: { kind: "ssh", target_port: 70000 } }, { lastConnected: 0 }]) {
    assert.equal(validSnapshot(frame(listener(extra))), false);
  }
  const detected = frame(listener({ forward: { kind: "ssh", target_port: 80 }, clients: 0 }));
  assert.equal(validSnapshot(detected), true);
  assert.equal(setForwardMark(detected, { ...listener(), marked: false }), false);
});

test("muting shuts down scheduled audio and hidden views cannot restart it", t => {
  const { audio } = load("webview-ui/src/audio.ts");
  const events = [];
  globalThis.window = { AudioContext: class {
    currentTime = 0;
    constructor() { events.push("open"); }
    createGain() { return {
      gain: { linearRampToValueAtTime() {} }, connect() {}, disconnect() { events.push("disconnect"); }
    }; }
    async close() { events.push("close"); }
  } };
  t.after(() => { delete globalThis.window; });
  audio.applySettings({ master: 0.6, waves: false, horn: false, birds: false, music: false });
  audio.prime();
  audio.setBlocked(true);
  audio.prime();
  audio.playBellToll(12);
  audio.setBlocked(false);
  assert.deepEqual(events, ["open", "disconnect", "close"]);
  audio.prime();
  assert.equal(events.at(-1), "open");
  audio.setBlocked(true);
});

test("automatic detection can come and go without clearing a manual mark", () => {
  const first = frame(listener());
  setForwardMark(first, { ...listener(), marked: true });
  const detected = frame(listener({ forward: { kind: "ssh", target_port: 80 } }));
  observe(detected, first);
  assert.equal(detected.conns[0].forward.kind, "ssh");
  const next = frame(listener());
  observe(next, detected);
  assert.equal(next.conns[0].forward?.kind, "marked");
  setForwardMark(next, { ...listener(), marked: false });
  const last = frame(listener());
  observe(last, next);
  assert.equal(last.conns[0].forward, undefined);
});

test("unknown and partial listener totals cannot be mistaken for an idle harbour", () => {
  const { clientTotal } = load("webview-ui/src/types.ts");
  const established = listener({ state: "ESTABLISHED", remote: "127.0.0.1:37700" });
  assert.equal(clientTotal([listener(), established]), "?");
  assert.equal(clientTotal([listener({ clients: 0 }), listener({ proto: "UDP" })]), "0");
  assert.equal(clientTotal([listener(), listener({ clients: 3 })]), "3+");
});
