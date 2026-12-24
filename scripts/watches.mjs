// A window that watches ports, and what listens there.
import assert from "node:assert/strict";
import { flush, frame, listener, listenerAt, openHost } from "./extension-host.mjs";

process.env.TZ = "UTC";
export const NOON = Date.UTC(2026, 5, 16, 12);
export const LOOK = 5;

/**
 * A window without a view, with somebody at the keyboard who picks these ports from every list. `see` shows what listens
 * for so many seconds, in one look after another. `told` are the messages about watched ports.
 */
export function openWindow(t, { pick, ports = [3000], ...options } = {}) {
  const host = openHost({
    uptime: 86_400, scan: () => ({ ...frame(...host.listening), ts: host.now }),
    pick: pick ?? ((items, { canPickMany } = {}) => {
      const wanted = items.filter(({ label }) => ports.includes(Number(label)));
      return canPickMany ? wanted : wanted[0];
    }),
    ...options
  });
  t.after(host.deactivate);
  return Object.assign(host, {
    now: NOON, listening: [],
    told: () => host.notices.filter(([kind]) => kind === "info").map(([, text]) => text),
    async see(seconds, ...conns) {
      host.listening = conns;
      for (let passed = 0; passed < seconds; passed += LOOK) {
        host.now += LOOK * 1000;
        host.uptime += LOOK;
        host.publish(...conns);
        await flush();
      }
    },
    /** The same, after a time in which nobody looked. */
    async miss(seconds) {
      host.now += seconds * 1000;
      host.uptime += seconds;
    }
  });
}

export const shop = (extra) => listener({ pid: 100, framework: "Next.js", project: "shop", project_root: "/work/shop", started_at: NOON, ...extra });
export const blog = (extra) => listener({ pid: 200, framework: "Vite", project: "blog", project_root: "/work/blog", started_at: NOON, ...extra });
export const at = (port, make, extra) => make({ port, local: `127.0.0.1:${port}`, pid: port, ...extra });
export const steady = listenerAt(9000, { pid: 9, process: "steady" });

/** A window that watches these servers, seen once. */
export async function watching(t, servers, options = {}) {
  const host = openWindow(t, { ports: servers.map(({ port }) => port), ...options });
  host.listening = [steady, ...servers];
  for (const { port } of servers) {
    const before = host.picks.length;
    await host.command("harbour.watchPort");
    assert.equal(host.picks.length, before + 1, `port ${port} was not offered`);
  }
  host.notices.length = 0;
  await host.see(LOOK, steady, ...servers);
  return host;
}
