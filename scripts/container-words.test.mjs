// What is said of a container: who it is by now, how it is, and what it has written.
import assert from "node:assert/strict";
import test from "node:test";
import { SECOND, lookOut, other, published } from "./changes.mjs";
import { CONTAINER_ID, container, dockerWith, flush, listenerAt, makeView, openHost, printed } from "./extension-host.mjs";
import { steady, watching } from "./watches.mjs";
import { loadWebview } from "./webview.mjs";

const { containerActions, isUp, parseContainers } = loadWebview(`
  export { containerActions, isUp } from "../../src/docker";
  export { parseContainers } from "../../src/dockerOutput";
`);

/** The port of a container whose Docker runs as root. Linux does not tell the process, only the number of its socket. */
const hidden = (inode, extra) => listenerAt(8080, { local: "*:8080", pid: null, process: "?", inode, ...extra });

const web = published("shop-web-1");
const blog = published("blog-web-1", { project: "blog" });

test("a container behind a new socket is asked about at once, and has come when that did", () => {
  const computer = lookOut({ containers: [web] });
  computer.stay(30, other, hidden(71));
  computer.asked = computer.up - 500;
  assert.deepEqual([computer.see(other, hidden(71)), computer.asks], [[], false]);

  const at = computer.ts;
  assert.deepEqual([computer.see(other, hidden(72)), computer.asks], [[], true], "the last list may be about the one before");
  Object.assign(computer, { containers: [blog], asked: undefined });
  const [{ kind, server, previous, at: told, up }, ...more] = computer.see(other, hidden(72));
  assert.deepEqual([kind, server.container, previous.container, told, up.ms, more], ["replaced", "blog-web-1", "shop-web-1", at, 31 * SECOND, []]);
  computer.see(other, hidden(72));
  computer.see(other, hidden(72));
  assert.equal(computer.asks, false, "and that is all there is to ask");
});

test("a container that was only restarted is the same, and where the number tells nothing Docker is asked no more than before", () => {
  const computer = lookOut({ containers: [web] });
  computer.stay(30, other, hidden(71));
  computer.see(other, hidden(72));
  assert.deepEqual(computer.see(other, hidden(72)), [], "Docker says that it is the same");
  assert.equal(computer.asks, false);

  const twin = (inode) => hidden(inode, { ipv6: true });
  for (const [before, after] of [
    // The scanner of 0.3.0 does not tell the sockets apart.
    [[hidden()], [hidden(72)]], [[hidden(71)], [hidden()]],
    [[hidden(71), twin(72)], [twin(72), hidden(71)]]
  ]) {
    const quiet = lookOut({ containers: [web] });
    quiet.stay(30, other, ...before);
    quiet.asked = quiet.up - 500;
    quiet.see(other, ...before);
    quiet.see(other, ...after);
    assert.equal(quiet.asks, false);
  }
});

test("a watch tells within half a minute that another container has taken the port, although it was never seen empty", async (t) => {
  let running = [container()];
  const host = await watching(t, [hidden(71)], { settings: { docker: true }, docker: dockerWith(() => running) });
  await host.see(290, steady, hidden(71));
  const asked = () => host.dockerRuns.filter(([command]) => command === "ps").length;
  assert.deepEqual([host.told(), asked() <= 7], [[], true]);
  running = [container({ id: "b10c".repeat(16), name: "blog-web-1", project: "blog" })];
  await host.see(30, steady, hidden(72));
  assert.deepEqual(host.told(), ["shop-web-1 stopped listening on port 8080 at 12:05. blog-web-1 listens there now."]);
  const before = asked();
  await host.see(40, steady, hidden(72));
  assert.ok(asked() - before <= 1, "Docker has said who it is");
});

test("a container of Podman offers what one of Docker does, whichever words its version has for a state", () => {
  const read = (state) => parseContainers(printed([container({ state })]))[0];
  for (const [state, ...words] of [
    // Podman says "Up" and "Exited" up to 4.5, and since then the word alone. It has more of them than Docker.
    ["running", "Up 3 hours ago", "Up Less than a second ago", "Up About a minute"],
    ["exited", "Exited (0) 2 days ago", "Exited (137) Less than a second ago", "stopped"],
    ["created", "Created", "Initialized", "initialized"],
    ["paused", "Paused"]
  ]) {
    const expected = read(state);
    assert.equal(expected.state, state);
    for (const word of words) {
      assert.deepEqual([word, read(word), isUp(read(word)), containerActions(read(word))], [word, expected, isUp(expected), containerActions(expected)]);
    }
  }
  assert.deepEqual(containerActions(read("Up 3 hours ago")), ["open", "logs", "restart", "stop"]);
  assert.deepEqual(containerActions(read("Exited (0) 2 days ago")), ["start", "logs"]);
  for (const word of ["removing", "Removing", "dead", "Unknown", ""]) assert.deepEqual(containerActions(read(word)), [], word);
});

/** What a terminal shows of a log that Docker writes in these pieces, line by line. */
async function logged(t, ...pieces) {
  const host = openHost({ settings: { docker: true }, docker: dockerWith([container()]) });
  t.after(host.deactivate);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  await flush();
  view.webview.send({ type: "containerAction", action: "logs", id: CONTAINER_ID });
  await flush();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pty } = host.terminals.at(-1).options;
  let shown = "";
  pty.onDidWrite((text) => { shown += text; });
  pty.open();
  const docker = host.dockerChildren.at(-1);
  for (const piece of pieces) {
    docker.stdout.write(piece);
    await flush();
    // A log that pours has to wait for the terminal.
    t.mock.timers.tick(50);
  }
  docker.stdout.end();
  await flush();
  docker.emit("close", 0, null);
  t.mock.timers.reset();
  return shown.split("\r\n").slice(0, -2);
}

/** What `docker logs --timestamps` prints of a line: at most 16 KB of it at a time, each part behind the time. */
function printedByDocker(line, time = "2026-06-16T12:00:00.000000000Z") {
  const bytes = Buffer.from(line);
  const parts = Array.from({ length: Math.floor(bytes.length / 16_384) + 1 }, (_, nth) => bytes.subarray(nth * 16_384, (nth + 1) * 16_384));
  return Buffer.concat(parts.flatMap((part) => [Buffer.from(`${time} `), part]));
}
const ended = (bytes) => Buffer.concat([bytes, Buffer.from("\n")]);

test("a long line of a log is one line, without the times that Docker puts into it", async (t) => {
  for (const line of [
    "x".repeat(16_383), "x".repeat(16_384), "x".repeat(16_385), "x".repeat(16_384 * 5 + 7),
    // A character of two or four bytes can lie across the end of a part.
    "a" + "é".repeat(20_000), "ab" + "🚢".repeat(10_000)
  ]) {
    for (const time of [undefined, "2026-06-16T14:00:00.000000000+02:00"]) {
      const bytes = ended(printedByDocker(line, time));
      assert.deepEqual(await logged(t, bytes, ended(printedByDocker("next", time))), [line, "next"]);
      // Its pieces can end anywhere, also within a time.
      for (const at of [10, 16_384 + 20, 16_384 + 31, 16_384 + 45]) {
        assert.deepEqual(await logged(t, bytes.subarray(0, at), bytes.subarray(at)), [line], `cut at ${at}`);
      }
    }
  }
});

test("a time that the program itself has written stays in its line", async (t) => {
  const own = "2026-06-16T12:00:00.000000000Z ";
  for (const line of [`${own}started`, `before ${own}after`, "x".repeat(16_000) + own + "y".repeat(1000), `${own}${"x".repeat(20_000)}${own}`]) {
    assert.deepEqual(await logged(t, ended(printedByDocker(line))), [line]);
  }
});

test("a line that does not end is shown in pieces, and nothing of it is lost", async (t) => {
  const line = "a" + "é".repeat(200_000);
  const bytes = printedByDocker(line);
  const pieces = Array.from({ length: Math.ceil(bytes.length / 65_536) }, (_, nth) => bytes.subarray(nth * 65_536, (nth + 1) * 65_536));
  const shown = await logged(t, ...pieces);
  assert.ok(shown.length > 2 && shown.every((piece) => piece.length < 100_000), "not all of it at once");
  assert.equal(shown.join(""), line);

  // Podman cuts its lines elsewhere, or not at all.
  const uncut = Buffer.from(`2026-06-16T12:00:00Z ${line}`);
  assert.equal((await logged(t, uncut.subarray(0, 120_000), uncut.subarray(120_000))).join(""), line);
});
