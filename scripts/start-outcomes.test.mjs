// What becomes of a start: a server, an end with its exit code or a long silence, and each time a way to the terminal.
import assert from "node:assert/strict";
import test from "node:test";
import { BLOG, serverOf, until } from "./expected.mjs";
import { flush, listenerAt } from "./extension-host.mjs";
import { choose, openProject, said, script, settle } from "./starts.mjs";

const tasks = (root) => [script(root, "dev", "vite --port 3000"), script(root, "build", "vite build")];
const DOCKER = {
  settings: { docker: true }, files: { "compose.yaml": "services:\n  web:\n    ports: ['3000:80']\n" }, pick: choose("compose: web")
};

/** Starts the server of port 3000. Its process has this number and a terminal of its own. */
async function start(t, options) {
  const host = await openProject(t, { tasks, pick: choose("npm: dev"), ...options });
  await host.start();
  const [run] = host.desk.started;
  assert.ok(run, "it has begun");
  return Object.assign(host, { run, terminal: host.desk.begin(run, 77) });
}

test("a server is on its way, is there, and nobody makes a noise about it", async (t) => {
  const host = await start(t);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.look(59);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  assert.deepEqual(host.notices, []);
  await host.look(1, serverOf(host.root, 3000));
  await until(() => host.at(3000).now.is === "up");
  assert.equal(host.at(3000).start, undefined);
  assert.equal(host.at(3000).hasTerminal, true, "the way to the terminal stays");
  assert.deepEqual(host.notices, [["status", "Port 3000: Listening"]]);
  assert.deepEqual(host.offers, []);
});

test("a task that ends with an error is told once, with its exit code and the way to its terminal", async (t) => {
  const host = await start(t, { answer: (_, button) => button });
  host.desk.end(host.run, 1);
  await host.look();
  assert.deepEqual([host.at(3000).start, host.notices], [{ is: "coming" }, []], "a look that began before the end proves nothing");
  await host.look();
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 1 });
  await host.look(100);
  assert.deepEqual(host.notices, [["warning", "npm: dev ended with exit code 1, and nothing listens at port 3000."]]);
  assert.deepEqual(host.offers, [["Show Terminal"]]);
  assert.deepEqual(host.terminal.shown, [false], "the keyboard goes there");
  assert.equal(host.at(3000).hasTerminal, true);
  // Whoever closes it later brings no other end about.
  host.desk.closeTerminal(host.terminal);
  assert.deepEqual([host.at(3000).start, host.at(3000).hasTerminal], [{ is: "ended", by: "npm: dev", code: 1 }, undefined]);
});

test("a task that ends with 0 without a server has ended, too, after a moment for one that goes its own way", async (t) => {
  const host = await start(t);
  host.desk.end(host.run, 0);
  await host.look(2);
  await host.look(2);
  assert.deepEqual([host.at(3000).start, said(host)], [{ is: "coming" }, []]);
  await host.look(2);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 0 });
  assert.deepEqual(said(host), ["npm: dev ended with exit code 0, and nothing listens at port 3000."]);
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual(host.terminal.shown, [false]);

  const other = await start(t);
  other.desk.end(other.run, 0);
  await other.look(2);
  await other.look(2, serverOf(other.root, 3000));
  await until(() => other.at(3000).now.is === "up");
  await other.look(100, serverOf(other.root, 3000));
  assert.deepEqual(said(other), [], "it had left a server behind");
});

test("a minute of silence is a word on the page and no failure, however long the task takes", async (t) => {
  const host = await start(t);
  await host.look(60);
  assert.deepEqual(host.at(3000).start, { is: "silent" });
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.notices], [{ is: "silent" }, []]);
  await host.look(1, serverOf(host.root, 3000));
  await until(() => host.at(3000).now.is === "up");
  assert.deepEqual(host.notices, [["status", "Port 3000: Listening"]]);

  const other = await start(t);
  await other.look(100);
  other.desk.end(other.run, 2);
  await other.look(3);
  assert.deepEqual(said(other), ["npm: dev ended with exit code 2, and nothing listens at port 3000."], "it is still an answer to that click");
});

test("the sleep of the computer is no silence of a server", async (t) => {
  const host = await start(t);
  const sleep = async () => {
    host.uptime += 3600;
    host.now += 3_600_000;
    await host.look(1);
  };
  await host.look(10);
  await sleep();
  await host.look(47);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "silent" });
  await sleep();
  assert.deepEqual(host.at(3000).start, { is: "silent" }, "it does not begin anew");
  host.desk.end(host.run, 1);
  await host.look(3);
  await host.start();
  host.desk.begin(host.desk.started[1], 78);
  await host.look(62);
  assert.deepEqual(host.at(3000).start, { is: "silent" }, "whoever starts it later has not slept");

  // While nobody looks, the computer is awake, and a server can go though its task goes on.
  const other = await start(t);
  await other.look(1, serverOf(other.root, 3000));
  await until(() => other.at(3000).now.is === "up");
  other.view.dispose();
  other.uptime += 3600;
  other.now += 3_600_000;
  other.show();
  await other.look(1);
  assert.deepEqual(other.at(3000).start, { is: "silent" });
});

test("a service has started when its command ends, and only its silence is told", async (t) => {
  const host = await start(t, DOCKER);
  host.desk.end(host.run, 0);
  await host.look(59);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.look(1);
  assert.deepEqual([host.at(3000).start, said(host)], [{ is: "silent" }, []]);
  // Its command can be given again, which leaves a container that runs as it is.
  await host.start();
  assert.equal(host.desk.started.length, 2);

  const failed = await start(t, DOCKER);
  failed.desk.end(failed.run, 17);
  await failed.look(3);
  assert.deepEqual(said(failed), ["compose: web ended with exit code 17, and nothing listens at port 3000."]);
});

test("a service that has been there once is not late when somebody looks again", async (t) => {
  for (const isLate of [false, true]) {
    const host = await start(t, DOCKER);
    host.view.dispose();
    const end = () => host.desk.end(host.run, 0);
    if (!isLate) end();
    await host.look(1, serverOf(host.root, 3000));
    await until(() => host.children.at(-1).signal);
    if (isLate) end();
    host.uptime += 3600;
    host.now += 3_600_000;
    host.show();
    await host.look(1);
    await host.look(1);
    assert.deepEqual([host.at(3000).now, host.at(3000).start], [{ is: "missing" }, undefined], isLate ? "its command ended after that" : "");
  }
});

test("somebody else who comes first ends a start in the words of today", async (t) => {
  const host = await start(t);
  await host.look(1, serverOf(BLOG, 3000));
  await until(() => host.at(3000).now.is === "taken");
  await host.look(1, serverOf(BLOG, 3000));
  await until(() => host.free() === 3001);
  assert.equal(host.at(3000).start, undefined);
  assert.equal(host.at(3000).hasTerminal, true);
  assert.deepEqual(host.notices.at(-1), ["status", "Port 3000: Taken by Vite · blog"]);
  host.desk.end(host.run, 1);
  await host.look(100, serverOf(BLOG, 3000));
  assert.deepEqual(said(host), []);
});

test("whoever ends the task himself is told nothing", async (t) => {
  const host = await start(t);
  // VS Code closes the terminal with it, and knows no exit code.
  host.desk.closeTerminal(host.terminal);
  host.desk.end(host.run, undefined);
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.at(3000).hasTerminal, host.notices], [{ is: "ended", by: "npm: dev" }, undefined, []]);
});

test("a program that VS Code cannot start leaves its words in the terminal, and the way there is told", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev"), answer: (_, button) => button });
  await host.start();
  host.desk.fail(host.desk.started[0]);
  await host.look(6);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", isUnlaunched: true });
  assert.deepEqual(said(host), ["npm: dev could not be launched, and nothing listens at port 3000."]);
  assert.deepEqual(host.offers, [["Show Terminal"]]);
  // Nobody can tell which terminal that is, but VS Code has brought it to the front.
  assert.deepEqual(host.executed.at(-1), ["workbench.action.terminal.focus"]);
  host.executed.length = 0;
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual([host.at(3000).hasTerminal, host.executed], [true, [["workbench.action.terminal.focus"]]]);
});

test("a process that ends without a code in a terminal that stays is told, too", async (t) => {
  const host = await start(t);
  host.desk.end(host.run, undefined);
  await host.look(100);
  assert.deepEqual(said(host), ["npm: dev ended, and nothing listens at port 3000."]);
  assert.deepEqual(host.offers, [["Show Terminal"]]);
});

test("a task that begins just after the computer has woken up has not slept with it", async (t) => {
  const host = await start(t);
  host.desk.end(host.run, 1);
  await host.look(4);
  host.uptime += 3600;
  host.now += 3_600_000;
  const { execution } = host.desk.run(host.desk.tasks[0], 78);
  await host.look(58);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.look(300);
  assert.deepEqual(host.at(3000).start, { is: "silent" });
  host.desk.end(execution, 1);
  host.desk.run(host.desk.tasks[0], 79);
  await host.look(58);
  assert.deepEqual(host.at(3000).start, { is: "coming" }, "nor has one that begins much later");
});

test("a task that never began, as when its user is asked for something and does not answer, leaves the port as it was", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  await host.start();
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.drop(host.desk.started[0]);
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.notices], [undefined, []]);
});

test("a question of VS Code can wait for its answer, and the start is followed from then on", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  await host.start();
  host.view.dispose();
  const scanner = () => host.children.at(-1);
  await host.look(20);
  assert.equal(scanner().signal, "SIGTERM", "nobody can tell whether it will ever begin");
  host.uptime += 40;
  host.desk.begin(host.desk.started[0], 77);
  assert.equal(scanner().signal, undefined);
  await host.look(58);
  assert.deepEqual(host.notices, []);
  await host.look(4);
  assert.deepEqual(said(host), ["npm: dev was started, but nothing listens at port 3000 yet."]);
});

test("a task that an extension runs by itself has no process, and is not taken for another one of that kind", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  await host.start();
  const [run] = host.desk.started;
  // VS Code gives the same number to all of them.
  const terminal = host.desk.begin(run, -1);
  const other = host.desk.openTerminal(-1);
  await settle();
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual([terminal.shown, other.shown, host.executed.flat()], [[], [], ["workbench.action.tasks.showTasks"]]);
  host.desk.end(run, 1);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 1 });
  assert.deepEqual([said(host), host.offers], [["npm: dev ended with exit code 1, and nothing listens at port 3000."], [[]]]);
});

test("a task without a process has no exit code, and still comes to an end", async (t) => {
  // Such as one that an extension runs by itself.
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  await host.start();
  const [run] = host.desk.started;
  host.desk.begin(run);
  await host.look(30);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.drop(run);
  await host.look(6);
  assert.deepEqual([host.at(3000).start, host.at(3000).hasTerminal], [{ is: "ended", by: "npm: dev" }, undefined]);
  assert.deepEqual([said(host), host.offers], [["npm: dev ended, and nothing listens at port 3000."], [[]]]);
});

test("a server that comes, goes and comes again is on its way in between, as long as its task runs", async (t) => {
  const host = await start(t);
  const server = serverOf(host.root, 3000);
  await host.look(1, server);
  await until(() => host.at(3000).now.is === "up");
  for (let i = 0; i < 12; i++) await host.look(10, server);
  await host.look(3);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "coming" }, "it has not been silent for a minute");
  await host.look(60);
  assert.deepEqual(host.at(3000).start, { is: "silent" });
  await host.look(1, server);
  await until(() => host.at(3000).now.is === "up");
  host.desk.end(host.run, 1);
  await host.look(3);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 1 }, "why the berth is empty");
  assert.deepEqual(said(host), [], "that start was over long ago");
});

test("an end that lies behind another server at the port says nothing any more", async (t) => {
  const host = await start(t);
  host.desk.end(host.run, 1);
  await host.look(3);
  await host.look(3);
  assert.equal(host.at(3000).start.is, "ended");
  await host.look(10, serverOf(host.root, 3000));
  await until(() => host.at(3000).now.is === "up");
  await host.look(3);
  await host.look(3);
  assert.deepEqual([host.at(3000).now, host.at(3000).start], [{ is: "missing" }, undefined]);
});

test("the way to the terminal leads to the one that the task runs in now, by its process and not by its name", async (t) => {
  const host = await start(t);
  const other = host.desk.openTerminal(5);
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual([host.terminal.shown, other.shown], [[false], []]);
  // VS Code uses the terminal of a task that has ended for the next one.
  host.desk.end(host.run, 1);
  await host.look(3);
  host.desk.run(host.desk.tasks[1], 78, host.terminal);
  await settle();
  assert.equal(host.at(3000).hasTerminal, undefined);
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual(host.terminal.shown, [false]);
});

test("a terminal that gets to know its process later than the task is found, even if that has ended by then", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev"), answer: (_, button) => button });
  await host.start();
  const [run] = host.desk.started;
  // It has served before, and still has the number of that process.
  let pid = 5;
  const terminal = Object.defineProperty(host.desk.openTerminal(5), "processId", { get: () => Promise.resolve(pid), set() {} });
  host.desk.begin(run, 77, terminal);
  host.desk.end(run, 1);
  await settle();
  pid = 77;
  await host.look(3);
  assert.deepEqual([host.offers, terminal.shown], [[["Show Terminal"]], [false]]);
});

test("what goes on in a terminal that nobody can tell is shown by VS Code, among all that runs", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev"), answer: (_, button) => button });
  const shown = async () => {
    host.executed.length = 0;
    await host.send({ type: "showTerminal", port: 3000 });
    await settle();
    return [host.at(3000).hasTerminal, host.executed.flat()];
  };
  await host.start();
  const [run] = host.desk.started;
  assert.deepEqual(await shown(), [true, ["workbench.action.tasks.showTasks"]], "its process has not begun yet");
  // Such as one that an extension runs by itself.
  host.desk.begin(run);
  assert.deepEqual(await shown(), [true, ["workbench.action.tasks.showTasks"]]);
  host.view.dispose();
  host.executed.length = 0;
  await host.look(62);
  assert.deepEqual([said(host), host.offers.at(-1)], [["npm: dev was started, but nothing listens at port 3000 yet."], ["Show Terminal"]]);
  assert.deepEqual(host.executed.flat(), ["workbench.action.tasks.showTasks"]);
});

test("a view that is out of sight says nothing, so the silence comes as a message", async (t) => {
  const host = await start(t);
  host.view.visible = false;
  await host.look(62);
  assert.deepEqual(said(host), ["npm: dev was started, but nothing listens at port 3000 yet."]);
});

test("a message that was left open leads to where its task runs now", async (t) => {
  const answer = Promise.withResolvers();
  const host = await start(t, { answer: () => answer.promise });
  host.desk.end(host.run, 1);
  await host.look(3);
  await host.start();
  // VS Code uses its terminal again.
  host.desk.begin(host.desk.started[1], 78, host.terminal);
  await settle();
  answer.resolve("Show Terminal");
  await settle();
  assert.deepEqual([said(host).length, host.terminal.shown], [1, [false]]);
});

test("a message that was left open leads to where its words still stand, whoever has that terminal now", async (t) => {
  for (const isClosed of [false, true]) {
    const answer = Promise.withResolvers();
    const host = await start(t, { answer: () => answer.promise });
    host.desk.end(host.run, 1);
    await host.look(3);
    if (isClosed) host.desk.closeTerminal(host.terminal, 1);
    else host.desk.run(host.desk.tasks[1], 78, host.terminal);
    await settle();
    answer.resolve("Show Terminal");
    await settle();
    assert.deepEqual([said(host).length, host.terminal.shown], [1, isClosed ? [] : [false]]);
  }
});

test("a server that a task leaves behind long after the last word is told, and then the scanner rests", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  const server = serverOf(host.root, 3000);
  const scanner = () => host.children.at(-1);
  // Whose it is, is known from an earlier time.
  await host.look(1, server);
  await until(() => host.at(3000).now.is === "up");
  await host.look(3);
  await host.look(3);
  await host.start();
  const [run] = host.desk.started;
  host.desk.begin(run, 77);
  host.view.dispose();
  await host.look(62);
  assert.equal(scanner().signal, "SIGTERM", "nobody waits after a word");
  host.uptime += 300;
  host.desk.end(run, 0);
  await flush();
  assert.equal(scanner().signal, undefined, "whether it has left a server is worth a look");
  await host.look(1, server);
  assert.deepEqual(host.notices.at(-1), ["status", "Port 3000: Listening"]);
  assert.equal(scanner().signal, "SIGTERM");
});

test("without a view the first word on a start comes as a message, and then the scanner rests", async (t) => {
  const host = await start(t);
  host.view.dispose();
  const scanner = () => host.children.at(-1);
  assert.equal(scanner().signal, undefined, "somebody still waits for a word");
  assert.ok(scanner().args.includes("700"), "and does not want to wait for long");
  await host.look(60);
  assert.deepEqual(said(host), ["npm: dev was started, but nothing listens at port 3000 yet."]);
  assert.deepEqual(host.offers.at(-1), ["Show Terminal"]);
  assert.equal(scanner().signal, "SIGTERM");
  const { length } = host.children;
  host.uptime += 300;
  host.desk.end(host.run, 1);
  await flush();
  assert.equal(host.children.length, length + 1, "it looks once more when the task has ended");
  await host.look(3);
  assert.equal(said(host).at(-1), "npm: dev ended with exit code 1, and nothing listens at port 3000.");
  assert.equal(scanner().signal, "SIGTERM");
});

test("a watch that runs meanwhile gets its slow rhythm back when nobody waits any more", async (t) => {
  const host = await openProject(t, { tasks, isShown: false, scan: () => ({ ts: 42, scan_ms: 1, listening_only: true, conns: [listenerAt(4000)] }), pick: (items) => items[0] });
  const rhythm = () => host.children.at(-1).args.at(-1);
  await host.command("harbour.watchPort");
  assert.equal(rhythm(), "5000");
  await host.look(3, listenerAt(4000));
  const done = host.command("harbour.startExpected");
  await settle();
  assert.equal(rhythm(), "700");
  await host.look(3, listenerAt(4000));
  await done;
  assert.equal(rhythm(), "5000", "nothing was ticked");
});

test("closing the harbour ends the wait for a word on a start", async (t) => {
  const host = await start(t);
  host.command("harbour.close");
  assert.equal(host.children.at(-1).signal, "SIGTERM");
  host.desk.end(host.run, 1);
  await settle();
  assert.equal(host.children.at(-1).signal, "SIGTERM");
  assert.deepEqual(host.notices, []);
});
