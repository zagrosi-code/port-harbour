// Nothing is started twice: not by two clicks, views or ports, not beside a task that runs already, and not after VS Code
// has restarted its extensions.
import assert from "node:assert/strict";
import test from "node:test";
import { serverOf, until } from "./expected.mjs";
import { choose, compound, openProject, said, script, settle, written } from "./starts.mjs";
import { Task } from "./task-host.mjs";

const PORTS = { 3000: "Web app", 3001: "API" };
const tasks = (root) => [script(root, "dev", "vite --port 3000"), script(root, "api", "node api --port 3001")];

/** A project that knows what starts its ports. Nothing runs, and nothing was said. */
async function remembering(t, { starter = { 3000: "npm: dev", 3001: "npm: dev" }, ...options } = {}) {
  const host = await openProject(t, { ports: PORTS, tasks, pick: (items, { title }) => choose(starter[/\d+/.exec(title)[0]])(items), ...options });
  for (const port of Object.keys(starter).map(Number)) {
    await host.start(port);
    host.desk.drop(host.desk.started.at(-1));
  }
  for (const list of [host.desk.started, host.desk.asked, host.notices, host.offers]) list.length = 0;
  return host;
}

/** What a page gets of the starts of both ports. */
const states = (host) => [3000, 3001].map((port) => host.at(port).start?.is);

test("two clicks, two views and two ports with one task lead to one start, and all wait for it", async (t) => {
  const host = await remembering(t);
  host.command("harbour.show");
  const [panel] = host.panels;
  for (const port of [3000, 3000, 3001]) {
    const message = { type: "start", port, starter: "npm: dev" };
    host.view.webview.send(message);
    panel.webview.send(message);
  }
  await settle();
  assert.deepEqual(host.desk.startedNames(), ["dev"]);
  assert.deepEqual(states(host), ["coming", "coming"]);
  const [run] = host.desk.started;
  host.desk.begin(run, 77);
  host.desk.end(run, 1);
  await host.look(3);
  assert.deepEqual(said(host), ["npm: dev ended with exit code 1, and nothing listens at ports 3000, 3001."], "one message for all");
  assert.deepEqual(states(host), ["ended", "ended"]);
  await host.start();
  assert.equal(host.desk.started.length, 2, "it can be started again once it has ended");
});

test("of two ports with one task each is there when its own server is", async (t) => {
  const host = await remembering(t);
  await host.start(3000);
  await host.start(3001);
  const [run] = host.desk.started;
  host.desk.begin(run, 77);
  await host.look(1, serverOf(host.root, 3000));
  await until(() => host.at(3000).now.is === "up");
  assert.deepEqual(states(host), [undefined, "coming"]);
  host.desk.end(run, 1);
  await host.look(3, serverOf(host.root, 3000));
  assert.deepEqual(said(host), ["npm: dev ended with exit code 1, and nothing listens at port 3001."]);
  await host.look(30, serverOf(host.root, 3000));
  assert.deepEqual(host.at(3001).start, { is: "ended", by: "npm: dev", code: 1 }, "for the other port that stays true");
});

test("a task that an extension runs by itself is not started twice either, however long nobody listens", async (t) => {
  const own = (root) => new Task({ type: "other-extension" }, { uri: { toString: () => `file://${root}` } }, "dev", "other");
  const host = await openProject(t, { ports: PORTS, tasks: (root) => [own(root)], pick: choose("other: dev") });
  await host.start();
  host.desk.begin(host.desk.started[0], -1);
  await host.look(70);
  await host.start();
  assert.deepEqual([host.desk.started.length, host.at(3000).start], [1, { is: "silent" }]);
});

test("a task that somebody else has started counts, and a click shows its terminal instead", async (t) => {
  const host = await remembering(t);
  const { execution, terminal } = host.desk.run(host.desk.tasks[0], 77);
  await settle();
  assert.deepEqual(states(host), ["coming", "coming"]);
  await host.look(70);
  assert.deepEqual([states(host), host.notices], [["silent", "silent"], []]);
  await host.start();
  assert.deepEqual(host.desk.started, []);
  assert.deepEqual(terminal.shown, [true], "as for a start, the keyboard stays where it is");
  host.desk.end(execution, 1);
  await host.look(3);
  assert.deepEqual(said(host), ["npm: dev ended with exit code 1, and nothing listens at port 3000."], "only the port of the click waits for it");
});

test("of two tasks that have one name the one that goes on counts", async (t) => {
  // A script can be offered by VS Code and stand in tasks.json, too.
  const host = await remembering(t, { tasks: (root) => [...tasks(root), written(root, "npm: dev", "npm run dev")] });
  const [dev, , own] = host.desk.tasks;
  const { terminal } = host.desk.run(dev, 77);
  host.desk.end(host.desk.run(own, 78).execution, 1);
  await host.look(3);
  assert.deepEqual(states(host), ["coming", "coming"]);
  await host.start();
  assert.deepEqual([host.desk.started, terminal.shown], [[], [true]]);
});

test("a task has ended when VS Code says so, for only then its exit code is known", async (t) => {
  const host = await remembering(t, { lives: () => false });
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await host.look(8);
  assert.deepEqual(states(host), ["coming", "coming"]);
  host.desk.end(host.desk.started[0], 1);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 1 });
});

test("nobody is told of the end of a task that nobody has clicked on here", async (t) => {
  const host = await remembering(t);
  const { execution } = host.desk.run(host.desk.tasks[0], 77);
  host.desk.end(execution, 1);
  await host.look(100);
  assert.deepEqual([states(host), host.notices], [["ended", "ended"], []]);
});

test("a task that runs is not started by picking it in the list either", async (t) => {
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  const { terminal } = host.desk.run(host.desk.tasks[0], 77);
  await host.start();
  assert.equal(host.picks[0].items[0].description, "names port 3000 · runs already");
  assert.deepEqual([host.desk.started, terminal.shown], [[], [true]]);
  assert.deepEqual([host.at(3000).starter, host.at(3000).start], ["npm: dev", { is: "coming" }]);
});

test("where no terminal is known, VS Code shows what runs", async (t) => {
  const host = await remembering(t, { answer: (_, button) => button });
  // It ran before Port Harbour did.
  const again = await openProject(t, { root: host.root, ports: PORTS, tasks, kept: host.kept, answer: (_, button) => button, running: (all) => [all[0]] });
  await again.start();
  assert.deepEqual(again.desk.started, []);
  assert.deepEqual(again.notices, [["info", "npm: dev runs already, and nothing listens at port 3000 yet."]]);
  assert.deepEqual(again.offers, [["Show Running Tasks"]]);
  assert.deepEqual(again.executed.at(-1), ["workbench.action.tasks.showTasks"]);
});

test("what ran before Port Harbour did is as far as its parts are, and no other task is one of them", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: api"), ...tasks(root)];
  const host = await remembering(t, { tasks: all, starter: { 3000: "Everything" } });
  const open = () => openProject(t, { root: host.root, ports: PORTS, tasks: all, kept: host.kept, running: (all) => [all[0]] });
  const again = await open();
  assert.deepEqual(again.at(3000).start, { is: "coming" });
  const [, dev, api] = again.desk.tasks;
  again.desk.end(again.desk.run(dev, 91).execution, 1);
  await again.look(8);
  assert.deepEqual(again.at(3000).start, { is: "coming" });
  again.desk.end(again.desk.run(api, 92).execution, 1);
  await again.look(8);
  assert.deepEqual(again.at(3000).start, { is: "ended", by: "npm: api", code: 1 });

  const other = await open();
  other.desk.drop(other.desk.running[0]);
  await other.look(8);
  assert.deepEqual(other.at(3000).start, { is: "ended", by: "Everything" });
});

/** What was kept, as if all of it had begun this much earlier. */
const olderBy = (seconds, { kept }) => ({
  ...kept, "harbour.runs": JSON.stringify(JSON.parse(kept["harbour.runs"]).map((run) => ({ ...run, at: run.at - seconds * 1000 })))
});

/** The same window after VS Code has restarted its extensions: it has the terminals of these processes, and tells of no task. */
const restart = (t, host, terminals, options) => {
  host.view.dispose();
  return openProject(t, { root: host.root, ports: PORTS, tasks, kept: host.kept, uptime: 1000, terminals, ...options });
};

test("a server that is on its way while VS Code restarts its extensions still is, and is not started again", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  let lives = true;
  const again = await restart(t, host, [5, 77], { lives: () => lives });
  assert.deepEqual(states(again), ["coming", "coming"]);
  assert.equal(again.at(3000).hasTerminal, true);
  await again.start();
  const [other, terminal] = again.desk.open;
  assert.deepEqual([again.desk.started, other.shown, terminal.shown], [[], [], [true]]);
  await again.look(1, serverOf(host.root, 3000));
  await until(() => again.at(3000).now.is === "up");
  await again.look(70, serverOf(host.root, 3000));
  assert.deepEqual(states(again), [undefined, "silent"]);
  // The terminal goes with its process.
  lives = false;
  again.desk.closeTerminal(terminal, 1);
  await again.look(3, serverOf(host.root, 3000));
  assert.deepEqual(again.at(3001).start, { is: "ended", by: "npm: dev", code: 1 });
  await again.start(3001);
  assert.deepEqual(again.desk.startedNames(), ["dev"]);
});

test("a terminal that comes back late is known again, and one whose process has ended is none", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  const first = await restart(t, host, []);
  assert.deepEqual(states(first), [undefined, undefined]);
  // VS Code can restart them once more before that.
  const again = await restart(t, first, []);
  again.desk.openTerminal(77);
  await settle();
  assert.deepEqual(states(again), ["coming", "coming"]);

  // Whoever does not wait for it starts it himself, and that is no old one.
  const eager = await restart(t, host, [], { kept: olderBy(70, host) });
  await eager.start();
  assert.deepEqual([eager.desk.startedNames(), states(eager)], [["dev"], ["coming", "coming"]]);

  // VS Code can leave the terminal open: "press any key to close it".
  let lives = true;
  const other = await restart(t, host, [77], { lives: () => lives });
  assert.deepEqual(states(other), ["coming", "coming"]);
  lives = false;
  await other.look(3);
  await other.look(3);
  assert.deepEqual(other.at(3000).start, { is: "ended", by: "npm: dev" });
  await other.start();
  assert.deepEqual(other.desk.startedNames(), ["dev"]);
});

test("a task that VS Code takes up again after a reload has the terminal that it had", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  // It has done so before Port Harbour could listen.
  const again = await restart(t, host, [5, 77], { running: (all) => [all[0]] });
  assert.deepEqual(states(again), ["coming", "coming"]);
  await again.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual([again.desk.open[1].shown, again.executed.flat()], [[false], []]);
  again.desk.end(again.desk.running[0], 1);
  await again.look(6);
  assert.deepEqual([again.at(3000).start, again.at(3000).hasTerminal], [{ is: "ended", by: "npm: dev", code: 1 }, true]);
});

test("a task that VS Code takes up again only later is the same one", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  for (const isOpen of [true, false]) {
    let lives = true;
    const again = await restart(t, host, isOpen ? [77] : [], { kept: { ...host.kept }, lives: () => lives });
    const { execution } = again.desk.run(again.desk.tasks[0], 77, again.desk.open[0]);
    await settle();
    lives = false;
    await again.look(8);
    assert.deepEqual(states(again), ["coming", "coming"], "from now on VS Code tells its end");
    again.desk.end(execution, 1);
    await again.look(3);
    assert.deepEqual([again.at(3000).start, again.kept["harbour.runs"]], [{ is: "ended", by: "npm: dev", code: 1 }, "[]"]);
  }
});

test("a task that VS Code takes up again after a reload is as old as it was, and what the reload has ended can be started again", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: dev", "npm: api"), ...tasks(root)];
  const host = await remembering(t, { tasks: all, starter: { 3000: "Everything", 3001: "npm: api" } });
  await host.start(3000);
  host.desk.run(host.desk.tasks[1], 91);
  host.desk.run(host.desk.tasks[2], 92);
  await settle();
  const kept = olderBy(70, host);
  const timesIn = (text) => JSON.parse(text).filter(({ pid }) => pid !== 91).map(({ at }) => at).sort();
  const before = timesIn(kept["harbour.runs"]);
  // Only the one that is in the background goes on.
  const again = await restart(t, host, [92], { tasks: all, kept, lives: (pid) => pid === 92, running: ([, , api]) => [api] });
  assert.deepEqual(states(again), ["silent", "silent"]);
  assert.deepEqual(timesIn(again.kept["harbour.runs"]), before);
  await again.start(3000);
  assert.deepEqual([again.desk.startedNames(), states(again)], [["Everything"], ["coming", "silent"]]);
});

test("what ended before the restart, or ran before the computer was started, does not count", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  const later = await restart(t, host, [77], { uptime: 0 });
  assert.deepEqual(states(later), [undefined, undefined], "somebody else has that number now");
  host.desk.end(host.desk.started[0], 1);
  const again = await restart(t, host, [77]);
  assert.deepEqual(states(again), [undefined, undefined]);
});

test("the parts of a task that only starts others are known after a restart, too", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: dev", "npm: api"), ...tasks(root)];
  const host = await openProject(t, { ports: PORTS, tasks: all, pick: choose("Everything") });
  await host.start();
  host.desk.run(host.desk.tasks[1], 91);
  host.desk.run(host.desk.tasks[2], 92);
  await settle();
  for (const code of [1, 0]) {
    const again = await restart(t, host, [91, 92], { tasks: all, kept: { ...host.kept } });
    const [dev, api] = again.desk.open;
    assert.deepEqual(states(again), ["coming", undefined]);
    await again.start();
    assert.deepEqual([again.desk.started, dev.shown, api.shown], [[], [true], []], "all of it runs");
    again.desk.closeTerminal(dev, code);
    await again.look(62);
    assert.deepEqual(again.at(3000).start, code ? { is: "ended", by: "npm: dev", code } : { is: "silent" });
    await again.start();
    assert.deepEqual(again.desk.startedNames(), ["Everything"], "VS Code leaves out what runs");
  }
});

test("a part that VS Code takes up again only later counts once, and its good end is no failure", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: dev"), ...tasks(root)];
  const host = await openProject(t, { ports: PORTS, tasks: all, pick: choose("Everything") });
  await host.start();
  host.desk.run(host.desk.tasks[1], 91);
  await settle();
  let lives = true;
  const again = await restart(t, host, [91], { tasks: all, lives: () => lives });
  const { execution } = again.desk.run(again.desk.tasks[1], 91, again.desk.open[0]);
  await settle();
  lives = false;
  again.desk.end(execution, 0);
  await again.look(8);
  assert.equal(again.at(3000).start, undefined, "nobody tells the end of the whole");
});

test("a task that has waited for others ends when it does, after a restart, too, and whatever goes on of these", async (t) => {
  const all = (root) => [written(root, "Serve", "serve dist", { dependsOn: "npm: api" }), ...tasks(root)];
  const host = await openProject(t, { ports: PORTS, tasks: all, pick: choose("Serve") });
  await host.start();
  host.desk.run(host.desk.tasks[2], 91);
  host.desk.begin(host.desk.started[0], 92);
  await settle();
  const again = await restart(t, host, [91, 92], { tasks: all, kept: { ...host.kept } });
  again.desk.closeTerminal(again.desk.open[1], 3);
  await again.look(3);
  assert.deepEqual(again.at(3000).start, { is: "ended", by: "Serve", code: 3 });
  // VS Code has taken up both again.
  const other = await restart(t, host, [91, 92], { tasks: all, kept: { ...host.kept }, running: ([serve, , api]) => [serve, api] });
  other.desk.end(other.desk.running[0], 3);
  await other.look(3);
  assert.deepEqual(other.at(3000).start, { is: "ended", by: "Serve", code: 3 });
});

test("a part that does not run any more after a restart is not on its way, though the others go on", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: dev", "npm: api"), ...tasks(root)];
  const host = await remembering(t, { tasks: all, starter: { 3000: "Everything", 3001: "npm: dev" } });
  await host.start(3000);
  host.desk.end(host.desk.run(host.desk.tasks[1], 91).execution, 0);
  host.desk.run(host.desk.tasks[2], 92);
  await settle();
  const again = await restart(t, host, [92], { tasks: all });
  assert.deepEqual(states(again), ["coming", undefined]);
  await again.start(3001);
  assert.deepEqual(again.desk.startedNames(), ["dev"]);
});

test("of a task whose parts have all ended while VS Code restarted its extensions nobody can tell anything", async (t) => {
  const all = (root) => [compound(root, "Everything", "npm: dev"), ...tasks(root)];
  const host = await openProject(t, { ports: PORTS, tasks: all, pick: choose("Everything") });
  await host.start();
  host.desk.run(host.desk.tasks[1], 91);
  await settle();
  // VS Code has left the terminal open.
  const again = await restart(t, host, [91], { tasks: all, lives: () => false });
  await again.look(70);
  assert.deepEqual([again.at(3000).start, again.at(3000).hasTerminal, again.notices], [undefined, undefined, []]);
  await again.start();
  assert.deepEqual(again.desk.startedNames(), ["Everything"]);
});

test("whatever was kept of runs is read as if a stranger had written it", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  const [run] = JSON.parse(host.kept["harbour.runs"]);
  assert.equal(run.pid, 77);
  for (const kept of [
    null, 7, {}, [null], [{}], [{ ...run, pid: null }], [{ ...run, pid: "77" }], [{ ...run, pid: -77 }], [{ ...run, pid: 77.5 }], [{ ...run, pid: undefined }],
    [{ ...run, at: "now" }], [{ ...run, at: Date.now() + 1e9 }], [{ ...run, starter: { task: 7 } }]
  ]) {
    const asked = [];
    const again = await restart(t, host, [77], { kept: { ...host.kept, "harbour.runs": JSON.stringify(kept) }, lives: (pid) => asked.push(pid) > 0 });
    assert.deepEqual([states(again), asked], [[undefined, undefined], []], JSON.stringify(kept));
  }
  const named = Object.fromEntries(Object.entries(host.kept).map(([key, text]) => [key, text.replaceAll("npm: dev", "$(alert) [dev](command:x)\\n")]));
  const again = await restart(t, host, [77], { kept: named });
  again.desk.closeTerminal(again.desk.open[0], 1);
  await again.look(3);
  assert.deepEqual(again.at(3000).start, { is: "ended", by: "$ (alert) [dev] (command:x)", code: 1 });
});
