// Tidy Up in one window while others of the same user are open on the same computer. They share a storage on the disk,
// and each is a process of its own there. Here each is a stand-in.
import assert from "node:assert/strict";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { folder, until } from "./expected.mjs";
import { makeView } from "./extension-host.mjs";
import { NOW, OLD_SHOP, SHOP, forgotten, openWindow } from "./leftovers.mjs";

const HOUR = 60;
const LEAVE = "[harbour] failed to leave word for other windows: EACCES";
const LOOK = "[harbour] failed to look for other windows: EACCES";
const LATE = "[harbour] failed to look for other windows: ETIMEDOUT";

let desks = 0;

/** What a disk says that does not do as it is told. It names the file. */
const refuse = async (code, at) => { throw Object.assign(new Error(`${code}: refused, '${at}'`), { code }); };

/** A server of this project, a day old and without a client. */
const serverOf = (pid, project_root) => forgotten({
  pid, port: pid, local: `127.0.0.1:${pid}`, project: path.basename(project_root), project_root
});

/** A desk for several windows with one storage and one clock. Every window finds the same servers. */
function openDesk(t, servers = [forgotten()]) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const storage = path.join(folder(`desk-${++desks}`), "port-harbour");
  const windows = path.join(storage, "windows");
  /** The numbers of all processes that run. */
  const running = new Set(servers.map(({ pid }) => pid));
  /** The windows that renew their word. */
  const awake = new Set();
  let uptime = 30 * 24 * 3600;
  let pid = 7000;
  let left = 0;

  const names = () => (fs.existsSync(windows) ? fs.readdirSync(windows) : []);
  /** The file that a window has left there. */
  const fileOf = (host) => names().filter((name) => name.endsWith(".json")).map((name) => path.join(windows, name))
    .find((file) => JSON.parse(fs.readFileSync(file)).pid === host.pid);
  /** Leaves a word there, as a window with the old shop does whose process runs. Gives its file. */
  const leave = (change, name = `${String(++left).padStart(36, "0")}.json`) => {
    const word = { format: 1, pid: servers[0].pid, at: uptime * 1000, places: [{ path: OLD_SHOP }], ...change };
    const file = path.join(windows, name);
    fs.mkdirSync(windows, { recursive: true });
    fs.writeFileSync(file, typeof change === "string" ? change : JSON.stringify(word));
    return file;
  };
  /** Lets the time pass while the computer sleeps. */
  const sleep = (minutes) => {
    uptime += minutes * 60;
    for (const host of awake) host.uptime = uptime;
  };
  /** The next turn of every window, whatever comes of it. */
  const turn = (seconds = 60) => {
    sleep(seconds / 60);
    t.mock.timers.tick(60_000);
  };
  /** Stops a window where it stands. Its word stays there, and gives no sign of that. */
  const stall = async (host) => {
    const word = fs.readFileSync(fileOf(host), "utf8");
    awake.delete(host);
    await host.deactivate();
    return leave(word);
  };

  return {
    windows, running, names, fileOf, leave, sleep, turn, stall,
    /**
     * Opens a window. `written` tells how often it has left word, so that nobody has to look into a file meanwhile, and
     * `busy` how much it waits for on the disk. Between one such thing and the next no test has a turn.
     */
    open(folders, { disk, ...options } = {}) {
      let written = 0;
      let busy = 0;
      const all = { ...fsPromises, ...disk };
      const counted = (functions, names) => Object.fromEntries(names.map((name) => [name, async (...args) => {
        busy++;
        try {
          return await functions[name](...args);
        } finally {
          busy--;
        }
      }]));
      const host = Object.assign(openWindow(servers, {
        folders, storage, pid: ++pid, uptime, lives: (each) => running.has(each) && !host.ended.has(each), pick: () => [],
        disk: counted({
          ...all,
          open: async (...args) => counted(await all.open(...args), ["stat", "readFile", "close"]),
          async rename(...args) {
            await all.rename(...args);
            written++;
          }
        }, ["mkdir", "open", "readdir", "readFile", "realpath", "rename", "rm", "stat", "writeFile"]),
        ...options
      }), { pid });
      Object.defineProperties(host, { written: { get: () => written }, busy: { get: () => busy } });
      running.add(pid);
      awake.add(host);
      t.after(host.deactivate);
      return host;
    },
    /** Opens a window, and waits until the others can know of it. */
    async openHeard(...args) {
      const host = this.open(...args);
      await until(() => host.written && !host.busy);
      return host;
    },
    /** Closes a window. VS Code ends its process once the extension has nothing left to do. */
    async close(host) {
      awake.delete(host);
      await host.deactivate();
      running.delete(host.pid);
    },
    /** Ends the process of a window, which takes nothing back. */
    crash(host) {
      running.delete(host.pid);
      return stall(host);
    },
    /** Gives every window so many turns, and lets a minute or so many seconds pass before each. */
    async pass(turns, seconds) {
      for (; turns; turns--) {
        const before = [...awake].map((host) => [host, host.written]);
        turn(seconds);
        await until(() => before.every(([host, written]) => host.written > written && !host.busy));
      }
    }
  };
}

/** What Tidy Up lists in a window. */
async function leftIn(host) {
  const before = host.picks.length;
  const [notice] = await host.tidyUp();
  if (host.picks.length > before) return host.picks.at(-1).items.map(({ label }) => label);
  assert.match(notice[1], /^No leftover servers\./);
  return [];
}

test("a server whose project is open in another window is no leftover until that window closes", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  assert.deepEqual(await leftIn(host), ["old-shop"], "alone");
  const other = await desk.openHeard([OLD_SHOP]);
  assert.deepEqual(await leftIn(host), [], "with a harbour there that nobody has opened");
  other.command("harbour.show");
  other.command("harbour.close");
  await desk.pass(5);
  assert.deepEqual(await leftIn(host), [], "with a harbour there that is closed");
  await desk.close(other);
  // The first window may be writing its own at this moment, for which it takes a second file.
  await until(() => desk.names().length === 1);
  assert.deepEqual(await leftIn(host), ["old-shop"]);
});

test("a harbour marks no such server either, a minute later at the latest", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.now = NOW;
  const isMarked = () => {
    host.publish(forgotten());
    return view.messages.at(-1).data.conns[0].leftover === true;
  };
  await until(isMarked);
  await desk.openHeard([OLD_SHOP]);
  const start = performance.now();
  t.mock.method(performance, "now", () => start + 61_000);
  await until(() => !isMarked());
});

test("a window that crashes protects nothing, and what it has left goes after an hour", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const other = await desk.openHeard([OLD_SHOP]);
  const file = await desk.crash(other);
  assert.deepEqual(await leftIn(host), ["old-shop"], "at once");
  desk.running.add(other.pid);
  await desk.pass(1);
  /** Changes the folders between two turns, which makes no turn. */
  const change = async (...folders) => {
    const { written } = host;
    desk.sleep(0.75);
    host.openFolders(SHOP, ...folders);
    await until(() => host.written > written && !host.busy);
  };
  await change(folder("home", "admin"));
  await desk.pass(1, 15);
  await change();
  assert.deepEqual(await leftIn(host), [], "another process has its number, which nobody can tell yet");
  // A turn comes 59 seconds after the last one, by a clock of whole seconds.
  await desk.pass(1, 14);
  assert.deepEqual(await leftIn(host), ["old-shop"], "nobody has renewed its word for three turns");
  desk.running.delete(other.pid);

  const now = Date.now() / 1000;
  for (const [age, isThere] of [[3500, true], [3700, false]]) {
    fs.utimesSync(file, now - age, now - age);
    await leftIn(host);
    assert.equal(fs.existsSync(file), isThere, `after ${age} seconds`);
  }
});

test("a computer that has slept makes nobody's word old", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const file = await desk.stall(await desk.openHeard([OLD_SHOP]));
  desk.sleep(8 * HOUR);
  fs.utimesSync(file, 0, 0);
  assert.deepEqual(await leftIn(host), [], "before any window had a turn");
  const opened = await desk.openHeard([SHOP]);
  assert.deepEqual(await leftIn(opened), [], "in a window that opens then");
  await desk.pass(1);
  assert.deepEqual(await leftIn(opened), [], "after its first turn");
  await desk.pass(1);
  assert.deepEqual(await leftIn(host), [], "before the other one had its turn");
  assert.ok(fs.existsSync(file));
});

test("a folder that another window opens while the question stands there protects its servers", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP], {
    pick: (items) => items,
    async confirm() {
      await desk.openHeard([OLD_SHOP]);
      return "Stop";
    }
  });
  assert.deepEqual(await host.tidyUp(), [["warning", "Left alone, may be in use again: old-shop (5190)."]]);
  assert.deepEqual(host.kills, []);
});

test("the others are asked before each signal, not once for all", async (t) => {
  const desk = openDesk(t, [serverOf(5189, folder("home", "admin")), serverOf(5190, OLD_SHOP)]);
  let opened;
  const host = await desk.openHeard([SHOP], {
    pick: (items) => items,
    kill() {
      opened ??= desk.openHeard([OLD_SHOP]);
      return true;
    },
    disk: {
      async stat(at) {
        await opened;
        return fsPromises.stat(at);
      }
    }
  });
  assert.deepEqual(await host.tidyUp(), [["warning", "Left alone, may be in use again: old-shop (5190). Stopped: admin (5189)."]]);
  assert.deepEqual(host.kills, [[5189, "SIGTERM"]]);
});

test("a window protects all that belongs to its folders, and nothing beside them", async (t) => {
  const main = folder("home", "main");
  const tree = folder("home", ".agents", "tree");
  const git = folder("home", "main", ".git", "worktrees", "tree");
  fs.writeFileSync(path.join(git, "commondir"), "../..\n");
  fs.writeFileSync(path.join(tree, ".git"), `gitdir: ${git}\n`);
  const linked = folder("home", "linked");
  fs.symlinkSync(OLD_SHOP, path.join(linked, "old-shop"));

  const desk = openDesk(t, [serverOf(5190, OLD_SHOP), serverOf(5191, main), serverOf(5192, tree)]);
  const host = await desk.openHeard([SHOP]);
  for (const [folders, left] of [
    [[OLD_SHOP], ["main", "tree"]],
    [[folder("home", "old-shop", "web")], ["main", "tree"]],
    [[folder("home", "old-shop-2")], ["main", "old-shop", "tree"]],
    [[linked], ["main", "tree"]],
    [[main], ["old-shop"]],
    [[tree], ["old-shop"]],
    [[tree, OLD_SHOP], []]
  ]) {
    const other = await desk.openHeard(folders);
    assert.deepEqual(await leftIn(host), left, folders.join());
    await desk.close(other);
  }
});

test("a word follows the folders of its window, and without a folder on this computer there is none", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const other = await desk.openHeard([SHOP]);
  assert.deepEqual(await leftIn(host), ["old-shop"]);
  // The second change comes while the first is still looked up.
  other.openFolders(SHOP, OLD_SHOP);
  other.openFolders(OLD_SHOP);
  await until(() => other.written === 3);
  assert.deepEqual(await leftIn(host), []);
  other.openFolders({ scheme: "vscode-vfs", fsPath: OLD_SHOP, toString: () => "vscode-vfs://github/old-shop" });
  await until(() => desk.names().length === 1);
  assert.deepEqual(await leftIn(host), ["old-shop"]);
});

test("a window without a folder has no turns, calls nothing left over, and knows the others once it has one", async (t) => {
  const desk = openDesk(t);
  const other = await desk.openHeard([OLD_SHOP]);
  const host = desk.open([]);
  for (let minutes = 1; minutes <= 4; minutes++) {
    const { written } = other;
    desk.turn();
    await until(() => other.written > written && !host.busy);
  }
  assert.match((await host.tidyUp())[0][1], /^Open a folder first\./);
  host.openFolders(SHOP);
  await until(() => host.written && !host.busy);
  assert.deepEqual(await leftIn(host), []);
  await desk.stall(other);
  await desk.pass(3);
  assert.deepEqual(await leftIn(host), ["old-shop"], "nobody has renewed that word for three turns");
});

test("a window tells also of what comes into its folders later, within a minute", async (t) => {
  const drive = path.join(folder("home", "drives"), "drive");
  const gathered = folder("home", "gathered");
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  for (const [what, open, come] of [
    ["a drive that was not there", drive, drive], ["a link into the folder", gathered, path.join(gathered, "old-shop")]
  ]) {
    const other = await desk.openHeard([open]);
    assert.deepEqual(await leftIn(host), ["old-shop"], `before ${what}`);
    fs.symlinkSync(OLD_SHOP, come);
    await desk.pass(1);
    assert.deepEqual(await leftIn(host), [], what);
    await desk.close(other);
  }
});

test("a folder that does not answer is told all the same, and holds up no other", async (t) => {
  const hung = folder("home", "hung");
  const desk = openDesk(t, [serverOf(5190, OLD_SHOP), serverOf(5191, hung)]);
  const host = await desk.openHeard([SHOP]);
  const other = desk.open([hung, OLD_SHOP], { disk: { stat: (at) => (at === hung ? new Promise(() => {}) : fsPromises.stat(at)) } });
  await until(() => other.written);
  assert.deepEqual(await leftIn(host), []);
  // Nor does it hold up what is opened or closed meanwhile.
  other.openFolders(hung);
  await until(() => other.written === 2);
  assert.deepEqual(await leftIn(host), ["old-shop"]);
  other.openFolders(OLD_SHOP);
  await until(() => other.written === 3);
  assert.deepEqual(await leftIn(host), ["hung"]);
  // Its word stays young.
  desk.turn();
  await until(() => other.written === 4);
});

test("a window with more links than there is room for still tells of all its folders", async (t) => {
  const many = folder("home", "many");
  const long = folder("home", "x".repeat(200));
  for (let i = 0; i < 300; i++) fs.symlinkSync(long, path.join(many, `link-${i}`));
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const other = await desk.openHeard([many, OLD_SHOP]);
  assert.ok(fs.statSync(desk.fileOf(other)).size <= 65_536);
  assert.deepEqual(await leftIn(host), []);
});

test("only a sound word is believed, and none is in the way of another", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  // Before its third turn a window calls no word old.
  await desk.pass(2);
  const now = host.uptime * 1000;
  const good = { path: OLD_SHOP };
  // For the system, 0 and what is negative stand for several processes.
  for (const pid of [0, -200, 0.5]) desk.running.add(pid);
  // On Windows the two can be on different drives, where nothing leads from one to the other.
  const way = path.relative(".", OLD_SHOP);
  for (const change of [
    "", "{", "null", "[]", "7", { format: 2 }, { format: undefined }, { pid: undefined }, { pid: 0 }, { pid: -200 }, { pid: 0.5 }, { pid: "200" },
    { at: undefined }, { at: String(now) }, { at: now - 121_000 }, { at: now + 61_000 }, { places: undefined }, { places: good },
    { places: [null, OLD_SHOP, [OLD_SHOP], { path: "" }, { path: 7 }, { path: path.isAbsolute(way) ? "old-shop" : way }, { ...good, repository: 7 }] },
    { places: [...Array(200).fill({ path: SHOP }), good] }, { more: "x".repeat(65_536) }
  ]) {
    desk.leave(change);
    assert.deepEqual(await leftIn(host), ["old-shop"], JSON.stringify(change).slice(0, 80));
  }
  for (const name of ["word.json", `${"0".repeat(36)}.txt`, `${"A".repeat(36)}.json`]) desk.leave({}, name);
  fs.mkdirSync(path.join(desk.windows, `${"1".repeat(36)}.json`));
  fs.symlinkSync(desk.leave({}, "elsewhere"), path.join(desk.windows, `${"2".repeat(36)}.json`));
  assert.deepEqual(await leftIn(host), ["old-shop"], "nor what is no file of ours");
  desk.leave({});
  assert.deepEqual(await leftIn(host), []);
});

test("a word counts also while it is renewed", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const held = Promise.withResolvers();
  let isHeard = false;
  let isHalf = false;
  await desk.openHeard([OLD_SHOP], {
    disk: {
      async writeFile(file, text, how) {
        if (isHeard) {
          await fsPromises.writeFile(file, text.slice(0, 20), how);
          isHalf = true;
          await held.promise;
        }
        return fsPromises.writeFile(file, text, how);
      }
    }
  });
  isHeard = true;
  t.mock.timers.tick(60_000);
  await until(() => isHalf);
  assert.deepEqual(await leftIn(host), []);
  held.resolve();
});

test("a word takes the place of the last one also where another window reads that at the moment", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  let refusals = 5;
  const other = await desk.openHeard([OLD_SHOP], {
    disk: {
      async rename(...args) {
        // Windows says so then.
        if (refusals-- > 0) return refuse("EPERM", args[0]);
        return fsPromises.rename(...args);
      }
    }
  });
  assert.deepEqual(await leftIn(host), []);
  assert.equal(other.waited, 250, "it gives the other one time");
  refusals = Infinity;
  other.openFolders(SHOP);
  await until(() => said.mock.callCount());
  assert.deepEqual(said.mock.calls[0].arguments, ["[harbour] failed to leave word for other windows: EPERM"]);
  await desk.close(other);
  assert.equal(desk.names().length, 1, "it takes back also what found no place");
});

test("a window does not take its own word for that of another", async (t) => {
  t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  let isFull = false;
  const host = await desk.openHeard([SHOP, OLD_SHOP], {
    disk: {
      async writeFile(...args) {
        if (isFull) return refuse("ENOSPC", args[0]);
        return fsPromises.writeFile(...args);
      }
    }
  });
  assert.deepEqual(await leftIn(host), []);
  isFull = true;
  host.openFolders(SHOP);
  assert.deepEqual(await leftIn(host), ["old-shop"], "the disk still has what it wrote before");
});

test("however much lies there, only so much is read", async (t) => {
  const desk = openDesk(t);
  let read = 0;
  const host = await desk.openHeard([SHOP], { disk: { open(...args) { read++; return fsPromises.open(...args); } } });
  for (let i = 0; i < 150; i++) desk.leave({ places: [] });
  await leftIn(host);
  assert.equal(read, 100);
});

test("the storage can lie on a network drive, where only the address of a file leads", async (t) => {
  const desk = openDesk(t);
  const astray = folder("astray");
  const host = desk.open([SHOP], {
    storage: { scheme: "vscode-userdata", fsPath: astray, with: ({ scheme }) => ({ fsPath: scheme === "file" ? path.dirname(desk.windows) : astray }) }
  });
  await until(() => host.written);
  assert.deepEqual([desk.names().length, fs.readdirSync(astray)], [1, []]);
});

test("while a storage takes its time, the last words of the others count for as long as those run", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const admin = folder("home", "admin");
  const desk = openDesk(t, [serverOf(5189, admin), serverOf(5190, OLD_SHOP)]);
  let answer;
  const host = await desk.openHeard([SHOP], {
    disk: {
      async readdir(at, how) {
        if (at === desk.windows) await answer?.promise;
        return fsPromises.readdir(at, how);
      }
    }
  });
  const old = await desk.openHeard([OLD_SHOP]);
  assert.deepEqual(await leftIn(host), ["admin"]);

  /** Lets the look go on that waits, and the next one wait instead. */
  const answerLate = async () => {
    const late = answer;
    answer = Promise.withResolvers();
    late.resolve();
    await until(() => !host.busy);
  };
  answer = Promise.withResolvers();
  const other = await desk.openHeard([admin]);
  assert.deepEqual(await leftIn(host), ["admin"], "that window has come since");
  await answerLate();
  assert.deepEqual(await leftIn(host), [], "an answer that came late counts for the next time");
  await desk.stall(old);
  for (let minutes = 1; minutes <= 4; minutes++) {
    const { written } = host;
    desk.turn();
    await until(() => host.written > written);
    assert.deepEqual(await leftIn(host), [], `after ${minutes} minutes`);
  }
  await answerLate();
  assert.deepEqual(await leftIn(host), [], "a look judges by the turns before it");
  await desk.crash(other);
  assert.deepEqual(await leftIn(host), ["admin"], "its process has ended");
  answer.resolve();
  await until(() => !host.busy);
  assert.deepEqual(await leftIn(host), ["admin", "old-shop"], "nobody has renewed that word for three turns");
  assert.deepEqual(said.mock.calls.map(({ arguments: args }) => args), [[LATE]], "once");
});

test("while the disk is full, nobody can renew a word, and none gets old", async (t) => {
  t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  let isFull = false;
  let refused = 0;
  const disk = {
    async writeFile(...args) {
      if (!isFull) return fsPromises.writeFile(...args);
      refused++;
      return refuse("ENOSPC", args[0]);
    }
  };
  const host = await desk.openHeard([SHOP], { disk });
  const other = await desk.openHeard([OLD_SHOP], { disk });
  assert.deepEqual(await leftIn(host), []);
  isFull = true;
  for (let minutes = 1; minutes <= 4; minutes++) {
    desk.turn();
    await until(() => refused === 2 * minutes);
    assert.deepEqual(await leftIn(host), [], `after ${minutes} minutes`);
  }
  isFull = false;
  await desk.stall(other);
  await desk.pass(3);
  assert.deepEqual(await leftIn(host), ["old-shop"], "with room again, a word gets old that nobody renews");
});

test("a disk that answers again after minutes gives each window its turn before any word gets old", async (t) => {
  const desk = openDesk(t);
  const held = new Map();
  const hold = (at) => held.set(at, Promise.withResolvers());
  const [host] = await Promise.all([SHOP, OLD_SHOP].map((at) => desk.openHeard([at], {
    disk: {
      async writeFile(...args) {
        const hung = held.get(at);
        if (hung) hung.isReached = true;
        await hung?.promise;
        return fsPromises.writeFile(...args);
      }
    }
  })));
  await desk.pass(2);
  // It hangs between the turn of the one and that of the other.
  hold(OLD_SHOP);
  desk.turn();
  await until(() => host.written === 4 && !host.busy);
  hold(SHOP);
  desk.turn();
  await until(() => held.get(SHOP).isReached);
  for (let minutes = 2; minutes <= 4; minutes++) desk.turn();
  desk.sleep(59 / 60);
  held.get(SHOP).resolve();
  await until(() => host.written === 8 && !host.busy);
  assert.deepEqual(await leftIn(host), [], "it has not answered the other one yet");
  desk.turn(1);
  await until(() => host.written === 9 && !host.busy);
  assert.deepEqual(await leftIn(host), [], "nor a second later, when it was time for the next turn");
  held.get(OLD_SHOP).resolve();
});

test("a word that cannot be read counts as it was", async (t) => {
  const desk = openDesk(t);
  let isTaken = false;
  const host = await desk.openHeard([SHOP], {
    disk: {
      async open(...args) {
        // Windows says so while another file takes the place of this one.
        if (isTaken) return refuse("EPERM", args[0]);
        return fsPromises.open(...args);
      }
    }
  });
  await desk.openHeard([OLD_SHOP]);
  assert.deepEqual(await leftIn(host), []);
  isTaken = true;
  assert.deepEqual(await leftIn(host), []);
  await desk.pass(4);
  assert.deepEqual(await leftIn(host), [], "nobody knows whether its window has renewed it");
});

test("a storage that has gone says nothing about anybody", async (t) => {
  const desk = openDesk(t);
  const host = await desk.openHeard([SHOP]);
  const other = await desk.openHeard([OLD_SHOP]);
  assert.deepEqual(await leftIn(host), []);
  fs.rmSync(desk.windows, { recursive: true });
  assert.deepEqual(await leftIn(host), []);
  await desk.close(other);
  assert.deepEqual(await leftIn(host), ["old-shop"], "that window is closed");
});

test("a storage that does not answer holds nobody up for long", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  let asked = 0;
  const host = desk.open([SHOP], {
    disk: {
      mkdir: () => new Promise(() => {}),
      readdir(at, how) {
        if (at !== desk.windows) return fsPromises.readdir(at, how);
        asked++;
        return new Promise(() => {});
      }
    }
  });
  assert.deepEqual(await leftIn(host), ["old-shop"]);
  const start = performance.now();
  assert.deepEqual(await leftIn(host), ["old-shop"]);
  assert.ok(performance.now() - start < 1000, "the second time it does not wait again");
  assert.equal(asked, 1, "one question at a time");
  assert.deepEqual(said.mock.calls.map(({ arguments: args }) => args), [[LATE]]);
  const closing = performance.now();
  await desk.close(host);
  assert.ok(performance.now() - closing < 4000, "VS Code ends a window's process after five seconds, whatever it still does");
});

test("without a storage that works everything is as if no other window were there", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  await desk.openHeard([OLD_SHOP]);
  let tries = 0;
  const host = desk.open([SHOP], {
    disk: {
      mkdir(at) { tries++; return refuse("EACCES", at); },
      readdir: (at, how) => (at === desk.windows ? refuse("EACCES", at) : fsPromises.readdir(at, how))
    }
  });
  assert.deepEqual(await leftIn(host), ["old-shop"]);
  for (let turn = 1; turn <= 3; turn++) {
    t.mock.timers.tick(60_000);
    await until(() => tries > turn);
  }
  await leftIn(host);
  assert.deepEqual(said.mock.calls.map(({ arguments: args }) => args).sort(), [[LEAVE], [LOOK]], "each once, and without a folder");
});

test("the question exempts no window, because one may be open that nobody could ask", async (t) => {
  t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  await desk.openHeard([OLD_SHOP]);
  const host = desk.open([SHOP], {
    pick: (items) => items, confirm: () => undefined,
    disk: { readdir: (at, how) => (at === desk.windows ? refuse("EACCES", at) : fsPromises.readdir(at, how)) }
  });
  await host.tidyUp();
  assert.match(host.prompts[0][1].detail, /^old-shop .*\n\nMake sure that no other window or editor still needs it\.$/);
  assert.deepEqual(host.kills, []);
});

test("only the user can read what a window has left", { skip: process.platform === "win32" && "Windows keeps it in the user's own folder" }, async (t) => {
  const desk = openDesk(t);
  const file = desk.fileOf(await desk.openHeard([SHOP]));
  assert.deepEqual([file, desk.windows].map((at) => (fs.statSync(at).mode & 0o777).toString(8)), ["600", "700"]);
});

test("a window that closes while it writes leaves nothing behind, and calls that no fault", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const desk = openDesk(t);
  for (const isWritten of [false, true]) {
    const held = Promise.withResolvers();
    let isWriting = false;
    const host = desk.open([SHOP], {
      disk: {
        async writeFile(...args) {
          if (isWritten) await fsPromises.writeFile(...args);
          isWriting = true;
          await held.promise;
          if (!isWritten) await fsPromises.writeFile(...args);
        }
      }
    });
    await until(() => isWriting);
    let isClosed = false;
    const closing = desk.close(host).then(() => { isClosed = true; });
    await new Promise(setImmediate);
    assert.equal(isClosed, false, "VS Code has to wait for the storage");
    held.resolve();
    await closing;
    assert.deepEqual(desk.names(), []);
  }
  assert.equal(said.mock.callCount(), 0);
});
