import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { compile, flush, load, makeProcess } from "./commonjs.mjs";
import { makeTabs } from "./tab-host.mjs";
import { makeTasks } from "./task-host.mjs";

const socket = {
  port: 3010, proto: "TCP", state: "LISTEN", pid: 123, process: "node", user: "développeur",
  local: "127.0.0.1:3010", remote: "*:*", service: "", ipv6: false
};
const snapshot = { ts: 42, listening_only: true, scan_ms: 1, conns: [socket] };
const stopMessage = { ...socket, type: "rowAction", action: "stop" };

const extensionModule = compile("src/extension.ts");

function makeView() {
  const messages = [];
  const webview = {
    messages,
    set html(value) { this.markup = value; this.handlerReadyAtMount = Boolean(this.send); },
    get html() { return this.markup; },
    cspSource: "https://webview.invalid",
    asWebviewUri: (uri) => `https://webview.invalid/${uri.fsPath.replaceAll(path.sep, "/")}`,
    onDidReceiveMessage(callback) {
      this.send = callback;
      return { dispose() {} };
    },
    async postMessage(message) { messages.push(message); }
  };
  return {
    webview,
    reveal() {},
    onDidChangeVisibility() {},
    onDidDispose(callback) { this.dispose = callback; }
  };
}

function openExtension({ binaryPath = "portharbour", extensionMode = 1, exists = () => false, html, docker = false, confirm = () => "Cancel", kill = () => true } = {}) {
  const commands = new Map();
  const children = [];
  const prompts = [];
  const notices = [];
  const kills = [];
  const panel = makeView();
  const settings = { binaryPath, docker, intervalMs: 700, showAll: true };
  let provider;
  const { api, window } = makeTasks();
  const vscode = {
    ...api,
    ExtensionMode: { Development: 2 }, StatusBarAlignment: { Left: 1 }, ViewColumn: { Active: 1 },
    Uri: { joinPath: (root, ...parts) => ({ fsPath: path.join(root.fsPath, ...parts) }) },
    commands: { registerCommand: (name, cb) => commands.set(name, cb) },
    window: Object.assign(window, {
      tabGroups: makeTabs().tabGroups,
      registerWebviewViewProvider: (_, value) => { provider = value; },
      createStatusBarItem: () => ({ show() {} }),
      createWebviewPanel: () => panel,
      showWarningMessage: async (...args) => { prompts.push(args); return confirm(); },
      showInformationMessage: (text) => notices.push(text),
      showErrorMessage: (text) => notices.push(text)
    }),
    workspace: {
      onDidChangeConfiguration() {}, onDidChangeWorkspaceFolders() {}, getConfiguration: () => ({ get: (key) => settings[key] })
    }
  };
  function execFile() {}
  execFile[promisify.custom] = async (binary) => ({ stdout: binary === "docker" ? "" : JSON.stringify(snapshot) });
  const extension = load(extensionModule, {
    vscode,
    process: { platform: "linux", arch: process.arch, kill: (...args) => { kills.push(args); return kill(); } },
    "node:fs": { existsSync: exists, readFileSync: () => html },
    "node:child_process": {
      execFile,
      spawn(binary, args) {
        if (binary === "docker") return makeProcess();
        const child = Object.assign(makeProcess(), { binary, args });
        children.push(child);
        return child;
      }
    }
  });
  extension.activate({ subscriptions: [], extensionUri: { fsPath: "." }, extensionPath: ".", extensionMode });
  commands.get("harbour.show")();
  return { children, panel, prompts, notices, kills, provider, show: commands.get("harbour.show") };
}

test("preserves flags, partial NDJSON, fanout, confirmation and last-view shutdown", () => {
  const { children, panel, prompts, provider } = openExtension();
  const sidebar = makeView();
  provider.resolveWebviewView(sidebar);
  assert.equal(children.length, 1);
  const [child] = children;
  assert.equal(child.binary, "portharbour");
  assert.deepEqual(child.args, ["--stream", "--interval", "700", "--all"]);
  const line = Buffer.from(JSON.stringify(snapshot) + "\n\n");
  const split = line.indexOf("é") + 1;
  child.stdout.write(line.subarray(0, split));
  assert.deepEqual(panel.webview.messages, []);
  child.stdout.write(line.subarray(split));
  assert.deepEqual(panel.webview.messages, [{ type: "snapshot", data: snapshot }]);
  assert.deepEqual(sidebar.webview.messages, panel.webview.messages);
  panel.webview.send(stopMessage);
  assert.deepEqual(prompts, [["Send SIGTERM to node (PID 123)?", { modal: true }, "Kill"]]);
  panel.dispose();
  assert.equal(child.signal, undefined);
  sidebar.dispose();
  assert.equal(child.signal, "SIGTERM");
});

test("buffered data and late exits belong only to the current scanner", () => {
  const { children, panel, show } = openExtension();
  const [old] = children;
  panel.webview.send({ type: "restartScanner" });
  const current = children[1];
  const line = JSON.stringify(snapshot);
  current.stdout.write(line.slice(0, 5));
  old.stdout.write(line + "\n");
  old.emit("error", new Error("old process"));
  old.emit("exit", 0, null);
  old.emit("close", 0, null);
  current.stdout.write(line.slice(5) + "\n");
  show();
  assert.equal(children.length, 2);
  assert.deepEqual(panel.webview.messages, [{ type: "snapshot", data: snapshot }]);
  panel.dispose();
  assert.equal(current.signal, "SIGTERM");
});

test("a spawn error releases the failed scanner for retry", () => {
  const { children, panel, show } = openExtension();
  children[0].emit("error", new Error("missing binary"));
  children[0].emit("close", -2, null);
  assert.match(panel.webview.messages[0].message, /missing binary/);
  show();
  assert.equal(children.length, 2);
  panel.dispose();
});

test("malformed snapshots and invalid PID messages are ignored", () => {
  const { children, panel, prompts } = openExtension();
  for (const data of [null, {}, { ...snapshot, conns: [null] }, snapshot]) {
    children[0].stdout.write(JSON.stringify(data) + "\n");
  }
  assert.deepEqual(panel.webview.messages, [{ type: "snapshot", data: snapshot }]);
  for (const pid of [null, 0, -1, 1.5, NaN, Infinity]) panel.webview.send({ ...stopMessage, pid });
  assert.deepEqual(prompts, []);
  panel.dispose();
});

test("confirmation applies only to the owner still shown by the current scanner", async () => {
  for (const change of ["none", "owner changed", "listener closed", "scanner replaced"]) {
    const choice = Promise.withResolvers();
    const { children, panel, notices, kills } = openExtension({ confirm: () => choice.promise });
    function publish(conns) {
      children.at(-1).stdout.write(JSON.stringify({ ...snapshot, conns }) + "\n");
    }
    publish([socket]);
    panel.webview.send(stopMessage);
    if (change === "owner changed") publish([{ ...socket, process: "other-process" }]);
    if (change === "listener closed") publish([]);
    if (change === "scanner replaced") {
      panel.webview.send({ type: "restartScanner" });
      publish([socket]);
    }
    choice.resolve("Kill");
    await flush();
    assert.deepEqual(kills, change === "none" ? [[socket.pid, "SIGTERM"]] : [], change);
    assert.deepEqual(notices, [change === "none" ? "SIGTERM sent to PID 123"
      : "PID 123 changed since confirmation opened. Refresh and try again."]);
    panel.dispose();
  }
});

test("a refused signal is reported, and a declined confirmation says nothing", async () => {
  for (const [answer, expected] of [["Kill", ["Kill failed: EPERM"]], ["Cancel", []], [undefined, []]]) {
    const { children, panel, notices } = openExtension({ confirm: () => answer, kill: () => { throw new Error("EPERM"); } });
    children[0].stdout.write(JSON.stringify(snapshot) + "\n");
    panel.webview.send(stopMessage);
    await flush();
    assert.deepEqual(notices, expected);
    panel.dispose();
  }
});

test("development uses the local release while installed hosts use their bundled scanner", () => {
  const exists = (file) => !file.endsWith("index.html");
  for (const [extensionMode, directory] of [[1, "bin"], [2, path.join("rust", "target", "release")]]) {
    const { children, panel } = openExtension({ binaryPath: "", extensionMode, exists });
    assert.equal(path.dirname(children[0].binary), directory);
    panel.dispose();
  }
  const host = openExtension({ binaryPath: "", exists: (file) => file.startsWith("..") });
  assert.equal(host.children.length, 0);
  assert.match(host.panel.webview.messages[0].message, /binary not found/);
  host.panel.dispose();
});

test("ready replays a startup failure missed during mount", () => {
  const { panel } = openExtension({ binaryPath: "" });
  assert.ok(panel.webview.handlerReadyAtMount);
  panel.webview.messages.length = 0;
  panel.webview.send({ type: "ready" });
  assert.equal(panel.webview.messages.length, 1);
  assert.match(panel.webview.messages[0].message, /binary not found/);
  panel.dispose();
});

test("a second view receives current scanner and Docker data without rebroadcasting", async (t) => {
  const { children, panel, provider } = openExtension({ docker: true });
  const sidebar = makeView();
  t.after(() => { sidebar.dispose?.(); panel.dispose(); });
  children[0].stdout.write(JSON.stringify(snapshot) + "\n");
  await flush();
  const firstViewMessages = [...panel.webview.messages];
  provider.resolveWebviewView(sidebar);
  assert.ok(sidebar.webview.handlerReadyAtMount);
  sidebar.webview.send({ type: "ready" });
  assert.deepEqual(sidebar.webview.messages, firstViewMessages);
  assert.deepEqual(panel.webview.messages, firstViewMessages);
  assert.deepEqual(firstViewMessages.map((msg) => msg.type), ["snapshot", "docker_snapshot"]);

  panel.webview.send({ type: "restartScanner" });
  sidebar.webview.messages.length = 0;
  sidebar.webview.send({ type: "ready" });
  assert.deepEqual(sidebar.webview.messages, [firstViewMessages[1]]);
});

test("bundled scripts load from the webview origin with inline styling allowed", () => {
  const { panel } = openExtension({
    exists: (file) => file.endsWith("index.html"),
    html: '<html><head></head><body><script type="module" src="./assets/index.js"></script></body></html>'
  });
  assert.match(panel.webview.html, /script-src https:\/\/webview\.invalid;/);
  assert.match(panel.webview.html, /style-src https:\/\/webview\.invalid 'unsafe-inline';/);
  assert.match(panel.webview.html, /src="https:\/\/webview\.invalid\/out\/webview\/\.\/assets\/index\.js"/);
  panel.dispose();
});
