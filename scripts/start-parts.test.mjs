// Tasks that VS Code runs for another one: all that a task starts which does nothing else, and whatever a task waits for.
import assert from "node:assert/strict";
import test from "node:test";
import { choose, compound, openProject, said, script, settle, written } from "./starts.mjs";

const tasks = (root) => [script(root, "dev", "vite --port 3000"), script(root, "api", "node api --port 3001")];

/** A project whose port is started by a task that only starts others, which are these. */
async function startAll(t, others) {
  const host = await openProject(t, { tasks: (root) => [compound(root, "Everything"), ...others(root)], pick: choose("Everything") });
  await host.start();
  const [run] = host.desk.started;
  const [, ...parts] = host.desk.tasks;
  return Object.assign(host, {
    run, parts,
    async showTerminal() {
      await host.send({ type: "showTerminal", port: 3000 });
      await settle();
    }
  });
}

test("a task that only starts others is as far as these are, and names the one that failed", async (t) => {
  const all = (root) => [compound(root, "Everything"), script(root, "web", "vite"), script(root, "api", "node api")];
  const host = await openProject(t, { tasks: all, pick: choose("Everything") });
  await host.start();
  const [run] = host.desk.started;
  const [, web, api] = host.desk.tasks;
  const one = host.desk.run(web, 91);
  const other = host.desk.run(api, 92);
  // In VS Code it ends as soon as the others are ready or, without a word on that, when they end.
  host.desk.drop(run);
  await host.look(30);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(one.execution, 3);
  await host.look(20);
  assert.deepEqual([host.at(3000).start, said(host)], [{ is: "coming" }, []], "the other one runs");
  host.desk.end(other.execution, 0);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 3 });
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
  await host.send({ type: "showTerminal", port: 3000 });
  await settle();
  assert.deepEqual([one.terminal.shown, other.terminal.shown], [[false], []]);
});

test("of several that fail the first one is named, whichever began first", async (t) => {
  const host = await startAll(t, (root) => [script(root, "web", "vite"), script(root, "api", "node api")]);
  const [web, api] = host.parts.map((task, i) => host.desk.run(task, 91 + i));
  host.desk.end(api.execution, 1);
  await host.look(4);
  host.desk.end(web.execution, 130);
  host.desk.drop(host.run);
  await host.look(4);
  assert.deepEqual(said(host), ["npm: api ended with exit code 1, and nothing listens at port 3000."]);
});

test("a task that only starts others ends as well as they do, and as badly even if VS Code says no word of it", async (t) => {
  const host = await startAll(t, (root) => [script(root, "build", "vite build")]);
  host.desk.end(host.desk.run(host.parts[0], 91).execution, 0);
  host.desk.drop(host.run);
  await host.look(8);
  assert.deepEqual(said(host), ["Everything ended with exit code 0, and nothing listens at port 3000."]);

  // It calls the whole off if another part cannot begin, and shows only that.
  const other = await startAll(t, (root) => [script(root, "web", "vite"), script(root, "api", "node api")]);
  other.desk.end(other.desk.run(other.parts[0], 91).execution, 1);
  await other.look(20);
  assert.deepEqual(said(other), ["npm: web ended with exit code 1, and nothing listens at port 3000."]);
});

test("a task that only starts others and has none to show for it leaves the port as it was, too", async (t) => {
  const host = await openProject(t, { tasks: (root) => [compound(root, "Everything")], pick: choose("Everything") });
  await host.start();
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.drop(host.desk.started[0]);
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.notices], [undefined, []]);
});

test("whatever somebody starts later by hand is no part of a task that only starts others", async (t) => {
  const host = await startAll(t, (root) => [script(root, "web", "vite"), script(root, "test", "vitest"), script(root, "watch", "tsc --watch")]);
  const [web, check, watch] = host.parts;
  const { execution, terminal } = host.desk.run(web, 91);
  await host.look(20);
  host.desk.end(host.desk.run(check, 92).execution, 1);
  host.desk.run(watch, 93);
  await host.showTerminal();
  assert.deepEqual(terminal.shown, [false], "not that of the one that has failed");
  host.desk.end(execution, 3);
  host.desk.drop(host.run);
  await host.look(4);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 3 }, "whatever else goes on");
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
});

test("a task that asks its user something first still belongs to the one that needs it", async (t) => {
  const host = await startAll(t, (root) => [script(root, "web", "vite")]);
  await host.look(40);
  assert.equal(host.at(3000).start, undefined);
  const { execution } = host.desk.run(host.parts[0], 91);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(execution, 3);
  host.desk.drop(host.run);
  await host.look(4);
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
});

test("tasks that follow one another all belong to the one that needs them, however long each takes", async (t) => {
  const host = await startAll(t, (root) => [
    script(root, "build", "vite build"), script(root, "types", "tsc --watch", { isBackground: true }), script(root, "web", "vite")
  ]);
  const [build, types, web] = host.parts;
  const { execution } = host.desk.run(build, 91);
  await host.look(50);
  host.desk.end(execution, 0);
  host.desk.run(types, 92);
  // One in the background goes on, and is ready at some time that nobody tells.
  await host.look(50);
  const last = host.desk.run(web, 93);
  host.desk.end(last.execution, 3);
  await settle();
  await host.showTerminal();
  assert.deepEqual(last.terminal.shown, [false]);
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

test("a task is told apart from those that it has waited for, whatever goes on of them", async (t) => {
  const all = (root) => [written(root, "Serve", "serve dist"), script(root, "types", "tsc --watch", { isBackground: true }), script(root, "build", "vite build")];
  const host = await openProject(t, { tasks: all, pick: choose("Serve") });
  await host.start();
  const [run] = host.desk.started;
  const [, types, build] = host.desk.tasks;
  host.desk.run(types, 91);
  const { execution } = host.desk.run(build, 92);
  host.desk.end(execution, 1);
  await host.look(20);
  await host.start();
  assert.equal(host.desk.started.length, 1, "VS Code would ask what to do with the one that waits");
  host.desk.begin(run, 93);
  host.desk.end(run, 3);
  await host.look(4);
  assert.deepEqual(said(host), ["Serve ended with exit code 3, and nothing listens at port 3000."]);
});

test("a task whose forerunner fails never begins, and that one is named", async (t) => {
  const all = (root) => [written(root, "Serve", "serve dist"), script(root, "build", "vite build")];
  const host = await openProject(t, { tasks: all, pick: choose("Serve") });
  await host.start();
  const build = host.desk.run(host.desk.tasks[1], 91);
  host.desk.end(build.execution, 2);
  host.desk.drop(host.desk.started[0]);
  await host.look(3);
  assert.deepEqual(said(host), ["npm: build ended with exit code 2, and nothing listens at port 3000."]);
});
