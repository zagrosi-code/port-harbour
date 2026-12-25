import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { promisify } from "node:util";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const socket = {
  port: 3010, proto: "TCP", state: "LISTEN", pid: 123, process: "node", user: "développeur",
  local: "127.0.0.1:3010", remote: "*:*", service: "", ipv6: false
};
const snapshot = { ts: 42, listening_only: true, scan_ms: 1, conns: [socket] };
const stopMessage = { ...socket, type: "rowAction", action: "stop" };
const flush = () => new Promise((resolve) => setImmediate(resolve));

// Exercise the public modules with the same CommonJS boundary as the VS Code host.
function compile(entry) {
  const { outputFiles } = buildSync({
    entryPoints: [entry], bundle: true, write: false, platform: "node", external: ["vscode"]
  });
  return compileFunction(outputFiles[0].text, ["module", "require", "setInterval", "clearInterval", "process"]);
}
const extensionModule = compile("src/extension.ts");
const dockerModule = compile("src/dockerScanner.ts");

function load(moduleFunction, replacements, timers = globalThis) {
  const module = { exports: {} };
  moduleFunction(module, (id) => replacements[id] ?? require(id), timers.setInterval, timers.clearInterval, replacements.process ?? process);
  return module.exports;
}

function makeProcess() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = (signal) => { child.signal = signal; return true; };
  return child;
}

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
  const vscode = {
    ExtensionMode: { Development: 2 }, StatusBarAlignment: { Left: 1 }, ViewColumn: { Active: 1 },
    Uri: { joinPath: (root, ...parts) => ({ fsPath: path.join(root.fsPath, ...parts) }) },
    commands: { registerCommand: (name, cb) => commands.set(name, cb) },
    window: {
      registerWebviewViewProvider: (_, value) => { provider = value; },
      createStatusBarItem: () => ({ show() {} }),
      createWebviewPanel: () => panel,
      showWarningMessage: async (...args) => { prompts.push(args); return confirm(); },
      showInformationMessage: (text) => notices.push(text),
      showErrorMessage: (text) => notices.push(text)
    },
    workspace: {
      onDidChangeConfiguration() {}, onDidChangeWorkspaceFolders() {}, getConfiguration: () => ({ get: (key) => settings[key] })
    }
  };
  function execFile() {}
  execFile[promisify.custom] = async (binary) => ({ stdout: binary === "docker" ? "" : JSON.stringify(snapshot) });
  const extension = load(extensionModule, {
    vscode,
    process: { platform: process.platform, arch: process.arch, kill: (...args) => { kills.push(args); return kill(); } },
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

const CONTAINER_ID = "0123456789abcdef".repeat(4);
/** One line of what Docker answers about containers. */
const container = (extra) => JSON.stringify({
  id: CONTAINER_ID, name: "api", image: "demo", state: "running", status: "Up", ports: "", project: "", service: "", ...extra
});

function startDocker() {
  const jobs = [];
  const endpoints = [];
  const messages = [];
  const timer = new Set();
  const streams = [];
  function execFile() {}
  execFile[promisify.custom] = (_binary, args, options) => {
    if (args[0] === "context") {
      endpoints.push(args);
      return Promise.resolve({ stdout: "unix:///var/run/docker.sock\n" });
    }
    const job = { ...Promise.withResolvers(), command: args[0], args, options };
    jobs.push(job);
    return job.promise;
  };
  const { DockerScanner } = load(dockerModule, {
    "node:child_process": { spawn: (binary, args) => {
      const stream = Object.assign(makeProcess(), { binary, args });
      streams.push(stream);
      return stream;
    }, execFile }
  }, {
    setInterval: (f) => { timer.add(f); return f; },
    clearInterval: (f) => timer.delete(f)
  });
  const scanner = new DockerScanner((msg) => messages.push(msg), 250);
  scanner.start();
  return { scanner, messages, jobs, endpoints, streams, events: streams[0], tick: () => timer.forEach((f) => f()) };
}

test("preserves Docker snapshots, events and daemon-unavailable results", async () => {
  const { scanner, messages, jobs, events, tick } = startDocker();
  assert.deepEqual(jobs.map((j) => j.command), ["ps", "images"]);
  jobs[0].resolve({ stdout: container({ ports: "127.0.0.1:3100->3000/tcp" }) });
  jobs[1].resolve({ stdout: JSON.stringify({ ID: "sha256:123456789012345", Repository: "demo", Tag: "v1", Size: "2MB" }) });
  await flush();
  const { scan_ms, ...data } = messages[0].data;
  assert.ok(scan_ms >= 0);
  assert.deepEqual(data, {
    available: true, containers: [{ id: CONTAINER_ID, image: "demo", name: "api", state: "running", status: "Up",
      health: undefined, project: undefined, service: undefined,
      ports: [{ host_ip: "127.0.0.1", host_port: 3100, container_port: 3000, proto: "TCP" }] }],
    images: [{ id: "123456789012", repository: "demo", tag: "v1", size: "2MB", size_bytes: 2 * 1024 ** 2, created: "" }]
  });
  events.stdout.write('{"Type":"container","Action":"start",');
  events.stdout.write('"id":"123","time":17,"Actor":{"Attributes":{"name":"api","image":"demo"}}}\n');
  assert.deepEqual(messages[1], { type: "event",
    data: { type: "container", action: "start", id: "123", time: 17, name: "api", image: "demo" } });
  tick();
  jobs[2].reject(new Error("docker unavailable"));
  jobs[3].resolve({ stdout: "" });
  await flush();
  const { scan_ms: _, ...failed } = messages[2].data;
  assert.deepEqual(failed, { available: false, error: "docker unavailable", containers: [], images: [] });
  scanner.dispose();
  assert.equal(events.signal, "SIGTERM");
});

test("Docker is asked in fixed words, and lines that cannot be read are left out", async () => {
  const { scanner, messages, jobs, endpoints, events } = startDocker();
  assert.deepEqual(endpoints, [["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]]);
  assert.deepEqual(jobs.map(({ args }) => args), [
    ["ps", "--all", "--no-trunc", "--format", '{"id":{{json .ID}},"name":{{json .Names}},"image":{{json .Image}},'
      + '"state":{{json .State}},"status":{{json .Status}},"ports":{{json .Ports}},'
      + '"project":{{json (.Label "com.docker.compose.project")}},"service":{{json (.Label "com.docker.compose.service")}},'
      + '"folder":{{json (.Label "com.docker.compose.project.working_dir")}}}'],
    ["images", "--no-trunc", "--format", "{{json .}}"]
  ]);
  assert.deepEqual([events.binary, ...events.args], ["docker", "events", "--format", "{{json .}}", "--filter", "type=container"]);

  jobs[0].resolve({ stdout: ["not json", "", container({ name: "web" }), "null", container({ name: "idle" }), "{"].join("\n") });
  jobs[1].resolve({ stdout: [{ ID: "sha256:abcdefabcdefabcdef", Repository: "shop", Tag: "1.0", Size: "1.5GB", CreatedAt: "yesterday" },
    { ID: "0123", VirtualSize: "12kB", CreatedSince: "2 days ago" }, { Size: "0B" }, { Size: "a lot" }].map((image) => JSON.stringify(image)).join("\n") });
  await flush();
  const [{ data: { containers, images } }] = messages;
  assert.deepEqual(containers.map(({ name }) => name), ["web", "idle"]);
  assert.deepEqual(images, [
    { id: "abcdefabcdef", repository: "shop", tag: "1.0", size: "1.5GB", size_bytes: 1.5 * 1024 ** 3, created: "yesterday" },
    { id: "0123", repository: "<none>", tag: "<none>", size: "12kB", size_bytes: 12 * 1024, created: "2 days ago" },
    { id: "", repository: "<none>", tag: "<none>", size: "0B", size_bytes: 0, created: "" },
    { id: "", repository: "<none>", tag: "<none>", size: "a lot", size_bytes: 0, created: "" }
  ]);
  scanner.dispose();
});

test("an event keeps what Docker says about it, and a line without an action is no event", () => {
  const { scanner, messages, events } = startDocker();
  const sent = (raw) => {
    messages.length = 0;
    events.stdout.write((typeof raw === "string" ? raw : JSON.stringify(raw)) + "\n");
    return messages.map(({ data }) => data);
  };
  for (const raw of ["", "not json", "null", "{}", { Action: 7 }]) assert.deepEqual(sent(raw), []);
  assert.deepEqual(sent({ Type: "container", Action: "die", Actor: { ID: "abc", Attributes: { name: "web", image: "shop:1", exitCode: "3" } }, time: 5 }),
    [{ type: "container", action: "die", id: "abc", name: "web", image: "shop:1", time: 5 }]);
  const before = Date.now() / 1000;
  const [bare] = sent({ Action: "pause", from: "shop:2" });
  assert.ok(bare.time >= before && bare.time <= Date.now() / 1000);
  assert.deepEqual({ ...bare, time: 0 }, { type: "container", action: "pause", id: "", name: undefined, image: "shop:2", time: 0 });
  scanner.dispose();
});

test("a Docker that does not answer says why, in its own words when it has any", async () => {
  for (const [failure, said] of [
    [{ stderr: "Cannot connect to the Docker daemon at unix:///run/docker.sock.\nIs the docker daemon running?\n" },
      "Cannot connect to the Docker daemon at unix:///run/docker.sock. Is the docker daemon running?"],
    [{ code: "ENOENT", stderr: "" }, "The docker command was not found."]
  ]) {
    const { scanner, messages, jobs } = startDocker();
    jobs[1].reject(Object.assign(new Error("Command failed: docker images"), failure));
    await flush();
    assert.equal(messages[0].data.error, said);
    scanner.dispose();
  }
});

test("a Docker command that hangs is given up, even if it never ends, and the next poll asks again", async (t) => {
  const limit = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => limit.signal);
  const { scanner, messages, jobs, tick } = startDocker();
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[20_000]]);
  assert.ok(jobs.every(({ options }) => options.timeout === undefined), "`timeout` would wait until the command really ends");
  limit.abort();
  assert.ok(jobs.every(({ options }) => options.signal.aborted));
  jobs.forEach((job) => job.reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" })));
  await flush();
  assert.deepEqual([messages[0].data.available, messages[0].data.error], [false, "Docker did not answer in time."]);
  timeout.mock.restore();
  tick();
  assert.equal(jobs.length, 4);
  scanner.dispose();
});

test("asking again at once overtakes a poll that began before", async () => {
  const { scanner, messages, jobs } = startDocker();
  scanner.refresh();
  assert.equal(jobs.length, 4);
  assert.ok(jobs.slice(0, 2).every(({ options }) => options.signal.aborted));
  jobs[0].resolve({ stdout: container({ name: "before" }) });
  jobs[1].resolve({ stdout: "" });
  await flush();
  assert.deepEqual(messages, []);
  jobs[2].resolve({ stdout: container({ name: "after" }) });
  jobs[3].resolve({ stdout: "" });
  await flush();
  assert.deepEqual(messages.map(({ data }) => data.containers[0].name), ["after"]);
  scanner.dispose();
});

test("slow Docker scans stay single-flight and disposal cancels pending work", async () => {
  const { scanner, jobs, messages, events, tick } = startDocker();
  tick();
  assert.equal(jobs.length, 2);
  scanner.dispose();
  assert.equal(events.signal, "SIGTERM");
  assert.ok(jobs.every((j) => j.options.signal?.aborted));
  jobs.forEach((j) => j.resolve({ stdout: "" }));
  events.stdout.write('{"Type":"container","Action":"start"}\n');
  await flush();
  tick();
  assert.equal(jobs.length, 2);
  assert.deepEqual(messages, []);
});

test("Docker events resume after daemon recovery and preserve split UTF-8", async () => {
  const { scanner, jobs, streams, events, messages } = startDocker();
  scanner.start();
  assert.equal(streams.length, 1);
  events.emit("error", new Error("daemon unavailable"));
  jobs.forEach((j) => j.resolve({ stdout: "" }));
  await flush();
  assert.equal(streams.length, 2);
  const line = Buffer.from('{"Action":"start","Actor":{"Attributes":{"name":"café"}}}\n');
  const split = line.indexOf("é") + 1;
  streams[1].stdout.write(line.subarray(0, split));
  streams[1].stdout.write(line.subarray(split));
  assert.equal(messages.at(-1).data.name, "café");
  scanner.dispose();
});
