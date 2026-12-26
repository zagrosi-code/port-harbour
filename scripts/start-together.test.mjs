// The command that starts whatever is missing, also while no view is open.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { BLOG, serverOf, until } from "./expected.mjs";
import { choose, compound, openProject, project, said, script, settle, written } from "./starts.mjs";

const PORTS = { 3000: "Web app", 3001: "API", 5432: "", 6379: "Cache" };
const tasks = (root) => [script(root, "dev", "run both"), script(root, "db", "postgres -p 5432"), script(root, "cache", "redis --port 6379")];
const KEPT = "harbour.starters";
const kept = (root, starters) => ({
  [KEPT]: JSON.stringify(Object.entries(starters).map(([port, task]) =>
    ({ port: Number(port), folder: `file://${root}`, starter: { task, type: "npm", folder: `file://${root}` } })))
});

/** Runs the command while the scanner finds these rows. */
async function startExpected(host, ...rows) {
  if (host.children.length) await host.look(3, ...rows);
  const done = host.command("harbour.startExpected");
  await settle();
  await host.look(1, ...rows);
  await settle();
  return done;
}

/** Answers the first list with these ports, and every other one with what names its port. */
const ticking = (...ports) => (items, { canPickMany }) =>
  canPickMany ? items.filter(({ label }) => ports.includes(Number(label))) : items[0];

test("the command lists what is missing, and what is remembered is ticked", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, { root, ports: PORTS, tasks, kept: kept(root, { 3000: "npm: dev", 3001: "npm: dev" }) });
  await startExpected(host, serverOf(BLOG, 6379));
  const [{ items, options }] = host.picks;
  assert.equal(options.title, "Start expected servers");
  assert.equal(options.canPickMany, true);
  assert.deepEqual(items.map(({ label, description, detail, picked }) => [label, description, detail, picked]), [
    ["3000", "Web app", "npm: dev", true], ["3001", "API", "npm: dev", true], ["5432", "", "You pick what starts it", false]
  ]);
  assert.deepEqual(host.desk.started, [], "a list that is closed starts nothing");
});

test("all that is ticked starts together, each task once, after the others have asked for theirs", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, {
    root, ports: PORTS, tasks, kept: kept(root, { 3000: "npm: dev", 3001: "npm: dev" }), pick: ticking(3000, 3001, 5432)
  });
  await startExpected(host);
  assert.deepEqual(host.picks.map(({ options }) => options.title), ["Start expected servers", "Start port 5432"]);
  assert.deepEqual(host.desk.startedNames().sort(), ["db", "dev"]);
  assert.deepEqual([3000, 3001, 5432, 6379].map((port) => host.at(port).start?.is), ["coming", "coming", "coming", undefined]);
  assert.equal(host.at(5432).starter, "npm: db");
  // What is on its way is not offered again.
  await startExpected(host);
  assert.deepEqual(host.picks[2].items.map(({ label }) => label), ["6379"]);
});

test("however many are ticked, VS Code is asked once for the tasks of a type", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, {
    root, ports: PORTS, tasks, kept: kept(root, { 3000: "npm: dev", 5432: "npm: db", 6379: "npm: cache" }), pick: ticking(3000, 5432, 6379)
  });
  await startExpected(host);
  assert.deepEqual(host.desk.startedNames().sort(), ["cache", "db", "dev"]);
  assert.deepEqual(host.desk.asked.map((filter) => ({ ...filter })), [{ type: "npm" }]);
});

test("a port whose list Escape closes is left out, and the others start", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, {
    root, ports: PORTS, tasks, kept: kept(root, { 3000: "npm: dev" }),
    pick: (items, { canPickMany, title }) => canPickMany ? items : title.includes("5432") ? host.command("harbour.leaveList") : items[0]
  });
  await startExpected(host);
  assert.equal(host.picks.length, 4, "each of the three others has asked");
  assert.deepEqual(host.desk.startedNames().sort(), ["cache", "dev"]);
});

test("whoever comes while a list is open keeps the port and is named, and the others start", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const list = Promise.withResolvers();
  const host = await openProject(t, {
    root, ports: PORTS, tasks, kept: kept(root, { 3000: "npm: dev", 6379: "npm: cache" }),
    pick: (items, options) => options.canPickMany ? ticking(3000, 5432, 6379)(items, options) : list.promise
  });
  const done = startExpected(host);
  await until(() => host.picks.length === 2);
  assert.equal(host.picks[1].options.placeHolder, "Choose what starts it, this time and from now on.", "it starts only after the last list");
  await host.look(1, serverOf(BLOG, 3000));
  await until(() => host.at(3000).now.is === "taken");
  list.resolve(host.picks[1].items[0]);
  await done;
  assert.deepEqual(host.desk.startedNames().sort(), ["cache", "db"]);
  assert.deepEqual(said(host), ["The others are on their way. Port 3000: Taken by Vite · blog."]);
});

test("of two folders that expect one port only the first is ticked", async (t) => {
  const [shop, blog] = ["shop", "blog"].map((name) => project({}, `twice/${name}`));
  const both = { ...kept(shop, { 3000: "npm: dev" }) };
  both[KEPT] = JSON.stringify([shop, blog].flatMap((root) => JSON.parse(kept(root, { 3000: "npm: dev" })[KEPT])));
  const host = await openProject(t, {
    root: shop, ports: { 3000: "" }, folders: [shop, blog], folderSettings: { [blog]: { expectedPorts: { 3000: "", 4000: "" } } }, kept: both,
    workspaceFile: "/work/all.code-workspace", tasks: () => [script(shop, "dev", "vite"), script(blog, "dev", "astro")]
  });
  await startExpected(host);
  assert.deepEqual(host.picks[0].items.map(({ label, description, picked }) => [label, description, picked]),
    [["3000", "blog", true], ["3000", "shop", false], ["4000", "blog", false]]);
  await host.start(3000, "npm: dev");
  assert.deepEqual(host.desk.started, [], "a port alone names none of them");
  await host.send({ type: "start", port: 3000, folder: "blog", starter: "npm: dev" });
  await settle();
  await startExpected(host);
  assert.deepEqual(host.picks[1].items.map(({ label, description, picked }) => [label, description, picked]),
    [["3000", "shop", false], ["4000", "blog", false]], "the server of the other one is on its way");
});

test("without a view the command looks at the ports first, and tells how it went", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, { root, ports: { 3000: "Web app" }, tasks, kept: kept(root, { 3000: "npm: dev" }), isShown: false, pick: ticking(3000) });
  assert.equal(host.children.length, 0);
  await startExpected(host);
  assert.equal(host.children.length, 1);
  assert.deepEqual(host.progress.slice(0, 1), ["Scanning ports"]);
  assert.deepEqual(host.desk.startedNames(), ["dev"]);
  const [run] = host.desk.started;
  host.desk.begin(run, 77);
  assert.equal(host.children[0].signal, undefined);
  const server = serverOf(root, 3000);
  host.publish(server);
  await until(() => host.notices.length);
  assert.deepEqual(host.notices, [["status", "Port 3000: Listening"]]);
  assert.equal(host.children[0].signal, "SIGTERM", "nobody waits any more");
});

test("a scanner that has ended is started again for the command, whoever has a view open", async (t) => {
  const host = await openProject(t, { ports: { 3000: "" }, tasks });
  host.children.at(-1).emit("close", 1, null);
  void host.command("harbour.startExpected");
  await settle();
  assert.deepEqual([host.children.length, host.picks.length], [2, 0]);
  await host.look(1);
  assert.deepEqual(host.lists(), [["3000"]]);
});

test("the scanner rests again after a list that was closed, and after one that cannot be shown", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, { root, ports: { 3000: "" }, tasks, isShown: false });
  await startExpected(host);
  assert.equal(host.picks.length, 1);
  assert.equal(host.children.at(-1).signal, "SIGTERM");
  const done = host.command("harbour.startExpected");
  await settle();
  host.children.at(-1).emit("error", new Error("no such file"));
  await done;
  assert.deepEqual(host.notices, [["error", "Scan failed: Scanner error: no such file"]]);
  // Whoever closes the harbour meanwhile need not wait for a scanner that is gone.
  const closed = host.command("harbour.startExpected");
  await settle();
  host.command("harbour.close");
  await closed;
  assert.deepEqual(host.notices.at(-1), ["error", "Scan failed: the scanner was stopped"]);
});

test("after the computer has slept, the command waits until somebody has looked at the ports again", async (t) => {
  const host = await openProject(t, { ports: { 3000: "" }, tasks });
  host.uptime += 3600;
  host.now += 3_600_000;
  void host.command("harbour.startExpected");
  await settle();
  assert.deepEqual([host.picks, host.notices, host.children.length], [[], [], 1]);
  await host.look(1);
  assert.deepEqual(host.lists(), [["3000"]]);
});

test("while somebody waits for a server, the command need not look at the ports once more", async (t) => {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, {
    root, ports: { 3000: "", 3001: "" }, tasks, kept: kept(root, { 3000: "npm: dev" }), isShown: false, pick: ticking(3000)
  });
  await startExpected(host);
  void host.command("harbour.startExpected");
  await settle();
  assert.deepEqual(host.lists().at(-1), ["3001"]);
  assert.equal(host.children.length, 1);
});

/** Starts one task for each of two ports. That of the second one only starts others, which have these names. */
async function startWith(t, ...names) {
  const { root } = await openProject(t, { ports: {} });
  const host = await openProject(t, {
    root, ports: { 3000: "", 3001: "" }, kept: kept(root, { 3000: "npm: dev", 3001: "Everything" }),
    pick: (items, { canPickMany }) => canPickMany ? items : choose("Another")(items),
    tasks: () => [compound(root, "Everything", ...names), script(root, "api", "node api"), script(root, "dev", "vite"), compound(root, "Another", "npm: dev")]
  });
  await startExpected(host);
  return Object.assign(host, { states: () => [3000, 3001].map((port) => host.at(port).start) });
}

test("a task that only starts others does not take one for its own that was started beside it", async (t) => {
  const host = await startWith(t, "npm: api");
  assert.deepEqual(host.desk.startedNames(), ["Everything", "dev"]);
  host.desk.begin(host.desk.started[1], 77);
  host.desk.end(host.desk.run(host.desk.tasks[1], 91).execution, 1);
  await host.look(3);
  assert.deepEqual(host.states(), [{ is: "coming" }, { is: "ended", by: "npm: api", code: 1 }]);
});

test("a task that another one starts anyway is left to that, and both ports wait for it", async (t) => {
  // VS Code would find the second start of it in its way, and ask which one is to end.
  const host = await startWith(t, "npm: api", "npm: dev");
  assert.deepEqual(host.desk.startedNames(), ["Everything"]);
  const [, api, dev] = host.desk.tasks;
  host.desk.run(api, 91);
  assert.deepEqual(host.states(), [{ is: "coming" }, { is: "coming" }], "though VS Code has not begun it yet");
  await startExpected(host);
  await host.start(3000);
  assert.deepEqual([said(host), host.desk.started.length], [["Everything that is missing has been started already."], 1]);
  const { execution } = host.desk.run(dev, 92);
  host.desk.end(execution, 1);
  await host.look(6);
  assert.deepEqual(said(host).slice(1), ["npm: dev ended with exit code 1, and nothing listens at ports 3000, 3001."]);
});

test("if a task fails that starts others, only what has not begun by then has come to nothing", async (t) => {
  const early = await startWith(t, "npm: api", "npm: dev");
  early.desk.end(early.desk.run(early.desk.tasks[1], 91).execution, 1);
  await early.look(3);
  const ended = { is: "ended", by: "npm: api", code: 1 };
  assert.deepEqual([early.states(), said(early)], [[ended, ended], ["npm: api ended with exit code 1, and nothing listens at ports 3000, 3001."]]);
  // VS Code can still begin it, unless its tasks have to follow one another.
  const { execution: dev } = early.desk.run(early.desk.tasks[2], 92);
  assert.deepEqual(early.states()[0], { is: "coming" });
  early.desk.end(dev, 0);
  await early.send({ type: "chooseStart", port: 3001 });
  await settle();
  assert.deepEqual([early.desk.startedNames(), early.states()], [["Everything", "Another"], [{ is: "coming" }, { is: "coming" }]]);

  const late = await startWith(t, "npm: api", "npm: dev");
  const { execution } = late.desk.run(late.desk.tasks[2], 92);
  late.desk.end(late.desk.run(late.desk.tasks[1], 91).execution, 1);
  await late.look(20);
  assert.deepEqual([late.states(), said(late)],
    [[{ is: "coming" }, ended], ["npm: api ended with exit code 1, and nothing listens at port 3001."]]);
  late.desk.end(execution, 2);
  await late.look(3);
  assert.deepEqual(said(late).slice(1), ["npm: dev ended with exit code 2, and nothing listens at port 3000."]);
});

test("a task that ends well before another one that was started with it is told to have ended, and what goes on is not", async (t) => {
  const host = await startWith(t, "npm: api", "npm: dev");
  host.view.dispose();
  host.desk.run(host.desk.tasks[1], 91);
  host.desk.end(host.desk.run(host.desk.tasks[2], 92).execution, 0);
  await host.look(8);
  assert.deepEqual(said(host), ["npm: dev ended with exit code 0, and nothing listens at port 3000."]);
  await host.look(60);
  assert.deepEqual(said(host).slice(1), ["Everything was started, but nothing listens at port 3001 yet."]);
});

test("what became of a task before says nothing about the click that has another one start it", async (t) => {
  const host = await startWith(t, "npm: api", "npm: dev");
  const [, api, dev] = host.desk.tasks;
  const { execution } = host.desk.run(api, 91);
  host.desk.end(host.desk.run(dev, 92).execution, 2);
  await host.look(8);
  assert.equal(said(host).length, 1);
  host.desk.end(execution, 0);
  host.desk.drop(host.desk.started[0]);
  await startExpected(host);
  host.desk.end(host.desk.run(api, 93).execution, 1);
  host.desk.drop(host.desk.started.at(-1));
  await host.look(8);
  assert.deepEqual(said(host).slice(1), ["npm: api ended with exit code 1, and nothing listens at ports 3000, 3001."]);
});

/** One task that starts a server, which waits for another one. Each of them has a port. */
async function openChain(t) {
  const { root } = await openProject(t, { ports: {} });
  return openProject(t, {
    root, ports: { 3000: "", 3001: "", 3002: "" }, kept: kept(root, { 3000: "Everything", 3001: "Serve", 3002: "npm: api" }),
    tasks: () => [compound(root, "Everything", "Serve"), written(root, "Serve", "serve dist", { dependsOn: "npm: api" }), script(root, "api", "node api")]
  });
}

test("a task that is done when the one begins that has waited for it speaks for itself from then on", async (t) => {
  const host = await openChain(t);
  await host.start(3001);
  assert.deepEqual([3001, 3002].map((port) => host.at(port).start?.is), ["coming", "coming"]);
  host.desk.end(host.desk.run(host.desk.tasks[2], 91).execution, 0);
  host.desk.begin(host.desk.started[0], 92);
  await host.look(8);
  const ended = { is: "ended", by: "npm: api", code: 0 };
  assert.deepEqual([3001, 3002].map((port) => host.at(port).start), [{ is: "coming" }, ended]);
  await host.start(3000);
  assert.deepEqual([host.desk.started.length, host.at(3000).start, host.at(3002).start], [1, { is: "coming" }, ended], "all of it runs");
});

test("the end of a task is told for its own port, whatever becomes of another one that has waited for it", async (t) => {
  // Somebody can also close a question that it asks before it begins.
  for (const goOn of [(desk) => desk.begin(desk.started[0], 92), (desk) => desk.drop(desk.started[0])]) {
    const host = await openChain(t);
    await host.start(3001);
    await host.start(3002);
    const { execution } = host.desk.run(host.desk.tasks[2], 91);
    await host.look(4);
    goOn(host.desk);
    await host.look(4);
    host.desk.end(execution, 1);
    await host.look(8);
    assert.deepEqual(said(host), ["npm: api ended with exit code 1, and nothing listens at port 3002."]);
    assert.deepEqual(host.at(3002).start, { is: "ended", by: "npm: api", code: 1 });
  }
});

test("a task that fails is the end of all that wait for it, one behind the other", async (t) => {
  const host = await openChain(t);
  await host.start(3001);
  await host.start(3000);
  host.desk.end(host.desk.run(host.desk.tasks[2], 91).execution, 1);
  await host.look(8);
  assert.deepEqual([3000, 3001, 3002].map((port) => host.at(port).start), Array(3).fill({ is: "ended", by: "npm: api", code: 1 }));
  assert.deepEqual(said(host), ["npm: api ended with exit code 1, and nothing listens at ports 3000, 3001."]);
});

test("where nothing is missing, or all of it is on its way, the command says so", async (t) => {
  const host = await openProject(t, { ports: { 3000: "" }, tasks, pick: choose("npm: dev") });
  await startExpected(host, serverOf(host.root, 3000));
  assert.deepEqual(said(host), ["Nothing is missing. Somebody listens at every port that is expected here."]);
  await host.look(3);
  await host.look(3);
  await host.start();
  await startExpected(host);
  assert.equal(said(host).at(-1), "Everything that is missing has been started already.");
  assert.equal(host.picks.length, 1);
});

test("a project that expects nothing is led to the suggestions, and a closed harbour to its door", async (t) => {
  const host = await openProject(t, { ports: {}, answer: (_, button) => button, files: { "package.json": '{"scripts":{"dev":"vite --port 3000"}}' } });
  await host.command("harbour.startExpected");
  await settle();
  assert.deepEqual([said(host)[0], host.offers[0]], ["No port is expected here yet.", ["Suggest Expected Ports"]]);
  assert.equal(host.picks[0].options.title, "Suggest expected ports");

  const closed = await openProject(t, { ports: { 3000: "" }, tasks, answer: (_, button) => button });
  closed.command("harbour.close");
  await closed.command("harbour.startExpected");
  assert.deepEqual([said(closed), closed.offers], [["The harbour is closed, so nobody looks at the ports."], [["Open Harbour"]]]);
  assert.deepEqual([closed.picks, closed.desk.started], [[], []]);
  assert.equal(closed.view.messages.findLast(({ type }) => type === "controls").closed, false, "it is open again");
  const folderless = await openProject(t, { ports: {}, folders: [], folderSettings: {} });
  await folderless.command("harbour.startExpected");
  assert.match(said(folderless)[0], /^Open a folder first/);
});

test("the page has the same command", async (t) => {
  const host = await openProject(t, { ports: { 3000: "" }, tasks, pick: () => host.command("harbour.leaveList") });
  await host.send({ type: "startMissing" });
  await host.look(1);
  assert.equal(host.picks[0].options.title, "Start expected servers");
  assert.deepEqual(host.view.shown, { preserveFocus: undefined }, "the keyboard goes back to the page when Escape closes the list");
});

test("the command can be found in the palette", async (t) => {
  const { commands } = JSON.parse(fs.readFileSync("package.json", "utf8")).contributes;
  const { title, category } = commands.find(({ command }) => command === "harbour.startExpected");
  assert.deepEqual([title, category], ["Start Expected Servers…", "Port Harbour"]);
  assert.ok((await openProject(t)).commandNames().includes("harbour.startExpected"));
});
