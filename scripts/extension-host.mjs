// A stand-in for VS Code that loads the bundled extension and records what it asks for.
import { EventEmitter } from "node:events";
import { rmSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import { makeTabs } from "./tab-host.mjs";
import { makeTasks } from "./task-host.mjs";

const require = createRequire(import.meta.url);
const { outputFiles } = buildSync({
  entryPoints: ["src/extension.ts"], bundle: true, write: false, platform: "node", external: ["vscode"]
});
const run = compileFunction(outputFiles[0].text, ["module", "require", "process"]);

export const flush = () => new Promise((resolve) => setImmediate(resolve));

export function listener(extra = {}) {
  return {
    port: 3000, proto: "TCP", state: "LISTEN", pid: 123, process: "node", user: "dev",
    local: "127.0.0.1:3000", remote: "*:*", service: "", ipv6: false, clients: 0, ...extra
  };
}

/** A listener on 127.0.0.1 at another port. */
export const listenerAt = (port, extra) => listener({ port, local: `127.0.0.1:${port}`, ...extra });

export const frame = (...conns) => ({ ts: 42, scan_ms: 1, listening_only: true, conns });

export const CONTAINER_ID = "c0de".repeat(16);

/** A container as Docker prints it: a web server at port 80, published at 8080. */
export const container = (extra) => ({
  id: CONTAINER_ID, name: "shop-web-1", image: "shop/web:1", state: "running", status: "Up 2 minutes (healthy)",
  ports: "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp", project: "shop", service: "web", ...extra
});

export const printed = (containers) => containers.map((each) => JSON.stringify(each)).join("\n");

/**
 * Answers docker commands. `found` is what a look at one container finds, `change` answers start, stop and restart,
 * and `endpoint` is where Docker runs. A list can be a function, to answer differently over time.
 */
export const dockerWith = (containers, { found = containers, change = () => "", endpoint = "unix:///var/run/docker.sock" } = {}) => (args) => {
  if (args[0] === "images") return "";
  if (args[0] === "context") return endpoint + "\n";
  if (args[0] !== "ps") return change(args);
  const list = args.includes("--filter") ? found : containers;
  return printed(typeof list === "function" ? list() : list);
};

/** The docker commands that did something and did not only look. */
export const changes = (host) => host.dockerRuns.filter(([command]) => !["ps", "images", "context"].includes(command));

export function makeView() {
  const messages = [];
  return {
    messages,
    visible: true,
    webview: {
      cspSource: "https://webview.invalid",
      asWebviewUri: (uri) => `https://webview.invalid/${uri.fsPath.replaceAll(path.sep, "/")}`,
      onDidReceiveMessage(callback) { this.send = callback; return { dispose: () => { this.unsubscribed = true; } }; },
      async postMessage(message) { messages.push(structuredClone(message)); return true; }
    },
    reveal() { this.revealed = true; },
    show(preserveFocus) { this.shown = { preserveFocus }; },
    onDidChangeViewState(callback) { this.change = () => callback({ webviewPanel: this }); },
    onDidChangeVisibility(callback) { this.change = callback; },
    onDidDispose(callback) { this.dispose = callback; }
  };
}

/**
 * Every option replaces one answer of the user or the machine:
 * `confirm` answers a modal, `pick` a quick pick, `external` a forwarded address.
 * `scan` answers a one-shot scan, which otherwise finds what was published last. `docker` answers a docker command.
 * `lives` tells whether a process still runs, which otherwise ends with its signal.
 * `folders` are open in the window, as paths or as URIs. `home` and `account` are the user's own folder and name, and
 * the computer is up for `uptime` seconds.
 * `settings` are the user's, `workspaceSettings` those in the file of a workspace, and `folderSettings` those of every
 * folder, by its path. `update` is what happens when one of them is to be written.
 * `listening` tells who is at a port that no row shows: somebody who "answers" there, or who only keeps it "busy". Where
 * nobody is, a "silent" port gives no answer at all, and "nowhere" is an address that this computer does not have.
 * `disk` replaces functions of `node:fs/promises`. `read` is what a file holds that is read without waiting, if it is
 * not the page.
 * `answer` answers a message with buttons, `save` the dialog that asks where to save, and `write` is what a disk does.
 * `kept` is what VS Code keeps for the open workspace. Another host with the same is this window after a reload.
 * `documents` are the files that VS Code has open. A window that can hold several folders has a `workspaceFile`.
 * `tasks`, `terminals`, `running` and `executeTask` are for the tasks of VS Code, which are at the test's `desk`. `tabs`
 * are for those of the editor, which are at its `row`.
 * `env` are the variables of the extension's own process, `pid` is its number, and `platform` is the system that it runs
 * on. `storage` is the folder on the disk that VS Code gives to the extension in all windows, or an address that leads to
 * it. Without one it has none.
 * `wait` is what happens while the extension waits. `version` is that of VS Code.
 */
export function openHost({
  settings = {}, stored = {}, remoteName, extensionMode = 1, exists = () => true, html = "<head></head>",
  confirm = () => undefined, pick = () => undefined, scan, docker = () => "", external = (uri) => uri,
  execute = () => undefined, spawn = () => {}, kill = () => true, lives, folders, home = "/home/dev", account = () => "dev", uptime = 0,
  answer = () => undefined, save = () => undefined, write = () => {}, kept = {},
  workspaceSettings, folderSettings = {}, update = () => {}, listening = () => undefined, documents = [], workspaceFile, disk,
  tasks, terminals, running, executeTask, env = {}, platform = "linux", read = () => undefined, wait = () => {}, tabs,
  pid = 1000, storage, version = "1.148.0"
} = {}) {
  const configured = { binaryPath: "portharbour", docker: false, intervalMs: 700, ...settings };
  const commands = new Map();
  const configListeners = [];
  const folderListeners = [];
  const { desk, api, window } = makeTasks({ tasks, terminals, running, execute: executeTask });
  const { row, tabGroups, TabInputWebview } = makeTabs(tabs);
  let published = frame();
  const host = {
    folders, desk, row,
    /** The scanner's clock for the frames to come. */
    now: 42,
    /** How many seconds the computer is up. */
    uptime,
    kept,
    /** The buttons of every message, the dialogs that asked where to save, and the files written since. */
    offers: [], saves: [], files: [],
    /** The settings that were written, and each trial at a port: "connect" or "listening", the port and the address. */
    updates: [], tried: [],
    /** How many milliseconds the extension has waited. No test waits for them. */
    waited: 0,
    /** What the conditions of key bindings can ask for. */
    context: {},
    /** The processes that a signal has ended. */
    ended: new Set(),
    children: [], scans: [], executed: [], prompts: [], notices: [], picks: [], terminals: [], copied: [], kills: [],
    /** The arguments of every docker command that ended, and every docker process that runs on. */
    dockerRuns: [], dockerChildren: [], progress: [], stored, panels: [], statusBarItem: { show() { this.shown = true; } }
  };
  const uri = (value, fsPath) => ({ fsPath, toString: () => value });
  const tellChange = (keys) => {
    const affectsConfiguration = (name) => keys.some((key) => `harbour.${key}` === name);
    for (const callback of configListeners) callback({ affectsConfiguration });
  };
  const notify = (kind) => async (text, ...buttons) => {
    host.notices.push([kind, text]);
    host.offers.push(buttons);
    return answer(text, ...buttons);
  };
  const vscode = {
    ...api, TabInputWebview, version,
    ExtensionMode: { Development: 2 }, StatusBarAlignment: { Left: 1 }, ViewColumn: { Active: 1 },
    ProgressLocation: { Window: 10 }, ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    EventEmitter: class {
      listeners = [];
      event = (callback) => { this.listeners.push(callback); return { dispose() {} }; };
      fire(value) { for (const callback of this.listeners) callback(value); }
    },
    Uri: {
      joinPath: (root, ...parts) => uri("joined", path.join(root.fsPath, ...parts)),
      file: (fsPath) => uri("file://" + fsPath, fsPath),
      parse: (value) => uri(value)
    },
    env: {
      remoteName,
      asExternalUri: async (value) => external(value),
      clipboard: { writeText: async (text) => { host.copied.push(text); } }
    },
    commands: {
      registerCommand: (name, callback) => commands.set(name, callback),
      async executeCommand(...args) {
        if (args[0] === "setContext") host.context[args[1]] = args[2];
        else {
          host.executed.push(args);
          return execute(...args);
        }
      }
    },
    window: Object.assign(window, {
      tabGroups,
      createStatusBarItem: (...args) => Object.assign(host.statusBarItem, { args }),
      registerWebviewViewProvider: (id, provider, options) => { host.sidebar = { id, provider, options }; },
      createWebviewPanel: (...args) => {
        const panel = Object.assign(makeView(), { args });
        host.panels.push(panel);
        return panel;
      },
      async showWarningMessage(...args) {
        if (!args[1]?.modal) return notify("warning")(...args);
        host.prompts.push(args);
        return confirm(...args);
      },
      showInformationMessage: notify("info"),
      showErrorMessage: notify("error"),
      setStatusBarMessage: (text) => { host.notices.push(["status", text]); },
      showQuickPick: async (items, options, token) => {
        const shown = await items;
        // A list that is called off before it has anything to show is not seen.
        if (token?.isCancellationRequested) return undefined;
        host.picks.push({ items: shown, options });
        return pick(shown, options);
      },
      showSaveDialog: async (options) => {
        host.saves.push(options);
        const chosen = await save(options);
        return chosen && uri(`file://${chosen}`, chosen);
      },
      withProgress: async ({ title }, task) => { host.progress.push(title); return task(); },
      createTerminal: (options) => {
        const terminal = { options, show() { this.shown = true; }, dispose() { this.disposed = true; } };
        host.terminals.push(terminal);
        return terminal;
      }
    }),
    workspace: {
      /** A fresh copy at each look, as in VS Code. */
      get workspaceFolders() {
        return host.folders?.map((at, index) => {
          const its = typeof at === "string" ? { scheme: "file", ...uri(`file://${at}`, at) } : at;
          return { uri: its, name: path.basename(its.fsPath ?? String(its)), index };
        });
      },
      onDidChangeWorkspaceFolders: (callback) => { folderListeners.push(callback); },
      textDocuments: documents,
      workspaceFile: workspaceFile && uri(`file://${workspaceFile}`, workspaceFile),
      fs: {
        async writeFile({ fsPath }, bytes) {
          write(fsPath);
          host.files.push({ path: fsPath, text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) });
        }
      },
      getConfiguration: (_, folder) => ({
        get: (key, fallback) => configured[key] ?? fallback,
        inspect: (key) => {
          const valueIn = (at) => folderSettings[at?.fsPath ?? at]?.[key];
          // Without a file of its own, a workspace is its one folder.
          const isFolder = !workspaceSettings && host.folders?.length === 1;
          return {
            key: `harbour.${key}`, globalValue: configured[key], workspaceFolderValue: valueIn(folder),
            workspaceValue: isFolder ? valueIn(host.folders[0]) : workspaceSettings?.[key]
          };
        },
        async update(key, value, target) {
          host.updates.push({ folder: folder?.fsPath, key, value, target });
          await update(key, value, target);
          folderSettings[folder.fsPath] = { ...folderSettings[folder.fsPath], [key]: value };
          tellChange([key]);
        }
      }),
      onDidChangeConfiguration: (callback) => { configListeners.push(callback); }
    }
  };
  function execFile() {}
  execFile[promisify.custom] = async (binary, args, options) => {
    if (binary === "docker") {
      host.dockerRuns.push(args);
      return { stdout: await docker(args, options) };
    }
    host.scans.push({ binary, args, options });
    const result = scan ? await scan(host.scans.length) : published;
    return { stdout: typeof result === "string" ? result : JSON.stringify(result) };
  };
  /** Stands in for a port of this computer. What comes of a trial there is told a moment later. */
  const tryPort = (emitter, event, { port, host: at }, failure) => {
    host.tried.push([event, port, at]);
    setImmediate(() => {
      const who = listening(port, at);
      if (event === "connect" && who === "silent") return;
      const code = who === "nowhere" ? "EADDRNOTAVAIL" : failure(who);
      if (code) emitter.emit("error", Object.assign(new Error(`${event} ${code}`), { code }));
      else emitter.emit(event);
    });
    return emitter;
  };
  class Server extends EventEmitter {
    listen(at, listens) { tryPort(this.once("listening", listens), "listening", at, (who) => who === "busy" && "EADDRINUSE"); }
    close(closed) { setImmediate(closed); }
  }
  const mocks = {
    vscode,
    "node:net": {
      isIP,
      createServer: () => new Server(),
      connect: (at) => tryPort(Object.assign(new EventEmitter(), { destroy() {} }), "connect", at,
        (who) => who !== "answers" && "ECONNREFUSED")
    },
    "node:fs": { existsSync: exists, readFileSync: (file) => read(file) ?? html, rmSync },
    ...(disk && { "node:fs/promises": { ...fsPromises, ...disk } }),
    "node:timers/promises": { setTimeout: async (ms) => { host.waited += ms; wait(); } },
    "node:os": { homedir: () => home, userInfo: () => ({ username: account() }), uptime: () => host.uptime },
    "node:child_process": {
      execFile,
      spawn(binary, args) {
        spawn(binary);
        const child = Object.assign(new EventEmitter(), {
          binary, args, stdout: new PassThrough(), stderr: new PassThrough(),
          kill(signal) { this.signal = signal; return true; }
        });
        (binary === "docker" ? host.dockerChildren : host.children).push(child);
        return child;
      }
    }
  };
  const module = { exports: {} };
  run(module, (id) => mocks[id] ?? require(id), {
    pid, platform, arch: "x64", env,
    kill(pid, signal) {
      // Signal 0 only asks whether the process is there.
      if (signal === 0) {
        if (lives ? lives(pid) : !host.ended.has(pid)) return true;
        throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
      }
      host.kills.push([pid, signal]);
      const sent = kill(pid, signal);
      host.ended.add(pid);
      return sent;
    }
  });
  module.exports.activate({
    subscriptions: [], extensionUri: { fsPath: "." }, extensionPath: ".", extensionMode,
    // Unlike that of a remote window, the one of a desktop is not the address of a file.
    globalStorageUri: typeof storage !== "string" ? storage : {
      ...uri(`vscode-userdata:${storage}`, storage), scheme: "vscode-userdata", with: () => uri(`file://${storage}`, storage)
    },
    globalState: { get: (key) => stored[key], update: async (key, value) => { stored[key] = value; } },
    // Unlike the other, this one keeps what a file could: the text of a value.
    workspaceState: {
      get: (key) => kept[key] && JSON.parse(kept[key]),
      update: async (key, value) => { kept[key] = JSON.stringify(value); }
    }
  });
  return Object.assign(host, {
    deactivate: module.exports.deactivate,
    command: (name, ...args) => commands.get(name)(...args),
    commandNames: () => [...commands.keys()],
    /** Changes the user's settings or, with a path, those of that folder. */
    configure(change, folder) {
      if (folder) folderSettings[folder] = { ...folderSettings[folder], ...change };
      else Object.assign(configured, change);
      tellChange(Object.keys(change));
    },
    /** Has these folders open from now on. */
    openFolders(...folders) {
      host.folders = folders;
      for (const callback of folderListeners) callback();
    },
    /** Sends one frame through the running scanner. */
    publish(...conns) {
      published = { ...frame(...conns), ts: host.now };
      host.children.at(-1).stdout.write(JSON.stringify(published) + "\n");
    }
  });
}
