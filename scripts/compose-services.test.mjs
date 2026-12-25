// The services of Compose files, which a stranger may have written, and the one command that starts them.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { folder, loadModule } from "./expected.mjs";
import { choose, openProject, project, PROGRAM, script } from "./starts.mjs";

const DOCKER = { settings: { docker: true } };
const web = (extra = "") => `services:\n  web:\n    image: shop\n    ports: ['3000:80']\n${extra}`;

/** The services of a Compose file, each with its ports. */
async function inCompose(...lines) {
  const { servicesInCompose } = await loadModule("src/composeFile.ts");
  return servicesInCompose(lines.join("\n")).map(({ name, ports }) => [name, ...ports].join(" "));
}

/** What is offered for port 3000 in a project with these files. */
async function offered(t, files, options) {
  const host = await openProject(t, { ...DOCKER, files, ...options });
  await host.start();
  return host.lists().flat();
}

test("every service of a Compose file is known, with and without ports", async () => {
  assert.deepEqual(await inCompose(
    "name: shop", "services:", "  web:", "    build: .", "    ports:", "      - 3000:80", "      - published: 3001", "        target: 81",
    "  worker:", "    image: shop", "  'db':", "    ports: ['5432:5432']", "  cache: {image: redis}", "  idle:", "volumes:", "  data:", "networks:", "  front:"
  ), ["web 3000 3001", "worker", "db 5432", "cache", "idle"]);
  for (const lines of [[""], ["services:"], ["services: {}"], ["web:", "  ports: ['3000:80']"], ["- services:", "    web:"]]) assert.deepEqual(await inCompose(...lines), []);
});

test("a service is started by docker alone, in fixed words and with the whole path of its file", async (t) => {
  const host = await openProject(t, {
    ...DOCKER, files: { "infra/dev stack/compose.yaml": web() }, pick: choose("compose: web")
  });
  await host.start();
  assert.equal(host.picks[0].items[0].detail, "docker compose -f infra/dev stack/compose.yaml up -d web");
  const [{ task }] = host.desk.started;
  assert.equal(task.execution.process, PROGRAM);
  assert.deepEqual(task.execution.args, ["compose", "-f", path.join(host.root, "infra", "dev stack", "compose.yaml"), "up", "-d", "web"]);
  // In the file, ${PWD} is where its task runs. That has to be the folder that Compose goes by, and never a wider one.
  assert.deepEqual(task.execution.options, { cwd: path.join(host.root, "infra", "dev stack") });
  assert.equal(task.scope.uri.fsPath, host.root);
  assert.deepEqual([task.source, task.name], ["compose", "web"]);
  assert.deepEqual(host.dockerRuns.filter(([command]) => command === "compose"), [], "Port Harbour runs none of it by itself");
});

test("docker is the one on the PATH, and no project can bring its own", async (t) => {
  const root = project({ "compose.yaml": web(), docker: "", "bin/docker": "", "folder/docker/readme": "", "locked/docker": "" });
  for (const own of ["docker", "bin/docker"]) fs.chmodSync(path.join(root, own), 0o755);
  const start = async (...folders) => {
    const env = folders.length ? { PATH: folders.join(path.delimiter) } : {};
    const host = await openProject(t, { ...DOCKER, root, env, pick: choose("compose: web") });
    await host.start();
    return { ...host, program: host.desk.started[0]?.task.execution.process };
  };
  const programs = path.dirname(PROGRAM);
  const before = process.cwd();
  // From here such an entry leads to the docker of the project.
  process.chdir(root);
  try {
    for (const folders of [[], [""], ["."], ["", ".", "bin"]]) {
      const { program, picks } = await start(...folders);
      assert.deepEqual([program, picks], [undefined, []], folders.join());
    }
  } finally {
    process.chdir(before);
  }
  // Neither a folder of that name is the program nor a file that nobody may run, which Windows does not know.
  const others = ["folder", ...(process.platform === "win32" ? [] : ["locked"])].map((name) => path.join(root, name));
  assert.equal((await start("", ...others, programs)).program, PROGRAM);

  const { kept } = await start(programs);
  const again = await openProject(t, { ...DOCKER, root, env: {}, kept, tasks: () => [script(root, "dev", "vite")] });
  await again.start();
  assert.equal(again.picks[0].options.placeHolder, "The docker command was not found, so compose: web cannot start. Choose what starts it, this time and from now on.");
  assert.deepEqual([again.lists(), again.desk.started], [[["npm: dev"]], []]);
});

test("two services never count as one task for VS Code", async (t) => {
  const definitions = [];
  for (const [file, service] of [["compose.yaml", "web"], ["compose.yaml", "api"], ["b/compose.yaml", "web"]]) {
    const text = "services:\n  web:\n    ports: ['3000:80']\n  api:\n    ports: ['3000:80']\n";
    const host = await openProject(t, {
      ...DOCKER, files: { "compose.yaml": text, "b/compose.yaml": text },
      pick: (items) => items.find(({ detail }) => detail === `docker compose -f ${file} up -d ${service}`)
    });
    await host.start();
    definitions.push(JSON.stringify(host.desk.started[0].task.definition).replaceAll(JSON.stringify(host.root).slice(1, -1), ""));
  }
  assert.equal(new Set(definitions).size, 3);
});

test("the override beside the usual file goes with it, as Compose has it, and so do its ports", async (t) => {
  for (const [files, args] of [
    [["compose.yaml", "compose.override.yaml"], ["compose.yaml", "compose.override.yaml"]],
    [["docker-compose.yml", "docker-compose.override.yml"], ["docker-compose.yml", "docker-compose.override.yml"]],
    [["compose.yaml", "docker-compose.override.yml"], ["compose.yaml", "docker-compose.override.yml"]]
  ]) {
    const [base, override] = files;
    const host = await openProject(t, {
      ...DOCKER, files: { [base]: "services:\n  web:\n    image: shop\n", [override]: "services:\n  web:\n    ports: ['3000:80']\n  mail:\n    image: mail\n" },
      pick: choose("compose: web")
    });
    await host.start();
    assert.deepEqual(host.lists(), [["compose: web", "compose: mail"]], base);
    assert.equal(host.picks[0].items[0].description, "publishes port 3000");
    assert.equal(host.picks[0].items[0].detail, `docker compose -f ${args.join(" -f ")} up -d web`);
    assert.deepEqual(host.desk.started[0].task.execution.args, ["compose", ...args.flatMap((file) => ["-f", path.join(host.root, file)]), "up", "-d", "web"]);
  }
  // Another file stands for itself, and an override without its usual file, too.
  const files = { "compose.yaml": web(), "compose.prod.yaml": web(), "b/compose.override.yaml": web() };
  const host = await openProject(t, { ...DOCKER, files });
  await host.start();
  assert.deepEqual(host.picks[0].items.map(({ detail }) => detail).sort(), [
    "docker compose -f b/compose.override.yaml up -d web", "docker compose -f compose.prod.yaml up -d web", "docker compose -f compose.yaml up -d web"
  ]);
});

test("a name that Compose does not allow is no service", async (t) => {
  const names = ["--help", "-d", "a b", "web;ls", "$(id)", "../web", "web\\", "'", "ünï", "&x"];
  const text = `services:\n${names.map((name) => `  ${JSON.stringify(name)}:\n    ports: ['3000:80']\n`).join("")}  web_1.a-b:\n    ports: ['3000:80']\n`;
  assert.deepEqual(await offered(t, { "compose.yaml": text }), ["compose: web_1.a-b"]);
});

test("a path in which VS Code would replace something is left out", async (t) => {
  // Windows allows neither of the two in a name.
  const evil = process.platform === "win32" ? "${env}" : "${command:evil}";
  assert.deepEqual(await offered(t, { [`${evil}/compose.yaml`]: web(), "safe/compose.yaml": web("  api:\n") }), ["compose: web", "compose: api"]);
  const host = await openProject(t, { ...DOCKER, root: project({ "compose.yaml": web() }, evil) });
  await host.start();
  assert.deepEqual(host.picks, [], "neither is one of the folder itself");
});

test("only files that the search of the suggestions finds are read", async (t) => {
  const elsewhere = project({ "compose.yaml": web() });
  const root = project({ "node_modules/x/compose.yaml": web(), ".hidden/compose.yaml": web(), "compose.txt": web(), "a/b/c/d/e/compose.yaml": web(), "own/compose.yaml": web() });
  try {
    fs.symlinkSync(path.join(elsewhere, "compose.yaml"), path.join(root, "compose.yaml"));
    fs.symlinkSync(elsewhere, path.join(root, "linked"), "dir");
  } catch (err) {
    // Not everybody may do that on Windows.
    if (err.code !== "EPERM") throw err;
  }
  const host = await openProject(t, { ...DOCKER, root });
  await host.start();
  assert.deepEqual(host.picks[0].items.map(({ detail }) => detail), ["docker compose -f own/compose.yaml up -d web"]);
  // A folder that is on no disk of this computer has no files to read.
  const remote = { scheme: "vscode-vfs", fsPath: folder("far"), toString: () => "vscode-vfs://far" };
  fs.writeFileSync(path.join(remote.fsPath, "compose.yaml"), web());
  const far = await openProject(t, { ...DOCKER, root: remote.fsPath, folders: [remote], folderSettings: { [remote.fsPath]: { expectedPorts: { 3000: "" } } } });
  await far.start();
  assert.deepEqual(far.picks, []);
});
