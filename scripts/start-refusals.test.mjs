// When nothing is offered and nothing is started, whatever a page, a file or an old state says.
import assert from "node:assert/strict";
import test from "node:test";
import { BLOG, serverOf, until } from "./expected.mjs";
import { listenerAt } from "./extension-host.mjs";
import { choose, openProject, script, settle, written } from "./starts.mjs";

const tasks = (root) => [script(root, "dev", "vite --port 3000")];

/** A project that has been told what starts its port. The task has ended, and nobody listens. Every other list is closed. */
async function remembering(t, options) {
  let isFirst = true;
  const pick = (items) => { if (isFirst) { isFirst = false; return choose("npm: dev")(items); } };
  const host = await openProject(t, { tasks, pick, ...options });
  await host.start();
  assert.deepEqual(host.desk.startedNames(), ["dev"]);
  host.desk.begin(host.desk.started[0], 77);
  host.desk.end(host.desk.started[0], 1);
  await host.look(3);
  host.notices.length = 0;
  host.desk.started.length = host.desk.asked.length = 0;
  return host;
}

const nothing = (host) => assert.deepEqual([host.desk.started, host.desk.asked], [[], []]);

test("nothing starts without a click: not with VS Code, a view, a setting or a scan", async (t) => {
  const { root, kept } = await remembering(t);
  const host = await openProject(t, { root, kept, tasks, isShown: false });
  nothing(host);
  host.show();
  await host.look(20);
  host.configure({ expectedPorts: { 3000: "npm: dev", 4000: "npm run dev" } }, root);
  await host.look(20);
  host.openFolders();
  host.openFolders(root);
  await host.look(20);
  for (const type of ["ready", "syncControls", "restartScanner"]) await host.send({ type, port: 3000, starter: "npm: dev" });
  await host.look(20);
  nothing(host);
  assert.deepEqual(host.picks, []);
});

test("whoever listens at a port keeps it from being started, and is named", async (t) => {
  const host = await remembering(t);
  const server = (extra) => listenerAt(3000, { process: "postgres", framework: "PostgreSQL", ...extra });
  for (const [row, is, words] of [
    [serverOf(host.root, 3000), "up", "Listening"], [server(), "unclear", "PostgreSQL listens"], [serverOf(BLOG, 3000), "taken", "Taken by Vite · blog"]
  ]) {
    await host.look(1, row);
    await until(() => host.at(3000).now.is === is);
    host.notices.length = 0;
    for (const type of ["start", "chooseStart"]) await host.send({ type, port: 3000, starter: "npm: dev" });
    await settle();
    nothing(host);
    assert.deepEqual(host.picks.length, 1);
    assert.equal(host.notices.length, 2);
    for (const [kind, text] of host.notices) assert.ok(kind === "info" && text.startsWith(`Nothing was started. Port 3000: ${words}`), text);
  }
});

test("a port that somebody takes while the list is open is left to them", async (t) => {
  const list = Promise.withResolvers();
  const host = await openProject(t, { tasks, pick: () => list.promise });
  await host.start();
  const server = serverOf(BLOG, 3000);
  await host.look(1, server);
  await until(() => host.at(3000).now.is === "taken");
  list.resolve(host.picks[0].items[0]);
  await settle();
  assert.deepEqual(host.desk.started, []);
  assert.ok(host.notices.at(-1)[1].startsWith("Nothing was started. Port 3000: Taken by Vite · blog"));
  assert.equal(host.at(3000).starter, "npm: dev", "the pick is kept for the next time");
});

test("a port that nobody expects any more when the list closes is not started", async (t) => {
  const list = Promise.withResolvers();
  const host = await openProject(t, { tasks, pick: () => list.promise });
  await host.start();
  host.configure({ expectedPorts: { 4000: "" } }, host.root);
  list.resolve(host.picks[0].items[0]);
  await settle();
  assert.deepEqual(host.desk.started, []);
  assert.deepEqual(host.notices.at(-1), ["info", "Nothing was started. Port 3000 is not expected here any more."]);
});

test("a port that somebody takes while the task is looked for is left to them", async (t) => {
  const host = await remembering(t);
  const search = Promise.withResolvers();
  const found = host.desk.tasks;
  host.desk.tasks = () => search.promise;
  await host.start();
  await host.look(1, serverOf(host.root, 3000));
  await until(() => host.at(3000).now.is === "up");
  search.resolve(found);
  await settle();
  assert.deepEqual(host.desk.started, []);
});

test("while nobody looks at the ports, nothing is offered and nothing starts", async (t) => {
  const host = await remembering(t);
  host.children.at(-1).emit("close", 1, null);
  assert.equal(host.at(3000).now, undefined);
  assert.equal(host.at(3000).start, undefined);
  await host.start(3000, "npm: dev");
  nothing(host);
  assert.deepEqual(host.notices.map(([, text]) => text), ["Nothing was started. Port 3000: Not known right now."]);
});

test("a closed harbour starts nothing", async (t) => {
  const host = await remembering(t);
  host.command("harbour.close");
  for (const type of ["start", "chooseStart", "showTerminal", "startMissing"]) await host.send({ type, port: 3000, starter: "npm: dev" });
  await settle();
  nothing(host);
  assert.deepEqual([host.picks.length, host.notices], [1, []]);
});

test("a page can only point at a port that is expected, and what runs is what its button said", async (t) => {
  const host = await remembering(t);
  for (const message of [
    { port: 4000 }, { port: "3000" }, { port: null }, {}, { port: 3000, folder: "blog" }, { port: 3000, folder: 7 }, { port: [3000] }
  ]) for (const type of ["start", "chooseStart", "showTerminal"]) await host.send({ type, starter: "npm: dev", ...message });
  await settle();
  nothing(host);
  assert.deepEqual([host.picks.length, host.notices], [1, []]);
  // Another view has picked something else a moment before.
  for (const starter of [undefined, "npm: start", "npm: dev ", 7, ["npm: dev"], { task: "npm: dev" }]) {
    host.picks.length = 0;
    await host.send({ type: "start", port: 3000, starter, task: "rm -rf /", command: "rm -rf /" });
    await settle();
    assert.deepEqual([host.desk.started, host.picks.length], [[], 1], JSON.stringify(starter));
  }
});

test("a start that VS Code calls off without a word leaves the port as it was, and can be repeated", async (t) => {
  // It shows what is wrong by itself, such as a setting that the task needs, and tells no extension.
  const host = await openProject(t, { tasks: (root) => [...tasks(root), script(root, "start", "vite")], pick: choose("npm: dev") });
  await host.start();
  await host.look(8);
  await host.start();
  assert.equal(host.desk.started.length, 1, "it may begin at any moment");
  // Whoever gives up on it starts another one by hand, which has nothing to do with it, and neither has its end.
  const { execution } = host.desk.run(host.desk.tasks[1], 92);
  await host.look(12);
  assert.deepEqual([host.at(3000).start, host.at(3000).hasTerminal, host.notices], [undefined, undefined, []]);
  host.desk.end(execution, 1);
  await host.look(6);
  assert.deepEqual([host.at(3000).start, host.notices], [undefined, []]);
  await host.start();
  assert.equal(host.desk.started.length, 2);
  assert.deepEqual(host.at(3000).start, { is: "coming" });

  // The same after a task that it had to wait for.
  const other = await openProject(t, {
    tasks: (root) => [written(root, "Serve", "serve dist", { dependsOn: "npm: build" }), script(root, "build", "vite build")], pick: choose("Serve")
  });
  await other.start();
  other.desk.end(other.desk.run(other.desk.tasks[1], 91).execution, 0);
  await other.look(20);
  assert.deepEqual([other.at(3000).start, other.notices], [undefined, []]);
  await other.start();
  assert.equal(other.desk.started.length, 2);
});

test("a view that is closed while the task is looked for does not call the start off", async (t) => {
  const host = await remembering(t);
  const search = Promise.withResolvers();
  const found = host.desk.tasks;
  host.desk.tasks = () => search.promise;
  await host.start();
  host.view.dispose();
  assert.equal(host.children.at(-1).signal, undefined, "whether the port is missing still has to be known");
  search.resolve(found);
  await settle();
  assert.deepEqual([host.desk.startedNames(), host.notices], [["dev"], []]);
});

test("a task that VS Code does not start is told, and can be started again", async (t) => {
  let fails = true;
  const host = await openProject(t, { tasks, pick: choose("npm: dev"), executeTask: () => { if (fails) throw new Error("Task not found $(alert)"); } });
  await host.start();
  assert.deepEqual(host.notices, [["error", "npm: dev was not started: Task not found $ (alert)"]]);
  assert.equal(host.at(3000).start, undefined);
  fails = false;
  await host.start();
  assert.deepEqual(host.desk.startedNames(), ["dev"]);
});
