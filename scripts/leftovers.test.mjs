import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { flush, frame, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 5, 16, 12);

const place = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "leftovers-")));
after(() => fs.rmSync(place, { recursive: true }));

/** Makes a folder of the test's own, and with it those that it lies in. */
function folder(...parts) {
  const at = path.join(place, ...parts);
  fs.mkdirSync(at, { recursive: true });
  return at;
}
const home = folder("home");
const here = folder("home", "work", "shop");
const elsewhere = folder("home", "work", "old-shop");

/** A server that was forgotten: a day old, without a client, and of a project that this window has not opened. */
const forgotten = (extra) => listenerAt(5190, {
  framework: "Vite", project: "old-shop", project_root: elsewhere, started_at: NOW - 24 * HOUR, ...extra
});

/** A window with a view, on a computer that has been up for a month. `see` publishes rows and tells which are marked. */
function open({ folders = [here], ...options } = {}) {
  const host = openHost({ folders, home, uptime: 30 * 24 * 3600, ...options });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.now = NOW;
  const marks = () => view.messages.at(-1).data.conns.map((row) => row.leftover ?? false);
  return Object.assign(host, {
    view, marks,
    async see(...rows) {
      host.publish(...rows);
      // It waits until every folder has been looked up. The frames after that find what it found.
      await host.command("harbour.tidyUp");
      host.publish(...rows);
      return marks();
    }
  });
}

/** Whether a window with these folders open calls the server of this project left over. */
const isLeft = async (folders, project_root, options) =>
  (await open({ folders, ...options }).see(forgotten({ project_root })))[0];

/** An idle server next to the forgotten one. */
const another = (extra) => forgotten({ pid: 125, port: 5191, local: "127.0.0.1:5191", ...extra });

/** Whether the server of a project is left over while one of another project has a client. */
const isLeftBeside = async (used, project_root) =>
  (await open().see(another({ project_root: used, clients: 1 }), forgotten({ project_root })))[1];

/** Lets the disk answer until something has happened. On a busy computer that can take a while. */
async function until(happened) {
  for (const end = Date.now() + 10_000; Date.now() < end; await flush()) if (happened()) return;
  assert.fail(`not within ten seconds: ${happened}`);
}

test("a forgotten development server is left over, and any one thing that speaks against it rules it out", async () => {
  const host = open();
  assert.deepEqual(await host.see(forgotten()), [true]);
  for (const extra of [{ framework: "Express" }, { local: "*:5190" }, { local: "[::1]:5190", ipv6: true }, { user: "DEV" }]) {
    assert.deepEqual(await host.see(forgotten({ pid: 7, ...extra })), [true], JSON.stringify(extra));
  }
  for (const extra of [
    { framework: undefined }, { framework: "Redis" }, { framework: "Elasticsearch" }, { framework: "Jupyter" },
    { framework: "nginx" }, { framework: "Ollama" }, { framework: "Something new" },
    { forward: { kind: "ssh" } }, { forward: { kind: "kubectl", target_port: 80 } }, { container_engine: "docker" },
    { pid: null }, { user: "root" }, { user: "?" }, { clients: undefined }, { clients: 1 },
    { project_root: undefined }, { project_root: path.join(place, "gone") },
    { started_at: undefined }, { started_at: NOW - 11 * HOUR }
  ]) {
    assert.deepEqual(await open().see(forgotten(extra)), [false], JSON.stringify(extra));
  }
});

test("a clock that jumped makes no server old", async () => {
  assert.deepEqual(await open().see(forgotten({ started_at: NOW + HOUR })), [false], "started in the future");
  assert.deepEqual(await open().see(forgotten({ started_at: NOW - 31 * 24 * HOUR })), [false], "older than the computer's run");
  assert.deepEqual(await open({ uptime: 24 * 3600 }).see(forgotten()), [true], "started with the computer");
});

test("a process is judged as a whole, because a signal ends all of it", async () => {
  const second = (extra) => forgotten({ port: 24678, local: "127.0.0.1:24678", ...extra });
  assert.deepEqual(await open().see(forgotten(), second()), [true, true]);
  for (const extra of [{ clients: 2 }, { clients: undefined }, { forward: { kind: "ssh" } }, { proto: "UDP", clients: undefined }]) {
    assert.deepEqual(await open().see(forgotten(), second(extra)), [false, false], JSON.stringify(extra));
  }
});

test("a client, or a count that may hide one, speaks for its whole project as long as the window is open", async () => {
  for (const clients of [1, undefined]) {
    const host = open();
    assert.deepEqual(await host.see(forgotten(), another()), [true, true]);
    assert.deepEqual(await host.see(forgotten({ clients }), another()), [false, false]);
    assert.deepEqual(await host.see(forgotten(), another()), [false, false]);
    await host.see();
    assert.deepEqual(await host.see(forgotten({ port: 5192, local: "127.0.0.1:5192" })), [false], "at another port");
    host.view.webview.send({ type: "restartScanner" });
    assert.deepEqual(await host.see(forgotten()), [false], "after a new start of the scanner");
    const project_root = folder("home", "work", "older-shop");
    assert.deepEqual(await host.see(forgotten({ pid: 126, project_root })), [true], "another project");
  }
  const host = open();
  await host.see(forgotten({ clients: 1, project_root: undefined }));
  assert.deepEqual(await host.see(forgotten()), [false], "before its project was found");
});

test("the parts of one project are used together, also where each has a root of its own", async () => {
  const mono = folder("home", "work", "mono");
  const [web, api] = ["web", "api"].map((name) => folder("home", "work", "mono", name));
  assert.equal(await isLeftBeside(web, mono), false, "a client in a folder of it");
  assert.equal(await isLeftBeside(mono, web), false, "a client in the folder around it");
  assert.equal(await isLeftBeside(web, api), true, "a client in the folder beside it");
  folder("home", "work", "mono", ".git");
  assert.equal(await isLeftBeside(web, api), false, "a client elsewhere in the same clone");
  assert.equal(await isLeftBeside(folder("home", "work"), mono), true, "a client in a folder around the clone");
  assert.equal(await isLeftBeside(path.join(place, "gone"), mono), true, "a client in a folder that is gone");
});

test("nothing is left over until it is known where a project with a client lies", async () => {
  const elder = folder("home", "work", "elder-shop");
  const host = open();
  assert.deepEqual(await host.see(forgotten()), [true]);
  host.publish(forgotten(), another({ clients: 1, project_root: elder }));
  assert.deepEqual(host.marks(), [false, false], "seen for the first time");
  assert.deepEqual(await host.see(forgotten(), another({ clients: 1, project_root: elder })), [true, false]);
  // Every project is looked up when its first server is seen, so a client that comes later changes nothing for the others.
  const later = { pid: 126, project_root: folder("home", "work", "later-shop") };
  assert.deepEqual(await host.see(forgotten(), another(later)), [true, true]);
  host.publish(forgotten(), another({ ...later, clients: 1 }));
  assert.deepEqual(host.marks(), [true, false], "seen before");
});

test("processes that share a socket are not left over, for only the one that answers has the clients", async () => {
  // A server that reloads itself keeps its socket open and lets a worker answer. macOS lists both, others one of them.
  const worker = { pid: 125, started_at: NOW - HOUR };
  const host = open();
  assert.deepEqual(await host.see(forgotten(), forgotten(worker)), [false, false]);
  assert.deepEqual(await host.see(forgotten()), [false], "between two workers");
  const v6 = forgotten({ pid: 126, local: "[::1]:5190", ipv6: true });
  assert.deepEqual(await open().see(forgotten(), v6), [true, true], "at two addresses");
});

test("a project that this window works on is not left over, whichever way it was reached", async () => {
  const app = folder("home", "work", "shop", "apps", "ui");
  const link = path.join(place, "link");
  fs.symlinkSync(here, link);
  assert.equal(await isLeft([here], here), false, "the same folder");
  assert.equal(await isLeft([here], app), false, "a server in a folder of it");
  assert.equal(await isLeft([app], here), false, "a server of the folder around it");
  assert.equal(await isLeft([elsewhere, here], app), false, "the second folder of the window");
  assert.equal(await isLeft([link], here), false, "opened through a link");
  assert.equal(await isLeft([here], link), false, "started through a link");
  assert.equal(await isLeft([path.parse(place).root], elsewhere), false, "everything is open");
  if (fs.existsSync(here.toUpperCase())) {
    assert.equal(await isLeft([here.toUpperCase()], here), false, "opened in capitals");
    assert.equal(await isLeft([here], here.toUpperCase()), false, "started in capitals");
  }
  assert.equal(await isLeft([here], folder("home", "work", "shop-2")), true, "a name that only begins the same");
});

test("a project that is linked into an open folder is worked on there", async () => {
  const all = folder("home", "work", "all");
  assert.equal(await isLeft([all], elsewhere), true);
  fs.symlinkSync(path.join(place, "gone"), path.join(all, "broken"));
  fs.symlinkSync(elsewhere, path.join(all, "linked"));
  assert.equal(await isLeft([all], elsewhere), false);
  assert.equal(await isLeft([all], here), true, "a link that leads nowhere does no harm");
});

test("the worktrees of one repository belong together", async () => {
  const main = folder("home", "work", "main");
  // An empty file, because Git for Windows cannot open what Node calls the null device there.
  const settings = path.join(place, "gitconfig");
  fs.writeFileSync(settings, "");
  const git = (...args) => execFileSync("git", args, {
    cwd: main, stdio: "pipe",
    env: { ...process.env, GIT_CONFIG_GLOBAL: settings, GIT_CONFIG_NOSYSTEM: "1", GIT_DIR: undefined, GIT_WORK_TREE: undefined }
  });
  git("init", "-q");
  git("-c", "user.name=dev", "-c", "user.email=dev@example.invalid", "commit", "-q", "--allow-empty", "-m", "first");
  const [one, two] = ["one", "two"].map((name) => path.join(folder("home", ".agents"), name));
  for (const tree of [one, two]) git("worktree", "add", "-q", "--detach", tree);
  assert.equal(await isLeft([main], one), false, "a server in a worktree of the open clone");
  assert.equal(await isLeft([one], main), false, "a server in the clone of an open worktree");
  assert.equal(await isLeft([folder("home", ".agents", "one", "apps")], two), false, "a server in the worktree beside it");
  assert.equal(await isLeftBeside(one, two), true, "a client in the worktree beside it, which is other work");
  assert.equal(await isLeft([here], one), true, "a worktree of a project that is not open, though in a hidden folder");

  for (const [text, why] of [["gitdir: nowhere\n", "whose worktree it is cannot be told"], ["x".repeat(5000), "that is no file of Git's"]]) {
    // Git hides its own on Windows, where a hidden file cannot be written over.
    fs.rmSync(path.join(two, ".git"));
    fs.writeFileSync(path.join(two, ".git"), text);
    assert.equal(await isLeft([here], two), false, why);
  }
});

test("nothing is left over where the window cannot tell what it works on", async () => {
  const remote = { scheme: "vscode-vfs", fsPath: elsewhere, toString: () => "vscode-vfs://github/shop" };
  const gone = path.join(place, "gone");
  for (const [folders, why] of [
    [null, "no folder"], [[], "a workspace without folders"], [[remote], "a folder that is not on this computer"],
    [[here, remote], "one of two that is not on this computer"], [[gone], "a folder that is gone"]
  ]) assert.equal(await isLeft(folders, elsewhere), false, why);
  assert.equal(await isLeft([gone, here], elsewhere), true, "a folder that is gone next to one that is not");
});

test("the harbour finds them by itself, and looks at the folders again after a while", async (t) => {
  const root = folder("home", "work", "moving");
  const host = open();
  /** Publishes a frame as a scanner does. */
  const isMarked = (row = forgotten({ project_root: root })) => {
    host.publish(row);
    return host.marks()[0];
  };
  await until(isMarked);
  await until(() => isMarked(another()));
  fs.writeFileSync(path.join(root, ".git"), "gitdir: nowhere\n");
  for (let i = 0; i < 500; i++) {
    assert.ok(isMarked(), "not at every frame");
    await flush();
  }
  const start = performance.now();
  t.mock.method(performance, "now", () => start + 61_000);
  await until(() => !isMarked());
});

test("a drive that stops answering is asked once, and until it answers nothing is known", async (t) => {
  const slow = forgotten({ project_root: folder("home", "work", "slow") });
  const host = open();
  assert.deepEqual(await host.see(slow), [true]);

  const answer = Promise.withResolvers();
  const { realpath } = fs.promises;
  let asked = 0;
  t.mock.method(fs.promises, "realpath", async (at) => {
    if (at === slow.project_root) {
      asked++;
      await answer.promise;
    }
    return realpath(at);
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const time of ["first", "second", "third"]) {
    let told = false;
    void host.command("harbour.tidyUp").then(() => { told = true; });
    await until(() => asked);
    await until(() => {
      t.mock.timers.tick(100);
      return told;
    });
    assert.match(host.notices.at(-1)[1], /cannot look up every project folder/, time);
    host.publish(slow);
    assert.deepEqual([asked, host.marks()], [1, [false]], time);
  }
  answer.resolve();
  assert.deepEqual(await host.see(slow), [true]);
});

test("a folder that is opened meanwhile counts at once", async () => {
  const host = open();
  assert.deepEqual(await host.see(forgotten()), [true]);
  host.folders = [here, elsewhere];
  host.publish(forgotten());
  assert.deepEqual(host.marks(), [false], "before it was looked up");
  assert.deepEqual(await host.see(forgotten()), [false]);
  host.folders = [here];
  assert.deepEqual(await host.see(forgotten()), [true]);
});

test("the servers of installed programs are nobody's earlier work", async () => {
  for (const parts of [[".editor", "extensions", "helper"], ["Library", "Helper"], ["AppData", "Local", "Helper"]]) {
    assert.equal(await isLeft([here], folder("home", ...parts)), false, parts.join("/"));
  }
  assert.equal(await isLeft([here], "/usr/share"), false);
  folder("home", ".editor", "cloned", ".git");
  assert.equal(await isLeft([here], folder("home", ".editor", "cloned")), false, "also as a clone");
  assert.equal(await isLeft([here], folder("work", ".trees", "shop")), true, "a hidden folder outside the user's own");
});

test("the setting says how old a leftover is, and never less than an hour", async () => {
  for (const [leftoverHours, age, left] of [
    [undefined, 12, true], [undefined, 11.9, false], [1, 1, true], [100, 99, false], [1.5, 1.4, false],
    [0, 1, true], [0, 0.9, false], [-5, 0.9, false], ["soon", 12, true], ["soon", 11, false], [null, 11, false]
  ]) {
    const host = open({ settings: { leftoverHours } });
    assert.deepEqual(await host.see(forgotten({ started_at: NOW - age * HOUR })), [left], `${leftoverHours} hours, ${age} old`);
  }
});

test("a mark as a forward takes the leftover away at once, and gives it back", async () => {
  const host = open();
  await host.see(forgotten());
  host.view.webview.send({ ...forgotten(), type: "markForward", marked: true });
  assert.deepEqual(host.marks(), [false]);
  host.view.webview.send({ ...forgotten(), type: "markForward", marked: false });
  assert.deepEqual(host.marks(), [true]);
});

test("only the host marks a leftover, and only a sound time or size is believed", async () => {
  const host = open();
  const accepted = (row) => {
    const before = host.view.messages.length;
    host.publish(row);
    return host.view.messages.length > before;
  };
  const connection = listener({ state: "ESTABLISHED", clients: undefined });
  for (const extra of [{}, { started_at: 1000, memory_bytes: 1 }]) {
    assert.ok(accepted(listener(extra)), JSON.stringify(extra));
    assert.ok(accepted({ ...connection, ...extra }), JSON.stringify(extra));
  }
  for (const extra of [
    { leftover: true }, { leftover: false }, { started_at: 0 }, { started_at: -1 }, { started_at: 1.5 }, { started_at: "1000" },
    { started_at: null }, { memory_bytes: 0 }, { memory_bytes: -1 }, { memory_bytes: 2 ** 60 }, { memory_bytes: "1" }
  ]) assert.ok(!accepted(listener(extra)), JSON.stringify(extra));
});

test("a computer that does not say who uses it has no leftovers, and still a harbour", async () => {
  const host = open({ account() { throw new Error("no such user"); } });
  assert.deepEqual(await host.see(forgotten()), [false]);
});

test("nothing is ever stopped by itself, however long the harbour looks on and however it closes", async () => {
  const host = open({ confirm: () => "Stop" });
  await host.see(forgotten());
  for (let day = 1; day <= 5; day++) {
    host.now = NOW + day * 24 * HOUR;
    host.publish(forgotten());
    assert.deepEqual(host.marks(), [true]);
  }
  await host.command("harbour.close");
  host.view.dispose();
  host.deactivate();
  assert.deepEqual([host.kills, host.prompts], [[], []]);
});

test("one scan while no view is open is enough to tell", async () => {
  const host = openHost({
    folders: [here], home, uptime: 30 * 24 * 3600, scan: () => ({ ...frame(forgotten(), listener()), ts: NOW })
  });
  await host.command("harbour.tidyUp");
  assert.deepEqual(host.picks[0].items.map(({ label }) => label), ["old-shop"]);
});
