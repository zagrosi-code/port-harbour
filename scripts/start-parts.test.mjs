// Tasks that VS Code runs for another one: all that a task starts which does nothing else, and whatever a task waits for.
import assert from "node:assert/strict";
import test from "node:test";
import { serverOf, until } from "./expected.mjs";
import { choose, compound, openProject, said, script, settle, written } from "./starts.mjs";

const BOTH = ["npm: web", "npm: api"];
const both = (root) => [script(root, "web", "vite"), script(root, "api", "node api")];

/** A project whose port is started by one task that needs these others, by their names. */
async function startOne(t, { needs = BOTH, tasks = both, one = (root) => compound(root, "Everything", ...needs), ...options } = {}) {
  const host = await openProject(t, {
    tasks: (root) => [one(root), ...tasks(root)], pick: (items) => choose(one("").name)(items), ...options
  });
  await host.start();
  const [run] = host.desk.started;
  const [, ...others] = host.desk.tasks;
  return Object.assign(host, {
    run, others,
    /** Somebody or something has VS Code run one of the others. */
    begin: (index, terminal) => host.desk.run(others[index], 91 + index, terminal),
    async showTerminal() {
      await host.send({ type: "showTerminal", port: 3000 });
      await settle();
    }
  });
}

/** The same with two servers that run. */
async function startBoth(t, options) {
  const host = await startOne(t, options);
  return Object.assign(host, { web: host.begin(0), api: host.begin(1) });
}

/** The server of the port comes, stays for a while and goes. */
async function serve(host) {
  const server = serverOf(host.root, 3000);
  await host.look(1, server);
  await until(() => host.at(3000).now.is === "up");
  await host.look(100, server);
}

test("a task that only starts others is as far as these are, and the one that fails ends it", async (t) => {
  const host = await startBoth(t);
  // In VS Code it ends as soon as the others are ready or, without a word on that, when they end.
  host.desk.drop(host.run);
  await host.look(30);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(host.web.execution, 3);
  await host.look(4);
  assert.deepEqual([host.at(3000).start, said(host)], [{ is: "coming" }, []], "the server can still be that of the other one");
  await host.look(2);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 3 });
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
  await host.showTerminal();
  assert.deepEqual([host.web.terminal.shown, host.api.terminal.shown], [[false], []]);
  host.desk.end(host.api.execution, 0);
  await host.look(8);
  assert.equal(said(host).length, 1);
});

test("a part that fails just before the server of another one comes is no word to anybody", async (t) => {
  const host = await startOne(t, { needs: ["npm: lint", "npm: web"], tasks: (root) => [script(root, "lint", "eslint ."), script(root, "web", "vite")] });
  const lint = host.begin(0);
  host.begin(1);
  host.desk.end(lint.execution, 1);
  await host.look(3);
  await serve(host);
  assert.deepEqual(host.notices, [["status", "Port 3000: Listening"]]);
});

test("of several that fail the first one is named, whichever began first", async (t) => {
  const host = await startBoth(t);
  host.desk.end(host.api.execution, 1);
  await host.look(4);
  host.desk.end(host.web.execution, 130);
  await host.look(4);
  assert.deepEqual(said(host), ["npm: api ended with exit code 1, and nothing listens at port 3000."]);
});

test("a task that only starts others ends as well as they do, and as badly even if VS Code says no word of it", async (t) => {
  const host = await startOne(t, { needs: ["npm: build"], tasks: (root) => [script(root, "build", "vite build")] });
  const build = host.begin(0);
  host.desk.end(build.execution, 0);
  host.desk.drop(host.run);
  await host.look(8);
  assert.deepEqual(said(host), ["Everything ended with exit code 0, and nothing listens at port 3000."]);
  await host.showTerminal();
  assert.deepEqual(build.terminal.shown, [false]);

  // It calls the whole off if another part cannot begin, and shows only that.
  const other = await startOne(t);
  other.desk.end(other.begin(0).execution, 1);
  await other.look(4);
  assert.deepEqual(said(other), ["npm: web ended with exit code 1, and nothing listens at port 3000."]);
});

test("of a part that VS Code cannot launch the way leads to its words, and not to the terminal of another one", async (t) => {
  const host = await startOne(t);
  const { terminal } = host.begin(1);
  host.desk.fail(host.desk.run(host.others[0]).execution);
  await host.look(6);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", isUnlaunched: true });
  await host.showTerminal();
  assert.deepEqual([terminal.shown, host.executed.at(-1)], [[], ["workbench.action.terminal.focus"]]);
});

test("a task that only starts others and has none to show for it leaves the port as it was, too", async (t) => {
  const host = await startOne(t);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.drop(host.run);
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.notices], [undefined, []]);
});

test("whatever somebody starts by hand is no part of a task that does not name it, however soon", async (t) => {
  const host = await startOne(t, {
    needs: ["npm: web"], tasks: (root) => [script(root, "web", "vite"), script(root, "test", "vitest"), script(root, "watch", "tsc --watch")]
  });
  const { execution, terminal } = host.begin(0);
  host.desk.end(host.begin(1).execution, 1);
  host.begin(2);
  await host.look(20);
  assert.deepEqual([host.at(3000).start, said(host)], [{ is: "coming" }, []]);
  await host.showTerminal();
  assert.deepEqual(terminal.shown, [false], "not that of the one that has failed");
  host.desk.end(execution, 3);
  await host.look(4);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 3 }, "whatever else goes on");
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
});

test("a task that VS Code has called off takes none for its own that begins after it", async (t) => {
  const names = { 3000: "npm: dev", 3001: "Everything" };
  const host = await openProject(t, {
    ports: { 3000: "", 3001: "" }, pick: (items, { title }) => choose(names[/\d+/.exec(title)[0]])(items),
    tasks: (root) => [script(root, "dev", "vite"), compound(root, "Everything", ...BOTH), ...both(root), script(root, "lint", "eslint .")]
  });
  await host.start(3000);
  await host.start(3001);
  const [, , web, , lint] = host.desk.tasks;
  host.desk.run(web, 91);
  host.desk.end(host.desk.run(lint, 95).execution, 1);
  await host.look(20);
  assert.deepEqual([3000, 3001].map((port) => host.at(port).start), [undefined, { is: "coming" }]);
  assert.deepEqual(host.notices, []);
  await host.start(3000);
  assert.deepEqual(host.desk.startedNames(), ["dev", "Everything", "dev"]);
});

test("a task that asks its user something first still belongs to the one that needs it, and has a minute from then on", async (t) => {
  const host = await startOne(t);
  host.view.dispose();
  await host.look(70);
  host.show();
  assert.equal(host.at(3000).start, undefined, "nobody can tell whether it will ever begin");
  host.view.dispose();
  const { execution } = host.begin(0);
  await host.look(58);
  assert.deepEqual(host.notices, []);
  host.show();
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(execution, 3);
  await host.look(4);
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
});

test("tasks that follow one another all belong to the one that needs them, however late each begins", async (t) => {
  const host = await startOne(t, {
    needs: ["npm: build", "npm: types", "npm: web"],
    tasks: (root) => [script(root, "build", "vite build"), script(root, "types", "tsc --watch"), script(root, "web", "vite")]
  });
  const build = host.begin(0);
  await host.look(50);
  host.desk.end(build.execution, 0);
  await host.look(8);
  assert.deepEqual(host.at(3000).start, { is: "coming" }, "the next one begins at any moment");
  // The question for a password, or a port, can wait for long.
  await host.look(50);
  host.begin(1);
  await host.look(50);
  const web = host.begin(2);
  host.desk.end(web.execution, 3);
  await host.look(6);
  assert.deepEqual(said(host), ["npm: web ended with exit code 3, and nothing listens at port 3000."]);
  await host.showTerminal();
  assert.deepEqual(web.terminal.shown, [false]);
});

test("a task that only starts others can be started again as soon as one of them has failed, though the rest goes on", async (t) => {
  const host = await startBoth(t);
  await host.look(20);
  await host.start();
  assert.deepEqual([host.desk.started.length, host.web.terminal.shown], [1, [true]], "all of it runs");
  host.desk.end(host.web.execution, 1);
  await host.look(6);
  assert.equal(host.at(3000).start.is, "ended", "so the page offers it");
  void host.command("harbour.startExpected");
  await settle();
  assert.deepEqual(host.lists().at(-1), ["3000"], "and the command, too");
  await host.start();
  assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
  await host.look(8);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.start();
  assert.equal(host.desk.started.length, 2, "it may begin at any moment");
  const again = host.begin(0);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  // VS Code tells the end of both starts at once, and only when nothing of them runs any more.
  host.desk.end(host.api.execution, 0);
  host.desk.end(again.execution, 2);
  host.desk.drop(host.run);
  await host.look(3);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 2 });
});

test("a server that its user has quit can be started again at once, though the rest goes on", async (t) => {
  const host = await startBoth(t);
  await serve(host);
  // Such as with the key that Vite has for it.
  host.desk.end(host.web.execution, 0);
  await host.look(3);
  await host.look(3);
  assert.deepEqual([host.at(3000).now.is, host.at(3000).start], ["missing", undefined], "nothing is on its way");
  await host.start();
  assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
  assert.deepEqual(host.at(3000).start, { is: "coming" });
});

test("a server that begins anew by itself is on its way, whatever had to be done before it", async (t) => {
  const host = await startOne(t, { needs: ["npm: seed", "npm: web"], tasks: (root) => [script(root, "seed", "node seed"), script(root, "web", "nodemon")] });
  const seed = host.begin(0);
  host.desk.end(seed.execution, 0);
  const web = host.begin(1);
  await serve(host);
  await host.look(3);
  await host.look(3);
  assert.deepEqual([host.at(3000).now.is, host.at(3000).start], ["missing", { is: "coming" }]);
  await host.start();
  assert.deepEqual([host.desk.started.length, seed.terminal.shown, web.terminal.shown], [1, [], [true]]);
  // The same once more, after all of it has ended.
  host.desk.end(web.execution, 0);
  host.desk.drop(host.run);
  await host.look(8);
  await host.start();
  host.desk.end(host.begin(0).execution, 0);
  host.begin(1);
  await host.look(20);
  assert.deepEqual([host.desk.started.length, host.at(3000).start], [2, { is: "coming" }], "whoever was there before is none of its servers");
});

test("what has quit without a server, or was called off without a word, can be started again after a minute", async (t) => {
  for (const spoil of [(host) => host.desk.end(host.begin(1).execution, 0), () => {}]) {
    const host = await startOne(t);
    host.begin(0);
    spoil(host);
    await host.look(20);
    await host.start();
    assert.equal(host.desk.started.length, 1, "the server may still come");
    await host.look(50);
    assert.deepEqual(host.at(3000).start, { is: "silent" });
    await host.start();
    assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
    assert.deepEqual(host.at(3000).start, { is: "coming" });
  }
});

test("a task of which every part runs is not started, whoever has begun them, and one of their terminals is shown", async (t) => {
  const all = (root) => [
    compound(root, "Everything", "Serve", "npm: api"), written(root, "Serve", "serve dist", { dependsOn: "npm: build" }),
    script(root, "api", "node api"), script(root, "build", "vite build")
  ];
  const host = await openProject(t, { tasks: all, pick: choose("Everything") });
  const [, serve, api, build] = host.desk.tasks;
  // As VS Code's own menu does.
  host.desk.end(host.desk.run(build, 90).execution, 0);
  const { terminal } = host.desk.run(serve, 91);
  await host.look(100);
  const { execution } = host.desk.run(api, 92);
  await host.look(30);
  await host.start();
  assert.deepEqual([host.desk.started, terminal.shown], [[], [true]]);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  await host.look(30);
  assert.deepEqual(host.at(3000).start, { is: "silent" }, "a minute after the last of them has begun");
  await host.start();
  assert.deepEqual(host.desk.started, []);
  assert.deepEqual(host.lists(), [["Serve", "Everything", "npm: api", "npm: build"]], "it is remembered");
  host.desk.end(execution, 0);
  await host.start();
  assert.deepEqual(host.desk.startedNames(), ["Everything"]);
});

test("a part that somebody has added to a task since that began is started, too", async (t) => {
  const host = await startOne(t, { needs: ["npm: web"] });
  host.begin(0);
  await host.look(70);
  await host.start();
  assert.equal(host.desk.started.length, 1, "all of it runs");
  host.configure({ tasks: [{ label: "Everything", dependsOn: BOTH }] }, host.root);
  await host.start();
  assert.equal(host.desk.started.length, 2, "VS Code leaves out what runs");
});

test("whoever has clicked on a task of which every part ran is told how that ends, too", async (t) => {
  const host = await openProject(t, { tasks: (root) => [compound(root, "Everything", ...BOTH), ...both(root)], pick: choose("Everything") });
  const runs = [1, 2].map((index) => host.desk.run(host.desk.tasks[index], 90 + index));
  await host.start();
  assert.deepEqual(host.desk.started, []);
  for (const { execution } of runs) host.desk.end(execution, 0);
  await host.look(8);
  assert.deepEqual(said(host), ["Everything ended with exit code 0, and nothing listens at port 3000."]);
});

test("what runs already and has no terminal that anybody could show is told", async (t) => {
  const host = await openProject(t, {
    tasks: (root) => [compound(root, "Everything", "npm: web"), script(root, "web", "vite")], pick: choose("Everything"), running: (all) => [all[1]]
  });
  await host.look(20);
  await host.start();
  assert.deepEqual(host.desk.started, []);
  assert.deepEqual(host.notices, [["info", "Everything runs already, and nothing listens at port 3000 yet."]]);
});

test("the end of a task that nobody has seen begin changes nothing", async (t) => {
  const host = await startOne(t);
  const { execution } = host.begin(0);
  await host.look(20);
  // VS Code tells of no beginning of such a task, whoever has started it.
  host.desk.drop({ task: host.desk.tasks[0] });
  await host.look(8);
  assert.deepEqual([host.at(3000).start, host.notices], [{ is: "coming" }, []]);
  await host.start();
  assert.equal(host.desk.started.length, 1);
  host.desk.end(execution, 3);
  host.desk.drop(host.run);
  await host.look(4);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: web", code: 3 });
});

const serveAfter = (...dependsOn) => (root) => written(root, "Serve", "serve dist", { dependsOn });

test("a task is told apart from those that it has waited for, whatever goes on of them", async (t) => {
  const host = await startOne(t, {
    one: serveAfter("npm: types", "npm: build"), tasks: (root) => [script(root, "types", "tsc --watch"), script(root, "build", "vite build")]
  });
  host.begin(0);
  host.desk.end(host.begin(1).execution, 0);
  await host.look(20);
  await host.start();
  assert.equal(host.desk.started.length, 1, "VS Code would ask what to do with the one that waits");
  host.desk.begin(host.run, 93);
  await host.look(59);
  assert.deepEqual(host.at(3000).start, { is: "coming" }, "a minute counts from when it has begun itself");
  host.desk.end(host.run, 3);
  await host.look(4);
  assert.deepEqual(said(host), ["Serve ended with exit code 3, and nothing listens at port 3000."]);
});

test("a task that has not begun after a minute can be started again, unless one that it waits for has work to do", async (t) => {
  for (const isBackground of [false, true]) {
    const host = await startOne(t, { one: serveAfter("npm: types"), tasks: (root) => [script(root, "types", "tsc", { isBackground })] });
    const { terminal } = host.begin(0);
    await host.look(50);
    await host.start();
    assert.deepEqual([host.desk.started.length, terminal.shown.length], [1, 1], "it may begin at any moment");
    await host.look(20);
    assert.deepEqual(host.at(3000).start, { is: "silent" });
    await host.start();
    // After one in the background, VS Code can have called it off without a word, as for want of a setting.
    assert.deepEqual([host.desk.started.length, terminal.shown.length], isBackground ? [2, 1] : [1, 2]);
    assert.deepEqual(host.at(3000).start, { is: isBackground ? "coming" : "silent" });
  }
});

test("a task whose forerunners run already is started all the same", async (t) => {
  const host = await openProject(t, { tasks: (root) => [serveAfter("npm: types")(root), script(root, "types", "tsc --watch")], pick: choose("Serve") });
  host.desk.run(host.desk.tasks[1], 91);
  await host.start();
  assert.deepEqual(host.desk.startedNames(), ["Serve"]);
});

test("a task that asks something after its forerunners and gets no answer leaves the port as it was", async (t) => {
  const host = await startOne(t, { one: serveAfter("npm: build"), tasks: (root) => [script(root, "build", "vite build")] });
  host.desk.end(host.begin(0).execution, 0);
  host.desk.drop(host.run);
  await host.look(100);
  assert.deepEqual([host.at(3000).start, host.notices], [undefined, []]);
});

/** Two servers, of which one needs the other. */
const chain = (root) => [written(root, "Serve", "serve dist", { dependsOn: "npm: api" }), script(root, "api", "node api")];

test("one that others have waited for does not count once they run, unless it is to be started for itself", async (t) => {
  for (const [needs, end] of [[["Serve"], undefined], [["Serve", "npm: api"], { is: "ended", by: "npm: api", code: 1 }]]) {
    const host = await startOne(t, { needs, tasks: chain });
    const api = host.begin(1);
    const serve = host.begin(0);
    await host.start();
    assert.deepEqual([host.desk.started.length, serve.terminal.shown.length + api.terminal.shown.length], [1, 1], "all of it runs");
    host.desk.end(api.execution, 1);
    await host.look(8);
    assert.deepEqual([host.at(3000).start, said(host).length], [end ?? { is: "coming" }, end ? 1 : 0], needs.join());
    await host.start();
    assert.equal(host.desk.started.length, end ? 2 : 1, needs.join());
  }
});

test("of a server and what it has waited for, the terminal is that of the server, and its end is the end", async (t) => {
  const host = await startOne(t, { needs: ["Serve"], tasks: chain });
  const api = host.begin(1);
  const serve = host.begin(0);
  await host.start();
  assert.deepEqual([serve.terminal.shown, api.terminal.shown], [[true], []]);
  host.desk.end(serve.execution, 3);
  await host.look(3);
  assert.deepEqual(said(host), ["Serve ended with exit code 3, and nothing listens at port 3000."]);
});

test("what a part has to wait for belongs to the whole, too", async (t) => {
  const host = await startOne(t, { needs: ["Serve"], tasks: chain });
  const { execution } = host.begin(1);
  await host.look(50);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(execution, 1);
  await host.look(3);
  assert.deepEqual(said(host), ["npm: api ended with exit code 1, and nothing listens at port 3000."]);
});

test("a task whose forerunner fails never begins, and that one is named", async (t) => {
  // This VS Code tells nothing of the task that had to wait.
  for (const isTold of [false, true]) {
    const host = await startOne(t, { one: serveAfter("npm: build"), tasks: (root) => [script(root, "build", "vite build")] });
    host.desk.end(host.begin(0).execution, 2);
    if (isTold) host.desk.drop(host.run);
    await host.look(4);
    assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: build", code: 2 });
    assert.deepEqual(said(host), ["npm: build ended with exit code 2, and nothing listens at port 3000."]);
    await host.start();
    assert.equal(host.desk.started.length, 2);
  }

  const other = await startOne(t, {
    one: serveAfter("npm: types", "npm: build"), tasks: (root) => [script(root, "types", "tsc --watch"), script(root, "build", "vite build")]
  });
  other.begin(0);
  other.desk.end(other.begin(1).execution, 2);
  await other.look(6);
  assert.deepEqual(said(other), ["npm: build ended with exit code 2, and nothing listens at port 3000."]);
  await other.start();
  assert.equal(other.desk.started.length, 2, "whatever else goes on");
});

test("a task that starts others whose names nobody knows is started, too", async (t) => {
  const host = await startOne(t, { entries: [] });
  host.begin(0);
  assert.deepEqual([host.desk.startedNames(), host.at(3000).start], [["Everything"], { is: "coming" }]);
  await host.start();
  assert.equal(host.desk.started.length, 1);
  await host.look(20);
  assert.equal(host.at(3000).start, undefined, "nobody can tell what has become of it");
  await host.start();
  assert.equal(host.desk.started.length, 2);
});

test("the parts of a task are found however tasks.json names them, and however deep", async (t) => {
  const web = (root) => script(root, "web", "vite");
  // A script that stands in tasks.json without a name of its own is known by its bare name there.
  const own = (root) => Object.assign(web(root), { source: "Workspace" });
  const everything = { label: "Everything", dependsOn: "npm: web" };
  for (const [entries, part = web] of [
    [[everything]],
    [[{ ...everything, dependsOn: ["npm: web"] }]],
    [[{ ...everything, dependsOn: { type: "npm", script: "web" } }]],
    [[{ ...everything, type: "shell" }]],
    [[{ ...everything, dependsOn: "Web" }, { label: "Web", type: "process", dependsOn: "npm: web" }]],
    [[{ taskName: "Everything", dependsOn: "npm: web" }]],
    [[everything, { type: "npm", script: "web", problemMatcher: [] }], own],
    // Its command can depend on the system, which is Linux here. For another one it has none.
    [[{ ...everything, dependsOn: "Web" }, { label: "Web", type: "shell", linux: { command: "vite" } }], (root) => written(root, "Web", "vite")],
    [[{ ...everything, dependsOn: "Web" }, { label: "Web", type: "shell", windows: { command: "vite" }, dependsOn: "npm: web" }]],
    [[{ ...everything, dependsOn: "Servers" }, { label: "Servers", type: "shell", dependsOn: ["Frontend"] }, { label: "Frontend", dependsOn: ["npm: web", "Everything"] }]],
    [[null, 7, "npm: web", [], { label: 7, dependsOn: 7 }, { ...everything, dependsOn: [null, 7, {}, [], "npm: web"] }]]
  ]) {
    const host = await openProject(t, { tasks: (root) => [compound(root, "Everything"), part(root)], pick: choose("Everything"), entries });
    await host.start();
    const { execution } = host.desk.run(host.desk.tasks[1], 91);
    await host.look(70);
    await host.start();
    assert.equal(host.desk.started.length, 1, `all of it runs: ${JSON.stringify(entries)}`);
    host.desk.end(execution, 3);
    await host.look(4);
    assert.equal(host.at(3000).start.code, 3, JSON.stringify(entries));
  }
});

test("a task of tasks.json that has no command only starts others, whatever its type", async (t) => {
  const host = await startOne(t, { one: (root) => Object.assign(compound(root, "Everything", ...BOTH), { definition: { type: "shell" } }) });
  const web = host.begin(0);
  host.desk.end(host.begin(1).execution, 1);
  await host.look(6);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "npm: api", code: 1 });
  await host.start();
  const [, again] = host.desk.started;
  for (const execution of [web.execution, host.begin(1).execution]) host.desk.end(execution, 0);
  host.desk.drop(again);
  await host.look(6);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "Everything", code: 0 });
});

test("tasks that need one another in a circle keep nobody waiting", async (t) => {
  const host = await startOne(t, {
    one: serveAfter("Other"), tasks: (root) => [written(root, "Other", "serve other", { dependsOn: ["Serve", "Other"] })]
  });
  host.begin(0);
  host.desk.begin(host.run, 93);
  await host.look(4);
  assert.deepEqual(host.at(3000).start, { is: "coming" });
  host.desk.end(host.run, 3);
  await host.look(4);
  assert.deepEqual(host.at(3000).start, { is: "ended", by: "Serve", code: 3 });
});

test("a task of a folder knows those of that folder, and one of the user or of the window those that are there", async (t) => {
  const tasks = (root) => [undefined, root].flatMap((owner) => [compound(owner, "Everything", owner ? "Web" : "Site"), written(owner, "Web", "vite"), written(owner, "Site", "vite")]);
  for (const [isFolders, needed] of [[false, "Site"], [true, "Web"]]) {
    for (const isWorkspace of [false, true]) {
      const host = await openProject(t, {
        tasks, pick: (items) => items.filter(({ label }) => label === "Everything")[isFolders ? 1 : 0],
        // A window with several folders has a file of its own for them.
        ...(isWorkspace && { settings: { tasks: undefined }, workspaceSettings: { tasks: [{ label: "Everything", dependsOn: "Site" }] } })
      });
      await host.start();
      for (const task of host.desk.tasks.filter(({ execution, name, scope }) => execution && (name !== needed || typeof scope === "object" !== isFolders))) {
        host.desk.end(host.desk.run(task, 91).execution, 1);
      }
      await host.look(4);
      assert.deepEqual(host.at(3000).start, { is: "coming" });
      const own = host.desk.tasks.find(({ name, scope }) => name === needed && typeof scope === "object" === isFolders);
      host.desk.end(host.desk.run(own, 92).execution, 2);
      await host.look(4);
      assert.deepEqual(host.at(3000).start, { is: "ended", by: needed, code: 2 });
    }
  }
});
