// A server that somebody has forgotten, and a window that can tidy it up, with folders of their own on the disk.
import { folder } from "./expected.mjs";
import { frame, listenerAt, openHost } from "./extension-host.mjs";

const HOUR = 3_600_000;
export const NOW = Date.UTC(2026, 5, 16, 12);

export const SHOP = folder("home", "shop");
export const OLD_SHOP = folder("home", "old-shop");

/** A day old, without a client, and of a project that only the old shop's window would have open. */
export const forgotten = (extra) => listenerAt(5190, {
  pid: 200, framework: "Vite", project: "old-shop", project_root: OLD_SHOP, started_at: NOW - 24 * HOUR, ...extra
});

/**
 * A window with the shop open, whose user picks every leftover and says yes. `rows` listen until a signal ends their
 * process, or are what a function finds at every scan.
 */
export function openWindow(rows, options) {
  const find = typeof rows === "function" ? rows : () => rows.filter(({ pid }) => !host.ended.has(pid));
  const host = openHost({
    folders: [SHOP], home: folder("home"), uptime: 30 * 24 * 3600, pick: (items) => items, confirm: () => "Stop",
    scan: () => ({ ...frame(...find()), ts: NOW }), ...options
  });
  return Object.assign(host, {
    /** Tidies up, and gives what was said. */
    async tidyUp() {
      await host.command("harbour.tidyUp");
      return host.notices.splice(0);
    }
  });
}
