// Somebody who looks at the ports of a computer once a second, and what listens there.
import { container, listener, listenerAt } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const { Changes } = loadWebview(`export { Changes } from "../../src/changes";`);

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const NOON = Date.UTC(2026, 5, 16, 12);

/**
 * A computer that has been up for a day, and somebody who looks at its ports once a second. `see` gives all that has
 * been told so far, without the numbers of the entries, `chimes` what sounded at the last look, and `asks` whether that
 * look has a question for Docker. `containers` is what the `engine` says to somebody who asks shortly before every look,
 * or last did at `asked`. They are missing if it does not answer.
 */
export function lookOut({ containers = [], up = 24 * HOUR } = {}) {
  const changes = new Changes();
  const told = new Map();
  const computer = {
    changes, containers, engine: "here", ts: NOON, up, chimes: [],
    pass(ms) { computer.ts += ms; computer.up += ms; },
    /** A frame of these rows, a second after the last one. */
    see(...conns) {
      const { containers, engine, asked = computer.up - 500 } = computer;
      const news = changes.next(
        { ts: computer.ts, scan_ms: 1, listening_only: true, conns }, containers && { containers, engine, asked }, computer.up);
      computer.asks = news.asksDocker;
      computer.last = news;
      computer.chimes = news.chimes;
      for (const change of news.changes) told.set(change.id, change);
      computer.pass(SECOND);
      return [...told.values()].map(({ id, ...change }) => change);
    },
    /** The same rows for so many frames. */
    stay(frames, ...conns) {
      let all;
      for (let i = 0; i < frames; i++) all = computer.see(...conns);
      return all;
    }
  };
  return computer;
}

/** The web server of a project, up for three hours at noon. */
export const shop = (extra) => listener({
  pid: 100, framework: "Next.js", project: "shop", project_root: "/work/shop", started_at: NOON - 3 * HOUR, ...extra
});
/** The same server after a restart at this time. */
export const again = (pid, at, extra) => shop({ pid, started_at: at, ...extra });
export const blog = (extra) => listener({
  pid: 200, framework: "Vite", project: "blog", project_root: "/work/blog", started_at: NOON, ...extra
});
export const SHOP = { project: "shop", program: "Next.js" };
export const BLOG = { project: "blog", program: "Vite" };
export const other = listenerAt(9999, { pid: 9, process: "steady" });

export const engine = (extra) => listener({
  port: 8080, local: "*:8080", ipv6: true, pid: 500, process: "com.docker.backend", container_engine: "docker",
  started_at: NOON - 20 * HOUR, ...extra
});
export const published = (name, extra) => container({
  id: name.padEnd(64, "0"), name, project: "shop",
  ports: [{ host_ip: "0.0.0.0", host_port: 8080, container_port: 80, proto: "TCP" }], ...extra
});
