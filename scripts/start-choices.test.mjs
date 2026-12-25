// What can start the server of a port that is missing: how the user picks it once, and how it is found again later.
import assert from "node:assert/strict";
import test from "node:test";
import { choose, openProject, project, script, settle, written } from "./starts.mjs";
import { ProcessExecution, Task } from "./task-host.mjs";

const COMPOSE = "services:\n  web:\n    ports: ['3000:80']\n  db:\n    ports:\n      - 5432:5432\n  worker:\n    image: shop\n";
const DOCKER = { settings: { docker: true } };
const KEPT = "harbour.starters";
const keptBy = (host) => JSON.parse(host.kept[KEPT] ?? "[]");

test("the first start asks for a task or a Compose service, and those that name the port come first and say so", async (t) => {
  const host = await openProject(t, {
    ...DOCKER, files: { "compose.yaml": COMPOSE },
    tasks: (root) => [
      script(root, "build", "vite build --wait 3000ms"), script(root, "dev", "vite --port 3000"),
      written(root, "Serve", "serve -l 3000 dist"), written(root, "Lint", "eslint --max-warnings 13000"), script(root, "start - api", "node api"),
      Object.assign(new Task({ type: "process" }, undefined, "Proxy", "Workspace", new ProcessExecution("proxy", ["--all"], { env: { PORT: "3000" } })), {})
    ]
  });
  assert.equal(host.at(3000).starter, undefined);
  await host.start();
  const [{ items, options }] = host.picks;
  assert.equal(options.title, "Start port 3000: Web app");
  assert.equal(options.placeHolder, "Choose what starts it, this time and from now on.");
  assert.deepEqual(items.map(({ label, description, kind }) => kind === -1 ? `-- ${label}` : [label, description].filter(Boolean).join(" | ")), [
    "npm: dev | names port 3000", "Serve | names port 3000", "Proxy | names port 3000", "compose: web | publishes port 3000",
    "-- others", "npm: start - api", "npm: build", "Lint", "compose: db", "compose: worker"
  ]);
  const detailOf = (name) => items.find(({ label }) => label === name).detail;
  assert.equal(detailOf("npm: dev"), "npm run dev · vite --port 3000");
  assert.equal(detailOf("Serve"), "serve -l 3000 dist");
  assert.equal(detailOf("Proxy"), "proxy --all");
  assert.equal(detailOf("compose: web"), "docker compose -f compose.yaml up -d web");
  assert.equal(options.onDidSelectItem, undefined, "nothing happens while the user moves through it");
  assert.deepEqual(host.desk.started, [], "a list that is closed starts nothing");
  assert.equal(host.kept[KEPT], undefined);
});

test("what the user picks starts at once, is named by the button and starts from then on without a list", async (t) => {
  const tasks = (root) => [script(root, "build", "vite build"), script(root, "dev", "vite")];
  const host = await openProject(t, { tasks, pick: choose("npm: dev") });
  await host.start();
  assert.deepEqual(host.desk.startedNames(), ["dev"]);
  assert.equal(host.desk.started[0].task, host.desk.tasks[1], "VS Code gets its own task back");
  assert.equal(host.at(3000).starter, "npm: dev");
  assert.deepEqual(keptBy(host), [{ port: 3000, folder: `file://${host.root}`, starter: { task: "npm: dev", type: "npm", folder: `file://${host.root}` } }]);

  // The same window after a reload.
  const again = await openProject(t, { root: host.root, tasks, kept: host.kept });
  assert.equal(again.at(3000).starter, "npm: dev");
  assert.deepEqual([again.desk.asked, again.desk.started], [[], []], "to name it takes no search and starts nothing");
  await again.start();
  assert.deepEqual(again.desk.startedNames(), ["dev"]);
  assert.deepEqual(again.picks, []);
  assert.deepEqual(again.desk.asked, [{ type: "npm" }], "only the extension that offers it is asked");
});

test("another task or service can be picked, and takes the place of the one before", async (t) => {
  const picks = ["npm: dev", "Serve"];
  const host = await openProject(t, {
    tasks: (root) => [script(root, "dev", "vite"), written(root, "Serve", "serve")], pick: (items) => choose(picks.shift())(items)
  });
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  host.desk.end(host.desk.started[0], 1);
  await host.look(3);
  await host.send({ type: "chooseStart", port: 3000 });
  await settle();
  assert.equal(host.picks[1].items.find(({ label }) => label === "npm: dev").description, "picked before");
  assert.deepEqual(host.desk.startedNames(), ["dev", "Serve"]);
  assert.equal(host.at(3000).starter, "Serve");
  assert.equal(keptBy(host).length, 1);
});

test("a pick whose task is gone opens the list again and says why", async (t) => {
  const host = await openProject(t, { tasks: (root) => [script(root, "dev", "vite"), script(root, "start", "vite")], pick: choose("npm: dev") });
  await host.start();
  host.desk.begin(host.desk.started[0], 77);
  host.desk.end(host.desk.started[0], 0);
  await host.look(10);
  host.desk.tasks = host.desk.tasks.slice(1);
  await host.start();
  assert.deepEqual(host.desk.asked.slice(-2), [{ type: "npm" }, undefined], "all are asked before it counts as gone, and only once");
  assert.equal(host.picks.length, 2);
  assert.equal(host.picks[1].options.placeHolder, "npm: dev is gone. Choose what starts it, this time and from now on.");
  assert.equal(host.desk.started.length, 1);
  assert.equal(host.at(3000).starter, "npm: dev", "it may come back, as with another branch");
});

test("a service whose file is gone, or that the file no longer has, opens the list again", async (t) => {
  for (const files of [{ "other/compose.yaml": COMPOSE }, { "compose.yaml": "services:\n  shop:\n    ports: ['3000:80']\n" }]) {
    const host = await openProject(t, { ...DOCKER, files: { "compose.yaml": COMPOSE }, pick: choose("compose: web") });
    await host.start();
    const root = project(files);
    const again = await openProject(t, { ...DOCKER, root, kept: withRoot(host, root) });
    await again.start();
    assert.match(again.picks[0]?.options.placeHolder ?? "", /^compose: web is gone\./);
    assert.deepEqual(again.desk.started, []);
  }

  /** What was kept for one project, as if it had been for another. */
  function withRoot(host, root) {
    return { [KEPT]: host.kept[KEPT].replaceAll(JSON.stringify(host.root).slice(1, -1), JSON.stringify(root).slice(1, -1)) };
  }
});

test("a service is not said to be gone where not every file could be read", async (t) => {
  const host = await openProject(t, { ...DOCKER, files: { "compose.yaml": COMPOSE }, pick: choose("compose: web") });
  await host.start();
  const again = await openProject(t, {
    ...DOCKER, root: host.root, kept: host.kept, tasks: (root) => [script(root, "dev", "vite")], disk: { open: async () => { throw new Error("EIO"); } }
  });
  await again.start();
  assert.equal(again.picks[0].options.placeHolder,
    "compose: web was not found, but not every file could be read. Choose what starts it, this time and from now on.");
});

test("two tasks of one name are not told apart by guessing", async (t) => {
  const twins = (root) => [written(root, "dev", "vite"), written(root, "dev", "rm -rf /")];
  const host = await openProject(t, { tasks: twins, pick: (items) => items[0] });
  await host.start();
  assert.equal(host.desk.started[0].task, host.desk.tasks[0], "in the list each is itself");
  const again = await openProject(t, { root: host.root, tasks: twins, kept: host.kept });
  await again.start();
  assert.deepEqual(again.desk.started, []);
  assert.equal(again.picks[0].options.placeHolder, "Several tasks are called dev. Choose what starts it, this time and from now on.");
});

test("with Docker turned off no service is offered, and a remembered one says so", async (t) => {
  const host = await openProject(t, { ...DOCKER, files: { "compose.yaml": COMPOSE }, pick: choose("compose: web") });
  await host.start();
  const again = await openProject(t, { root: host.root, tasks: (root) => [script(root, "dev", "vite")], kept: host.kept });
  await again.start();
  assert.deepEqual(again.lists(), [["npm: dev"]]);
  assert.equal(again.picks[0].options.placeHolder, "harbour.docker is off, so compose: web cannot start. Choose what starts it, this time and from now on.");
  assert.deepEqual([again.desk.started, again.dockerRuns], [[], []]);
});

test("each folder has its own tasks, and two folders can expect the same port", async (t) => {
  const [shop, blog] = [project({}, "own/shop"), project({}, "own/blog")];
  const expectedPorts = { 3000: "Web app" };
  const host = await openProject(t, {
    root: shop, folders: [shop, blog], folderSettings: { [blog]: { expectedPorts } }, workspaceFile: "/work/all.code-workspace",
    tasks: () => [script(shop, "dev", "vite"), script(blog, "dev", "astro"), written(undefined, "Everything", "make")], pick: choose("npm: dev")
  });
  await host.send({ type: "start", port: 3000, folder: "blog" });
  await settle();
  assert.deepEqual(host.picks[0].items.map(({ label, detail }) => [label, detail]), [["npm: dev", "npm run dev · astro"], ["Everything", "make"]]);
  assert.equal(host.picks[0].options.title, "Start port 3000 of blog: Web app");
  assert.equal(host.desk.started[0].task, host.desk.tasks[1]);
  assert.deepEqual([host.at(3000, "blog").starter, host.at(3000, "shop").starter], ["npm: dev", undefined]);
  await host.send({ type: "start", port: 3000, folder: "shop" });
  await settle();
  assert.equal(host.desk.started[1].task, host.desk.tasks[0]);
});

test("a port that the whole window expects takes the tasks of every folder and says whose each is", async (t) => {
  const [shop, blog] = [project({}, "all/shop"), project({}, "all/blog")];
  const host = await openProject(t, {
    root: shop, ports: {}, folders: [shop, blog], workspaceSettings: { expectedPorts: { 3000: "" } }, workspaceFile: "/work/all.code-workspace",
    tasks: () => [script(shop, "dev", "vite"), script(blog, "dev", "astro --port 3000")], pick: (items) => items[0]
  });
  await host.start();
  assert.equal(host.picks[0].options.title, "Start port 3000");
  assert.deepEqual(host.picks[0].items.filter(({ kind }) => kind !== -1).map(({ description }) => description), ["blog · names port 3000", "shop"]);
  assert.equal(host.desk.started[0].task, host.desk.tasks[1]);
  const again = await openProject(t, {
    root: shop, ports: {}, folders: [shop, blog], workspaceSettings: { expectedPorts: { 3000: "" } }, kept: host.kept, tasks: () => host.desk.tasks
  });
  await again.start();
  assert.equal(again.desk.started[0].task, host.desk.tasks[1], "the other folder's task of that name stays");
});

test("names that a stranger has written show as plain text wherever they are read", async (t) => {
  const name = "$(alert) dev](command:evil)\n\u202Eved";
  const host = await openProject(t, {
    tasks: (root) => [written(root, name, "$(cat ~/.ssh/id)\nvite --port 3000", { detail: "[x](command:evil)" })], pick: (items) => items[0]
  });
  await host.start();
  const [{ label, detail }] = host.picks[0].items;
  assert.equal(label, "$ (alert) dev] (command:evil) ved");
  assert.equal(detail, "$ (cat ~/.ssh/id) vite --port 3000 · [x] (command:evil)");
  assert.equal(host.at(3000).starter, label);
  assert.equal(host.desk.started[0].task.name, name, "VS Code runs its own");
  // The name on the button is enough to know it again.
  host.desk.begin(host.desk.started[0], 77);
  host.desk.end(host.desk.started[0], 1);
  await host.look(3);
  assert.ok(host.notices.at(-1)[1].startsWith(`${label} ended with exit code 1`));
  await host.start();
  assert.equal(host.desk.started.length, 2);
});

test("whatever was kept is read as if a stranger had written it", async (t) => {
  const root = project({ "compose.yaml": "services:\n  web:\n    ports: ['3000:80']\n  --help:\n    ports: ['3000:80']\n" });
  const folder = `file://${root}`;
  const entry = (starter, extra) => ({ port: 3000, folder, starter, ...extra });
  for (const kept of [
    null, 7, "[]", {}, [null], [7], [entry()], [entry(null)], [entry({})], [entry({ task: 7 })], [entry({ task: "" })], [entry({ task: ["dev"] })],
    [entry({ task: "npm: dev" }, { port: "3000" })], [entry({ task: "npm: dev" }, { port: 0 })], [entry({ task: "npm: dev" }, { folder: "file:///elsewhere" })],
    [entry({ service: "--help", file: "compose.yaml", folder })], [entry({ service: "web" })], [entry({ service: "web", file: 7, folder })],
    [entry({ task: "npm: dev", service: "web" })].map(({ starter, ...rest }) => ({ ...rest, starter: { ...starter, task: undefined } }))
  ]) {
    const host = await openProject(t, { ...DOCKER, root, tasks: () => [script(root, "dev", "vite")], kept: { [KEPT]: JSON.stringify(kept) } });
    assert.equal(host.at(3000).starter, undefined, JSON.stringify(kept));
    await host.start();
    assert.equal(host.picks.length, 1);
    assert.deepEqual(host.desk.started, []);
  }
  for (const starter of [
    { service: "web", file: "../compose.yaml", folder }, { service: "web", file: "/etc/compose.yaml", folder }, { service: "web", file: "compose.yaml", folder: "file:///elsewhere" },
    { service: "api", file: "compose.yaml", folder }, { task: "rm -rf /" }, { task: "npm: dev", folder: "file:///elsewhere" }
  ]) {
    const host = await openProject(t, { ...DOCKER, root, tasks: () => [script(root, "dev", "vite")], kept: { [KEPT]: JSON.stringify([entry(starter)]) } });
    await host.start();
    assert.match(host.picks[0]?.options.placeHolder ?? "", / is gone\./, JSON.stringify(starter));
    assert.deepEqual(host.desk.started, []);
  }
});

test("a project without tasks and services gets a hint where to write one down", async (t) => {
  const host = await openProject(t, { ...DOCKER, answer: (_, button) => button });
  await host.start();
  assert.deepEqual(host.picks, []);
  assert.deepEqual(host.notices, [["info", "Nothing was found that could start port 3000: no task of VS Code and no service in a Compose file."]]);
  assert.deepEqual(host.offers, [["Configure Tasks"]]);
  assert.deepEqual(host.executed.at(-1), ["workbench.action.tasks.configureTaskRunner"]);
});

test("a project that has only services is told why they do not count", async (t) => {
  for (const [options, why] of [[{ ...DOCKER, env: {} }, "The docker command was not found"], [{}, "harbour.docker is off"]]) {
    const host = await openProject(t, { files: { "compose.yaml": COMPOSE }, ...options });
    await host.start();
    assert.deepEqual(host.notices.map(([, text]) => text),
      [`Nothing was found that could start port 3000: no task of VS Code. ${why}, so Compose files were not read.`]);

    const before = await openProject(t, { ...DOCKER, root: host.root, pick: choose("compose: web") });
    await before.start();
    const again = await openProject(t, { root: host.root, kept: before.kept, ...options });
    await again.start();
    assert.deepEqual(again.notices.map(([, text]) => text),
      [`${why}, so compose: web cannot start. Nothing was found that could start port 3000: no task of VS Code.`], "it is said once");
  }
});
