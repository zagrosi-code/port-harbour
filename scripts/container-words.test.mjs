// What is said of a container: who it is by now, how it is, and what it has written.
import assert from "node:assert/strict";
import test from "node:test";
import { SECOND, lookOut, other, published } from "./changes.mjs";
import { container, dockerWith, listenerAt, printed } from "./extension-host.mjs";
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
