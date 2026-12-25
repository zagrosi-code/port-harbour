// Nothing is started twice: not by two clicks, views or ports, not beside a task that runs already, and not after VS Code
// has restarted its extensions.
import assert from "node:assert/strict";
import test from "node:test";
import { serverOf, until } from "./expected.mjs";
import { choose, compound, openProject, script, settle } from "./starts.mjs";

const PORTS = { 3000: "Web app", 3001: "API" };
const tasks = (root) => [script(root, "dev", "vite --port 3000"), script(root, "api", "node api --port 3001")];
const said = ({ notices }) => notices.filter(([kind]) => kind !== "status").map(([, text]) => text);

/** A project that knows what starts its ports. Nothing runs, and nothing was said. */
async function remembering(t, { starter = { 3000: "npm: dev", 3001: "npm: dev" }, ...options } = {}) {
  const host = await openProject(t, { ports: PORTS, tasks, pick: (items, { title }) => choose(starter[/\d+/.exec(title)[0]])(items), ...options });
  for (const port of Object.keys(starter).map(Number)) {
    await host.start(port);
    host.desk.end(host.desk.started.at(-1), 1);
    await host.look(3);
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
  await again.look(20);
  await again.start();
  assert.deepEqual(again.desk.started, []);
  assert.deepEqual(again.notices, [["info", "npm: dev runs already, and nothing listens at port 3000 yet."]]);
  assert.deepEqual(again.offers, [["Show Running Tasks"]]);
  assert.deepEqual(again.executed.at(-1), ["workbench.action.tasks.showTasks"]);
});

test("what ran before Port Harbour did takes no later task for its own", async (t) => {
  const all = (root) => [compound(root, "Everything"), ...tasks(root)];
  const host = await remembering(t, { tasks: all, starter: { 3000: "Everything" } });
  const before = [];
  const again = await openProject(t, {
    root: host.root, ports: PORTS, tasks: all, kept: host.kept, running: (all) => { before.push(all[0]); return before; }
  });
  assert.deepEqual(again.at(3000).start, { is: "coming" });
  const api = again.desk.run(again.desk.tasks[2], 92);
  again.desk.end(api.execution, 1);
  again.desk.drop(again.desk.running[0]);
  await again.look(8);
  assert.deepEqual(again.at(3000).start, { is: "ended", by: "Everything" });
});

test("a task that only starts others can be started again for those that have ended", async (t) => {
  const all = (root) => [compound(root, "Everything"), ...tasks(root)];
  const host = await openProject(t, { tasks: all, pick: choose("Everything") });
  await host.start();
  const [run] = host.desk.started;
  const web = host.desk.run(host.desk.tasks[1], 91);
  host.desk.run(host.desk.tasks[2], 92);
  await host.start();
  assert.equal(host.desk.started.length, 1, "while it is at it");
  host.desk.drop(run);
  host.desk.end(web.execution, 1);
  await host.look(70);
  await host.start();
  assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
  // Everything that it needs runs already, so nothing begins for it.
  host.desk.drop(host.desk.started[1]);
  await host.look(70);
  assert.deepEqual(host.at(3000).start, { is: "silent" }, "the other one still runs");
});

test("a task that only starts others starts one that has failed again, even while the rest goes on", async (t) => {
  const all = (root) => [compound(root, "Everything"), ...tasks(root)];
  const host = await openProject(t, { tasks: all, pick: choose("Everything") });
  await host.start();
  const web = host.desk.run(host.desk.tasks[1], 91);
  const api = host.desk.run(host.desk.tasks[2], 92);
  await host.look(20);
  await host.start();
  assert.deepEqual([host.desk.started.length, web.terminal.shown], [1, [true]], "all of it runs");
  host.desk.end(web.execution, 1);
  await host.look(3);
  await host.start();
  assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
  const again = host.desk.run(host.desk.tasks[1], 93);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  // VS Code tells the end of both starts at once, and only when nothing of them runs any more.
  host.desk.end(api.execution, 0);
  host.desk.end(again.execution, 2);
  host.desk.drop(host.desk.started[0]);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: dev", code: 2 });
});

test("the end of a task that nobody has seen begin changes nothing", async (t) => {
  const all = (root) => [compound(root, "Everything"), ...tasks(root)];
  const host = await openProject(t, { tasks: all, pick: choose("Everything") });
  await host.start();
  host.desk.run(host.desk.tasks[1], 91);
  await host.look(20);
  // VS Code tells of no beginning of such a task, whoever has started it.
  host.desk.drop({ task: host.desk.tasks[0] });
  await host.look(8);
  assert.deepEqual([host.at(3000).start, host.notices], [{ is: "coming" }, []]);
  await host.start();
  assert.equal(host.desk.started.length, 1);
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
  const again = await restart(t, host, [5, 77]);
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
  const again = await restart(t, host, []);
  assert.deepEqual(states(again), [undefined, undefined]);
  again.desk.openTerminal(77);
  await settle();
  assert.deepEqual(states(again), ["coming", "coming"]);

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
  const all = (root) => [compound(root, "Everything"), ...tasks(root)];
  const host = await openProject(t, { ports: PORTS, tasks: all, pick: choose("Everything") });
  await host.start();
  host.desk.run(host.desk.tasks[1], 91);
  host.desk.run(host.desk.tasks[2], 92);
  await settle();
  const again = await restart(t, host, [91, 92], { tasks: all });
  assert.deepEqual(states(again), ["coming", undefined]);
  await again.start();
  assert.deepEqual(again.desk.started, [], "VS Code would start both once more");
});

test("whatever was kept of runs is read as if a stranger had written it", async (t) => {
  const host = await remembering(t);
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  await settle();
  const [run] = JSON.parse(host.kept["harbour.runs"]);
  for (const kept of [
    null, 7, {}, [null], [{}], [{ ...run, processes: null }], [{ ...run, processes: [null, 7, {}] }], [{ ...run, processes: [{ name: "x", pid: "77" }] }],
    [{ ...run, processes: [{ name: "x", pid: -77 }] }], [{ ...run, processes: [{ name: " ", pid: 77 }] }], [{ ...run, at: "now" }], [{ ...run, at: Date.now() + 1e9 }], [{ ...run, starter: { task: 7 } }]
  ]) {
    const again = await restart(t, host, [77], { kept: { ...host.kept, "harbour.runs": JSON.stringify(kept) } });
    assert.deepEqual(states(again), [undefined, undefined], JSON.stringify(kept));
  }
  const named = [{ ...run, processes: [{ name: "$(alert) [dev](command:x)\n", pid: 77 }] }];
  const again = await restart(t, host, [77], { kept: { ...host.kept, "harbour.runs": JSON.stringify(named) } });
  again.desk.closeTerminal(again.desk.open[0], 1);
  await again.look(3);
  assert.deepEqual(again.at(3000).start, { is: "ended", by: "$ (alert) [dev] (command:x)", code: 1 });
});
