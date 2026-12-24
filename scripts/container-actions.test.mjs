import assert from "node:assert/strict";
import test from "node:test";
import { CONTAINER_ID, changes, container, dockerWith, flush, listener, makeView, openHost, printed } from "./extension-host.mjs";

const OTHER_ID = "0ff5e71d".repeat(8);
const ACTIONS = ["open", "logs", "start", "stop", "restart"];
const yes = (_question, _options, word) => word;

/** An open sidebar over a Docker with these containers. `act` sends what the tab's buttons send. */
async function moor(t, containers, { found, change, temporary, ...options } = {}) {
  const host = openHost({ settings: { docker: true }, docker: dockerWith(containers, { found, change, temporary }), ...options });
  t.after(host.deactivate);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  await flush();
  const send = async (message) => { view.webview.send(message); await flush(); };
  return Object.assign(host, {
    view, send,
    act: (action, extra) => send({ type: "containerAction", id: CONTAINER_ID, action, ...extra }),
    changes: () => changes(host),
    looks: () => host.dockerRuns.filter((args) => args.includes("--filter")),
    polls: () => host.dockerRuns.filter(([command]) => command === "images").length,
    shown: () => view.messages.findLast(({ type }) => type === "docker_snapshot").data.containers[0]
  });
}
const effects = (host) => [host.changes(), host.prompts, host.terminals, host.executed, host.notices];
const NOTHING = [[], [], [], [], []];

test("start, stop and restart each run one fixed docker command with the container's full ID", async (t) => {
  for (const [action, state, done] of [["start", "exited", "Started"], ["stop", "running", "Stopped"], ["restart", "running", "Restarted"]]) {
    const host = await moor(t, [container({ state })], { confirm: yes });
    await host.act(action, { name: "other", image: "other", args: ["--rm"], port: 1 });
    assert.deepEqual(host.changes(), [[action, CONTAINER_ID]]);
    assert.deepEqual(host.notices, [["status", `${done} shop-web-1`]]);
  }
});

test("stop and restart ask first and name the container, and a no leaves it alone", async (t) => {
  const host = await moor(t, [container()]);
  await host.act("stop");
  await host.act("restart");
  const detail = "Image shop/web:1, Compose project shop";
  assert.deepEqual(host.prompts, [
    ["Stop container shop-web-1?", { modal: true, detail }, "Stop"],
    ["Restart container shop-web-1?", { modal: true, detail }, "Restart"]
  ]);
  assert.deepEqual([host.changes(), host.looks(), host.notices], [[], [], []]);

  const alone = await moor(t, [container({ project: "" })]);
  await alone.act("stop");
  assert.equal(alone.prompts[0][1].detail, "Image shop/web:1");
});

test("a stop says when Docker deletes the container with it, which a restart does not do", async (t) => {
  const host = await moor(t, [container()], { temporary: true });
  await host.act("stop");
  await host.act("restart");
  assert.deepEqual(host.prompts.map(([, { detail }]) => detail), [
    "Image shop/web:1, Compose project shop. Docker deletes this container as soon as it stops.",
    "Image shop/web:1, Compose project shop"
  ]);
  assert.deepEqual(host.dockerRuns.filter(([command]) => command === "inspect"),
    [["inspect", "--type", "container", "--format", "{{.HostConfig.AutoRemove}}", CONTAINER_ID]]);
});

test("a Docker that cannot say whether it deletes the container is told of, and nothing is asked", async (t) => {
  const answer = dockerWith([container()]);
  const host = await moor(t, [], { confirm: yes, docker: (args) => {
    if (args[0] === "inspect") throw Object.assign(new Error("Command failed"), { stderr: "Cannot connect" });
    return answer(args);
  } });
  await host.act("stop");
  assert.deepEqual([host.prompts, host.changes(), host.notices], [[], [], [["error", "Stop failed for shop-web-1: Cannot connect"]]]);
});

test("a container does only what its state allows, whatever a message asks", async (t) => {
  for (const [state, offered] of [
    ["running", ["open", "logs", "stop", "restart"]], ["paused", ["logs", "stop", "restart"]], ["restarting", ["logs", "stop", "restart"]],
    ["exited", ["start", "logs"]], ["created", ["start"]], ["removing", []], ["dead", []], ["constructor", []], ["", []]
  ]) {
    for (const action of [...ACTIONS, "rm", "kill", "toString", "", null, ["stop"]]) {
      const host = await moor(t, [container({ state })], { confirm: yes });
      await host.act(action, { port: 8080 });
      const did = host.changes().length + host.terminals.length + host.executed.length;
      assert.equal(did, offered.includes(action) ? 1 : 0, `${state} ${action}`);
    }
  }
});

test("a message can only point at a container of the latest snapshot", async (t) => {
  let containers = [container()];
  const host = await moor(t, () => containers, { confirm: yes });
  for (const id of [OTHER_ID, CONTAINER_ID.slice(0, 12), "shop-web-1", "--all", `${CONTAINER_ID} --rm`, "", null, undefined, 7, [CONTAINER_ID]]) {
    for (const action of ACTIONS) await host.act(action, { id, port: 8080 });
  }
  for (const message of [{ type: "containerAction" }, { type: "dockerRun", args: ["rm", CONTAINER_ID] }]) await host.send(message);
  assert.deepEqual(effects(host), NOTHING);

  containers = [];
  await host.act("logs");
  host.configure({ docker: false });
  host.configure({ docker: true });
  await flush();
  host.terminals.length = 0;
  for (const action of ACTIONS) await host.act(action, { port: 8080 });
  assert.deepEqual(effects(host), NOTHING, "a container that is gone");

  const closed = await moor(t, [container()], { confirm: yes });
  closed.command("harbour.close");
  for (const action of ACTIONS) await closed.act(action, { port: 8080 });
  assert.deepEqual(effects(closed), NOTHING, "a closed harbour");
});

test("after a yes Docker is asked again, and only the same container in the same state is touched", async (t) => {
  for (const [change, found, touched] of [
    ["nothing", [container()], true],
    ["only its uptime and health", [container({ status: "Up 3 minutes (unhealthy)" })], true],
    ["it stopped", [container({ state: "exited" })], false],
    ["it was paused", [container({ state: "paused" })], false],
    ["it was renamed", [container({ name: "shop-web-2" })], false],
    ["it was removed", [], false],
    ["another took its name", [container({ id: OTHER_ID })], false]
  ]) {
    for (const [action, word] of [["stop", "Stop"], ["restart", "Restart"]]) {
      const answer = Promise.withResolvers();
      const host = await moor(t, [container()], { found, confirm: () => answer.promise });
      await host.act(action);
      assert.deepEqual(host.looks(), [], "a look before the answer proves nothing");
      answer.resolve(word);
      await flush();
      assert.deepEqual(host.looks().map((args) => args.slice(0, 5)), [["ps", "--all", "--no-trunc", "--filter", `id=${CONTAINER_ID}`]]);
      assert.deepEqual(host.changes(), touched ? [[action, CONTAINER_ID]] : [], change);
      if (!touched) {
        assert.deepEqual(host.notices, [["info", "Container shop-web-1 changed since the question opened, so nothing was done."]], change);
      }
    }
  }
});

test("one question at a time, for containers and processes together", async (t) => {
  const row = listener();
  const stopProcess = { ...row, type: "rowAction", action: "stop" };
  const stopContainer = { type: "containerAction", action: "stop", id: CONTAINER_ID };
  const stopOther = { type: "containerAction", action: "restart", id: OTHER_ID };
  for (const [first, ...others] of [[stopContainer, stopContainer, stopOther, stopProcess], [stopProcess, stopContainer]]) {
    const answer = Promise.withResolvers();
    const host = await moor(t, [container(), container({ id: OTHER_ID, name: "shop-db-1" })], { confirm: () => answer.promise });
    host.publish(row);
    await host.send(first);
    for (const message of others) await host.send(message);
    assert.equal(host.prompts.length, 1);
    answer.resolve(undefined);
    await flush();
    assert.deepEqual([host.changes(), host.kills, host.notices], [[], [], []]);
    await host.send(others.at(-1));
    assert.equal(host.prompts.length, 2, "an answered question makes room for the next");
  }
});

test("a yes no longer counts while Docker works on the container for another view", async (t) => {
  const answer = Promise.withResolvers();
  let state = "running";
  const host = await moor(t, () => [container({ state })], {
    found: [container()], confirm: () => answer.promise, change: () => new Promise(() => {})
  });
  await host.act("stop");
  state = "exited";
  host.configure({ docker: false });
  host.configure({ docker: true });
  await flush();
  await host.act("start");
  answer.resolve("Stop");
  await flush();
  assert.deepEqual([host.prompts.length, host.looks(), host.changes()], [1, [], [["start", CONTAINER_ID]]]);
  assert.deepEqual(host.notices, [["info", "Starting shop-web-1 is still under way."]]);
  assert.equal(host.shown().busy, "start");
});

test("a container shows what Docker is doing to it until Docker tells its new state", async (t) => {
  const work = Promise.withResolvers();
  let state = "running";
  const host = await moor(t, () => [container({ state })], { confirm: yes, change: () => work.promise });
  assert.deepEqual([host.shown().state, host.shown().busy], ["running", undefined]);
  await host.act("stop");
  assert.deepEqual([host.shown().state, host.shown().busy], ["running", "stop"]);
  assert.deepEqual(host.progress, ["Stopping shop-web-1"]);
  await host.act("restart");
  await host.act("stop");
  assert.deepEqual([host.prompts.length, host.changes().length], [1, 1], "one change at a time");

  const late = makeView();
  host.sidebar.provider.resolveWebviewView(late);
  late.webview.send({ type: "ready" });
  assert.equal(late.messages.findLast(({ type }) => type === "docker_snapshot").data.containers[0].busy, "stop");

  const polls = host.polls();
  state = "exited";
  work.resolve("");
  await flush();
  assert.equal(host.polls(), polls + 1, "the outcome shows at once and not after an interval");
  const { data } = late.messages.findLast(({ type }) => type === "docker_snapshot");
  assert.deepEqual([data.containers[0].state, data.containers[0].busy], ["exited", undefined]);
});

test("a failure shows Docker's own message as one short line that steers nothing", async (t) => {
  const stderr = "Error response from daemon: no [Docs](command:x) $(alert)\u202E\nError: failed to start containers\n" + "y".repeat(5000);
  const fail = () => { throw Object.assign(new Error("Command failed: docker"), { stderr }); };
  for (const [action, word, state] of [["start", "Start", "exited"], ["stop", "Stop", "running"], ["restart", "Restart", "running"]]) {
    const host = await moor(t, [container({ state })], { confirm: yes, change: fail });
    await host.act(action);
    const [[kind, text], ...others] = host.notices;
    assert.deepEqual([kind, others], ["error", []]);
    assert.ok(text.startsWith(`${word} failed for shop-web-1: Error response from daemon: no [Docs] (command:x) $ (alert) Error: failed to start`), text);
    assert.ok(text.length < 600);
    assert.equal(host.shown().busy, undefined, "it can be tried again");
  }
  const silent = await moor(t, [container()], { confirm: yes, found: () => { throw Object.assign(new Error("Command failed"), { stderr: "Cannot connect" }); } });
  await silent.act("stop");
  assert.deepEqual([silent.changes(), silent.notices], [[], [["error", "Stop failed for shop-web-1: Cannot connect"]]]);
});

test("a container command that hangs is given up", async (t) => {
  const limits = [];
  const host = await moor(t, [container()], { confirm: yes, change: () => {
    throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
  } });
  t.mock.method(AbortSignal, "timeout", (ms) => { limits.push(ms); return new AbortController().signal; });
  await host.act("stop");
  assert.ok(limits.includes(600_000), "a container may take long to stop, and some versions of Docker cut that short with the command");
  assert.deepEqual(host.notices, [["error", "Stop failed for shop-web-1: Docker did not answer in time."]]);
});

test("what a container is called becomes neither a link nor an icon nor a second line", async (t) => {
  const hostile = "web](command:x) $(alert)\u202E\nyes";
  const clean = "web] (command:x) $ (alert) yes";
  const host = await moor(t, [container({ name: hostile, image: hostile, project: hostile })], { confirm: yes });
  await host.act("stop");
  await host.act("logs");
  assert.deepEqual(host.prompts, [[`Stop container ${clean}?`, { modal: true, detail: `Image ${clean}, Compose project ${clean}` }, "Stop"]]);
  assert.deepEqual([host.notices, host.progress], [[["status", `Stopped ${clean}`]], [`Stopping ${clean}`]]);
  assert.equal(host.terminals[0].options.name, `Logs: ${clean}`);
  assert.deepEqual(host.changes(), [["stop", CONTAINER_ID]]);
});

test("a container opens at a port it publishes, where this machine can reach it", async (t) => {
  const opened = (host) => host.executed.map(([command, uri]) => [command, String(uri)]);
  for (const [ports, port, url] of [
    ["0.0.0.0:8080->80/tcp, [::]:8080->80/tcp", 8080, "http://localhost:8080"],
    ["127.0.0.1:18443->443/tcp", 18443, "https://127.0.0.1:18443"],
    ["[::1]:3000->3000/tcp", 3000, "http://localhost:3000"],
    ["192.0.2.4:3000->3000/tcp", 3000, "http://192.0.2.4:3000"],
    ["[2001:db8::4]:3000->3000/tcp", 3000, "http://[2001:db8::4]:3000"],
    ["0.0.0.0:3000-3002->3000-3002/tcp", 3002, "http://localhost:3002"],
    ["0.0.0.0:5432->8080/tcp", 5432, "http://localhost:5432"],
    ["0.0.0.0:3000-3002->3000-3002/tcp", 3003, undefined],
    ["0.0.0.0:8080->80/tcp", 80, undefined],
    ["0.0.0.0:8080->80/tcp", "8080", undefined],
    ["0.0.0.0:8080->80/tcp", undefined, undefined],
    ["0.0.0.0:8080->5432/tcp", 8080, undefined],
    ["0.0.0.0:8080->80/udp", 8080, undefined],
    ["80/tcp", 80, undefined]
  ]) {
    const host = await moor(t, [container({ ports })]);
    await host.act("open", { port, url: "https://example.invalid" });
    assert.deepEqual(opened(host), url ? [["vscode.open", url]] : [], `${ports} ${port}`);
  }

  const remote = await moor(t, [container()], { remoteName: "ssh-remote", external: (uri) => `forwarded ${uri}` });
  await remote.act("open", { port: 8080 });
  assert.deepEqual(opened(remote), [["vscode.open", "forwarded http://localhost:8080"]]);
  const failing = await moor(t, [container()], { external: () => { throw new Error("no tunnel"); } });
  await failing.act("open", { port: 8080 });
  assert.deepEqual(failing.notices, [["error", "Open in browser failed for shop-web-1: no tunnel"]]);
});

/** Opens the terminal that was asked for last, as VS Code does once it is on screen. */
function readTerminal(host) {
  const { pty } = host.terminals.at(-1).options;
  const log = { pty, text: "" };
  pty.onDidWrite((text) => { log.text += text; });
  pty.open();
  log.docker = host.dockerChildren.at(-1);
  return log;
}
const at = (second, text) => `2026-12-24T03:15:0${second}.000000000Z ${text}`;

test("a log follows in a terminal that takes no input, with both streams in the order they were written", async (t) => {
  const host = await moor(t, [container()]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await host.act("logs", { args: ["--details"] });
  assert.equal(host.terminals[0].options.name, "Logs: shop-web-1");
  assert.ok(host.terminals[0].shown);
  const log = readTerminal(host);
  assert.deepEqual([log.docker.binary, ...log.docker.args], ["docker", "logs", "--follow", "--timestamps", "--tail", "1000", CONTAINER_ID]);
  assert.equal(log.pty.handleInput, undefined);

  log.docker.stderr.write(at(2, "second\n") + at(4, "fourth\n"));
  const line = Buffer.from(at(3, "café\n"));
  log.docker.stdout.write(at(1, "first\n"));
  log.docker.stdout.write(line.subarray(0, line.length - 2));
  log.docker.stdout.write(line.subarray(line.length - 2));
  await flush();
  assert.equal(log.text, "", "both streams get a moment to arrive");
  t.mock.timers.tick(50);
  assert.equal(log.text, "first\r\nsecond\r\ncafé\r\nfourth\r\n");

  log.docker.stdout.write(at(5, "last words"));
  log.docker.stdout.end();
  await flush();
  log.docker.emit("close", 0, null);
  assert.match(log.text, /fourth\r\nlast words\r\n.*End of the log\./s);
  assert.equal(host.terminals[0].disposed, undefined, "the last lines of a container that died must stay readable");
});

test("a log can colour its lines, and do nothing else to the terminal", async (t) => {
  const host = await moor(t, [container()]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await host.act("logs");
  const log = readTerminal(host);
  const lines = [
    ["\u001b[1;31mred\u001b[0m\tand \u001b[38:5:9mmore\u001b[m", "\u001b[1;31mred\u001b[0m\tand \u001b[38:5:9mmore\u001b[m"],
    ["10%\r100%", "10%\r100%"],
    ["clip\u001b]52;c;cm0gLXJm\u0007board", "clipboard"],
    ["ti\u001b]0;root@host\u001b\\tle", "title"],
    ["\u001b[2J\u001b[H\u001b[?1049hclear", "clear"],
    ["\u001b[6nask\u001b[c", "ask"],
    ["\u001b\u001b[2K]52;c;cm0gLXJm\u0007joined", "]52;c;cm0gLXJmjoined"],
    ["\u009d52;c;cm0gLXJm\u009ceight\u009b2J bit", "52;c;cm0gLXJmeight2J bit"],
    ["bell\u0007 back\bspace \u000eshift", "bell backspace shift"],
    ["open\u001b]0;never closed", "open"],
    ["\u001b]".repeat(50_000) + "\rend", "\rend"]
  ];
  const started = performance.now();
  log.docker.stdout.write(lines.map(([raw]) => at(1, raw + "\n")).join(""));
  await flush();
  t.mock.timers.tick(50);
  assert.ok(performance.now() - started < 1000, "no line may hold up the other extensions");
  assert.deepEqual(log.text.split("\r\n").slice(0, -1), lines.map(([, shown]) => shown));
});

test("a log that Docker refuses says so in Docker's words", async (t) => {
  const host = await moor(t, [container()]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await host.act("logs");
  const refused = readTerminal(host);
  refused.docker.stdout.write(at(1, "before\n"));
  refused.docker.stderr.write("Error response from daemon: configured logging driver does not support reading\n");
  await flush();
  refused.docker.emit("close", 1, null);
  assert.match(refused.text, /^before\r\nError response from daemon: configured logging driver does not support reading\r\n/);

  await host.act("logs");
  const missing = readTerminal(host);
  missing.docker.emit("error", Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }));
  missing.docker.emit("close", -2, null);
  assert.match(missing.text, /The docker command was not found\./);
  assert.equal(missing.text.match(/\r\n/g).length, 1);
});

test("a log that pours is slowed down, and a line without an end still shows", async (t) => {
  const host = await moor(t, [container()]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await host.act("logs");
  const log = readTerminal(host);
  log.docker.stdout.write(at(1, "x".repeat(200_000)));
  await flush();
  assert.ok(log.docker.stdout.isPaused() && log.docker.stderr.isPaused());
  t.mock.timers.tick(50);
  assert.ok(log.text.startsWith("xxx"));
  assert.ok(!log.docker.stdout.isPaused() && !log.docker.stderr.isPaused());
});

test("each container has one log terminal, and its docker process ends with it", async (t) => {
  const host = await moor(t, [container(), container({ id: OTHER_ID, name: "shop-db-1" })]);
  await host.act("logs");
  const first = readTerminal(host);
  host.terminals[0].shown = false;
  await host.act("logs");
  assert.equal(host.terminals.length, 1);
  assert.ok(host.terminals[0].shown);
  await host.act("logs", { id: OTHER_ID });
  assert.equal(host.terminals.length, 2);
  const other = readTerminal(host);

  first.pty.close();
  assert.equal(first.docker.signal, "SIGTERM");
  await host.act("logs");
  assert.equal(host.terminals.length, 3, "a closed terminal is not shown again");
  const again = readTerminal(host);
  again.docker.emit("close", 0, null);
  await host.act("logs");
  assert.equal(host.terminals.length, 4, "a log that ended is followed anew");
  assert.ok(host.terminals[2].disposed);
  const last = readTerminal(host);
  again.pty.close();
  await host.act("logs");
  assert.equal(host.terminals.length, 4, "closing the old terminal leaves the new one alone");

  host.command("harbour.close");
  assert.equal(last.docker.signal, undefined, "a terminal belongs to the user, not to the harbour");
  host.deactivate();
  assert.deepEqual([last.docker.signal, other.docker.signal], ["SIGTERM", "SIGTERM"]);
});

test("the view whose question was answered gets the keyboard back, and no other", async (t) => {
  const row = listener();
  for (const message of [{ ...row, type: "rowAction", action: "stop" }, { type: "containerAction", action: "stop", id: CONTAINER_ID }]) {
    for (const answer of ["Kill", "Stop", undefined]) {
      const question = Promise.withResolvers();
      const host = await moor(t, [container()], { confirm: () => question.promise });
      host.command("harbour.show");
      const [panel] = host.panels;
      const { view: sidebar } = host;
      const focused = () => [Boolean(sidebar.shown), Boolean(panel.revealed)];
      host.publish(row);
      await host.send({ ...row, type: "rowAction", action: "copy" });
      await host.send(message);
      panel.webview.send(message);
      await flush();
      assert.deepEqual(focused(), [false, false], "nothing may take the keyboard from an open question");
      question.resolve(answer);
      await flush();
      assert.deepEqual([sidebar.shown, focused()], [{ preserveFocus: undefined }, [true, false]]);
      sidebar.shown = undefined;
      panel.webview.send(message);
      await flush();
      assert.deepEqual(focused(), [false, true]);
    }
  }
});

test("harbour.docker counts at once: off ends every docker process and runs no other", async (t) => {
  const host = await moor(t, [container()], { confirm: yes });
  await host.act("logs");
  readTerminal(host);
  const controls = () => host.view.messages.findLast(({ type }) => type === "controls");
  host.configure({ docker: false });
  assert.deepEqual(host.dockerChildren.map(({ args, signal }) => [args[0], signal]), [["events", "SIGTERM"], ["logs", "SIGTERM"]]);
  assert.equal(controls().docker, false);
  const { length } = host.dockerRuns;
  host.view.messages.length = 0;
  await host.send({ type: "ready" });
  for (const action of ACTIONS) await host.act(action, { port: 8080 });
  assert.deepEqual([host.dockerRuns.length, host.dockerChildren.length, host.prompts, host.executed], [length, 2, [], []]);
  assert.deepEqual(host.view.messages, []);
  assert.deepEqual([host.children.length, host.children[0].signal], [1, undefined], "ports are still watched");

  host.configure({ intervalMs: 500 });
  assert.deepEqual(host.view.messages, []);
  host.configure({ docker: true });
  await flush();
  assert.equal(controls().docker, true);
  assert.equal(host.shown().name, "shop-web-1");
  assert.equal(host.children.length, 1);

  const question = Promise.withResolvers();
  const asking = await moor(t, [container()], { confirm: () => question.promise });
  await asking.act("stop");
  asking.configure({ docker: false });
  question.resolve("Stop");
  await flush();
  assert.deepEqual([asking.looks(), asking.changes(), asking.notices], [[], [], []], "a yes from before");

  const look = Promise.withResolvers();
  const answers = dockerWith([container()]);
  const looking = await moor(t, [], { confirm: yes, docker: (args) => (args.includes("--filter") ? look.promise : answers(args)) });
  await looking.act("stop");
  looking.configure({ docker: false });
  look.resolve(printed([container()]));
  await flush();
  assert.deepEqual([looking.looks().length, looking.changes(), looking.notices], [1, [], []], "during the look after a yes");

  const early = await moor(t, [container()]);
  await early.act("logs");
  early.configure({ docker: false });
  const log = readTerminal(early);
  assert.deepEqual(early.dockerChildren.map(({ args }) => args[0]), ["events"], "before the terminal was on screen");
  assert.match(log.text, /End of the log\./);

  const unseen = openHost();
  unseen.configure({ docker: true });
  assert.deepEqual([unseen.dockerRuns, unseen.dockerChildren], [[], []], "nobody is looking");
});
