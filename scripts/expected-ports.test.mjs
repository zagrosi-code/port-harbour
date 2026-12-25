// Who is at a port that a project expects: its own server, nobody, somebody unknown or surely somebody else.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { BLOG, SHOP, folder, loadModule, openShop, serverOf, until } from "./expected.mjs";
import { container, dockerWith, flush, listener, listenerAt, printed } from "./extension-host.mjs";

/** What becomes of port 3000 or, with a container in it, of 8080, while these rows are there. */
async function stateOf(t, rows, options) {
  const [line] = await openShop(t, { [rows[0]?.port ?? 3000]: "" }, options).see(...rows);
  return line.split(" ").at(-1);
}

const database = (extra) => listenerAt(5432, { process: "postgres", framework: "PostgreSQL", ...extra });
const engine = (extra) => listenerAt(8080, { process: "com.docker.backend", container_engine: "docker", ...extra });

/** A window whose Docker lists a container that Compose has started from this folder. */
const withContainer = (folder) => ({
  settings: { docker: true, dockerIntervalMs: 5 }, docker: dockerWith([container({ folder })])
});

/** Shows the container for so long that Docker has been asked again since it came, and gives the lines. */
async function seeContainer(host) {
  await host.see(engine());
  host.uptime += 5;
  const { length } = host.dockerRuns;
  await until(() => host.dockerRuns.length > length + 5);
  return host.see(engine());
}

/** Closes the view, opens it again after this long, and gives the lines from before the first look. */
function reopenAfter(host, seconds) {
  host.view.dispose();
  host.now += seconds * 1000;
  host.uptime += seconds;
  host.show();
  return host.lines();
}

test("nobody, the project's own server and then nobody again", async (t) => {
  const host = openShop(t, { 3000: "Web app" });
  assert.deepEqual(await host.see(listenerAt(4000)), ["3000 Web app missing"]);
  assert.deepEqual(await host.see(serverOf(SHOP, 3000)), ["3000 Web app up"]);
  assert.deepEqual(host.expected()[0].now, {
    is: "up", by: { project: "shop", program: "Vite" },
    row: { proto: "TCP", ipv6: false, local: "127.0.0.1:3000", remote: "*:*", pid: 3000, process: "node", user: "dev" }
  });
  host.publish();
  assert.deepEqual(host.lines(), ["3000 Web app up"], "one frame can miss a server");
  host.publish();
  assert.deepEqual(host.lines(), ["3000 Web app missing"]);
  assert.deepEqual(host.notices.filter(([, text]) => !text.startsWith("No leftover servers")), [], "nobody is told about it");
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour");
});

test("a server of another project has taken the port, and the message names it", async (t) => {
  const host = openShop(t, { 3000: "Web app" });
  assert.deepEqual(await host.see(serverOf(BLOG, 3000)), ["3000 Web app taken"]);
  assert.deepEqual(host.expected()[0].now.by, { project: "blog", program: "Vite" });
  assert.deepEqual(await host.see(serverOf(SHOP, 3000, { pid: 7 })), ["3000 Web app up"]);
});

test("nobody is called a thief before the folders have been looked up", async (t) => {
  const host = openShop(t, { 3000: "Web app" });
  host.publish(serverOf(BLOG, 3000));
  assert.deepEqual(host.lines(), ["3000 Web app unclear"]);
  const { length } = host.messages();
  await until(() => host.messages().length > length);
  assert.deepEqual(host.lines(), ["3000 Web app taken"], "is told as soon as it is known, without another frame");
});

test("whose a server is goes by the same rule as for leftovers", async (t) => {
  const repository = folder("work", "tool", ".git");
  const tool = path.dirname(repository);
  const own = folder("work", "tool", ".git", "worktrees", "fix");
  fs.writeFileSync(path.join(own, "commondir"), "../..\n");
  const worktree = folder("work", "tool-fix");
  fs.writeFileSync(path.join(worktree, ".git"), `gitdir: ${own}\n`);
  const linked = folder("work", "linked");
  fs.symlinkSync(BLOG, path.join(linked, "blog"));
  const alias = path.join(folder("work"), "alias");
  fs.symlinkSync(SHOP, alias);

  for (const [open, root, state] of [
    [SHOP, folder("work", "shop", "apps", "api"), "up"], [folder("work", "shop", "apps", "api"), SHOP, "up"],
    [alias, SHOP, "up"], [linked, BLOG, "up"],
    [worktree, tool, "up"], [tool, worktree, "up"], [SHOP, tool, "taken"],
    [SHOP, folder("work", "shop-old"), "taken"], [SHOP, folder("home", ".vscode", "extensions", "helper"), "taken"],
    [SHOP, path.join(SHOP, "..", "gone"), "unclear"]
  ]) {
    const options = { folders: [open], folderSettings: { [open]: { expectedPorts: { 3000: "" } } } };
    assert.equal(await stateOf(t, [serverOf(root, 3000)], options), state, `${root} seen from ${open}`);
  }
  const remote = { scheme: "vscode-vfs", fsPath: SHOP, toString: () => "vscode-vfs://github/shop" };
  assert.equal(await stateOf(t, [serverOf(BLOG, 3000)], { folders: [remote] }), "unclear", "a folder elsewhere cannot be compared");
});

test("nobody can tell whether a program without a project is meant", async (t) => {
  for (const row of [
    database(), listenerAt(3000), listenerAt(3000, { pid: null, process: "?" }), engine(),
    listenerAt(5433, { process: "ssh", forward: { kind: "ssh", target_port: 5432 } }),
    listenerAt(5433, { process: "socat", project_root: BLOG, project: "blog", relay: { kind: "socat", target_port: 5432 } })
  ]) {
    assert.equal(await stateOf(t, [row]), "unclear", JSON.stringify(row));
  }
  const own = listenerAt(5433, { process: "kubectl", project_root: SHOP, project: "shop", forward: { kind: "kubectl" } });
  assert.equal(await stateOf(t, [own]), "up", "a forward that the project itself has opened");
});

test("AirPlay of macOS is nobody's server, and it is in the way", async (t) => {
  const host = openShop(t, { 5000: "API" });
  const airplay = listenerAt(5000, { local: "*:5000", process: "ControlCenter" });
  assert.deepEqual(await host.see(airplay), ["5000 API taken"]);
  assert.deepEqual(host.expected()[0].now.by, { program: "ControlCenter" });
});

test("a container belongs to the folder that Compose ran in", async (t) => {
  for (const [folder, state] of [[SHOP, "up"], [path.join(SHOP, "deploy"), "unclear"], [BLOG, "taken"], ["", "unclear"], ["shop", "unclear"],
    ["//evil.example/share", "unclear"], ["\\\\evil.example\\share", "unclear"]]) {
    const host = openShop(t, { 8080: "Web" }, withContainer(folder));
    assert.deepEqual(await seeContainer(host), [`8080 Web ${state}`], folder);
    if (state === "taken") assert.deepEqual(host.expected()[0].now.by, { project: "shop", container: "shop-web-1" });
  }
});

test("no label of a container has this computer look for a folder on another one", async () => {
  const { parseContainers } = await loadModule("src/dockerOutput.ts");
  const folderOf = (folder) => parseContainers(printed([container({ folder })]))[0].folder;
  for (const here of ["/", "/home/dev/shop", "/home/dev/.config/my.shop..", "/net.work/shop", "C:\\work\\shop", "d:/work/.shop"]) {
    assert.equal(folderOf(here), here);
  }
  for (const elsewhere of [
    "//evil.example/share", "\\\\evil.example\\share", "/\\evil.example\\share", "\\/evil.example/share", "C:\\\\evil.example\\share",
    "/net/evil.example/x", "/NET/evil.example/x", "/./net/evil.example/x", "/usr/../net/evil.example/x", "/proc/self/root/net/evil.example/x",
    "/usr/..", "C:\\..\\x", "shop", "../shop", 5
  ]) assert.equal(folderOf(elsewhere), undefined, String(elsewhere));
});

test("as long as Docker has not told whose a container is, nobody can tell", async (t) => {
  const { settings, docker } = withContainer(BLOG);
  assert.deepEqual(await openShop(t, { 8080: "Web" }, { docker }).see(engine()), ["8080 Web unclear"], "Docker is turned off");
  let answers = false;
  const host = openShop(t, { 8080: "Web" }, {
    settings, docker: (args) => { if (!answers) throw new Error("no answer"); return docker(args); }
  });
  assert.deepEqual(await seeContainer(host), ["8080 Web unclear"]);
  answers = true;
  assert.deepEqual(await seeContainer(host), ["8080 Web taken"]);
});

test("where several servers share a port, the project's own counts first and a claim last", async (t) => {
  const own = serverOf(SHOP, 3000);
  const other = serverOf(BLOG, 3000, { pid: 8, local: "[::1]:3000", ipv6: true });
  const unknown = listenerAt(3000, { pid: 9, process: "java", local: "192.0.2.4:3000" });
  assert.equal(await stateOf(t, [other, unknown, own]), "up");
  assert.equal(await stateOf(t, [other, unknown]), "unclear");
  assert.equal(await stateOf(t, [other]), "taken");
  const host = openShop(t, { 3000: "" });
  await host.see(other, unknown);
  assert.deepEqual(host.expected()[0].now.by, { program: "java" });
});

test("only a TCP listener is at a port", async (t) => {
  for (const extra of [{ proto: "UDP", state: "OPEN" }, { state: "ESTABLISHED" }]) {
    const host = openShop(t, { 3000: "" });
    assert.deepEqual(await host.see(listener({ clients: undefined, ...extra })), ["3000 missing"], JSON.stringify(extra));
  }
});

test("each folder judges for itself, and any of them will do for the whole window", async (t) => {
  const settings = { expectedPorts: { 4000: "API" } };
  const host = openShop(t, { 3000: "Shop" }, {
    settings, folders: [SHOP, BLOG], folderSettings: { [BLOG]: { expectedPorts: { 3000: "Blog" } } }
  });
  assert.deepEqual(await host.see(serverOf(BLOG, 3000), serverOf(BLOG, 4000)), ["3000 Blog blog up", "3000 Shop shop taken", "4000 API up"]);
  host.publish();
  assert.deepEqual(await host.see(serverOf(folder("work", "third"), 4000)), ["3000 Blog blog missing", "3000 Shop shop missing", "4000 API taken"]);
});

test("while the scanner does not run nobody can tell", async (t) => {
  const host = openShop(t, { 3000: "Web app" });
  await host.see(serverOf(SHOP, 3000));
  host.children.at(-1).emit("close", 1, null);
  assert.deepEqual(host.expected(), [{ port: 3000, label: "Web app" }]);
  host.view.webview.send({ type: "restartScanner" });
  host.publish();
  host.publish();
  assert.deepEqual(host.lines(), ["3000 Web app missing"]);
});

test("after a time in which nobody looked, nothing from before it is claimed", async (t) => {
  const host = openShop(t, { 3000: "Web app", 4000: "API" });
  const [own, other] = [serverOf(SHOP, 3000), serverOf(BLOG, 4000)];
  await host.see(own, other);
  assert.deepEqual(reopenAfter(host, 5), ["3000 Web app up", "4000 API taken"]);
  host.publish(own, other);
  assert.deepEqual(reopenAfter(host, 7200), ["3000 Web app", "4000 API"]);
  host.publish(other);
  assert.deepEqual(host.lines(), ["3000 Web app missing", "4000 API taken"], "what the first look misses has gone at some time");
});

test("whom nobody could tell for a while may be another by now, though somebody listens there all the time", async (t) => {
  const { settings, docker } = withContainer(SHOP);
  let answers = true;
  const host = openShop(t, { 3000: "Web app", 8080: "Web" }, {
    settings, docker: (args) => { if (!answers) throw new Error("no answer"); return docker(args); }
  });
  const known = async () => {
    answers = true;
    await seeContainer(host);
    assert.deepEqual(await host.see(engine(), serverOf(SHOP, 3000)), ["3000 Web app up", "8080 Web up"]);
    answers = false;
  };
  // Linux cannot always read whose socket it is.
  const unread = listenerAt(3000, { pid: null, process: "?" });

  await known();
  reopenAfter(host, 7200);
  host.publish(engine(), unread);
  assert.deepEqual(host.lines(), ["3000 Web app unclear", "8080 Web unclear"]);
  assert.deepEqual(host.expected().map(({ now }) => now.by), [{}, {}], "and nobody is named");

  await known();
  await until(() => {
    host.publish(engine(), serverOf(SHOP, 3000));
    return host.view.messages.findLast(({ type }) => type === "docker_snapshot").data.available === false;
  });
  const states = Array.from({ length: 20 }, () => {
    host.now += 1000;
    host.uptime += 1;
    host.publish(engine(), serverOf(SHOP, 3000));
    return host.lines()[1];
  });
  assert.deepEqual([...new Set(states)], ["8080 Web up", "8080 Web unclear"], "Docker can be slow, but not for that long");
  assert.equal(host.lines()[0], "3000 Web app up");
});

test("without a view nothing runs for an expected port", async (t) => {
  const host = openShop(t, { 3000: "Web app" }, { isShown: false });
  await flush();
  assert.deepEqual([host.children.length, host.tried], [0, []]);
  host.show();
  assert.equal(host.children.length, 1);
  host.view.dispose();
  assert.equal(host.children[0].signal, "SIGTERM");
});
