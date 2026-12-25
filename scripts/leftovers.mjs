// A server that somebody has forgotten, and a window that can tidy it up, with folders of their own on the disk.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { frame, listenerAt, openHost } from "./extension-host.mjs";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 5, 16, 12);

const place = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "left-over-")));
after(() => fs.rmSync(place, { recursive: true }));

/** Makes a folder of the test's own, and with it those that it lies in. */
export function folder(...parts) {
  const at = path.join(place, ...parts);
  fs.mkdirSync(at, { recursive: true });
  return at;
}

export const SHOP = folder("home", "shop");
export const OLD_SHOP = folder("home", "old-shop");

/** A day old, without a client, and of a project that only the old shop's window would have open. */
export const forgotten = (extra) => listenerAt(5190, {
  pid: 200, framework: "Vite", project: "old-shop", project_root: OLD_SHOP, started_at: NOW - 24 * HOUR, ...extra
});

/**
 * A window with the shop open, whose user picks every leftover and says yes. `rows` are what listens as long as its
 * process `lives`, which a signal ends.
 */
export function openWindow(rows, { lives = (pid, host) => !host.ended.has(pid), ...options } = {}) {
  const isThere = (pid) => lives(pid, host);
  const host = openHost({
    folders: [SHOP], home: folder("home"), uptime: 30 * 24 * 3600, pick: (items) => items, confirm: () => "Stop",
    lives: isThere, scan: () => ({ ...frame(...rows.filter(({ pid }) => isThere(pid))), ts: NOW }), ...options
  });
  return Object.assign(host, {
    /** Tidies up, and gives what was said. */
    async tidyUp() {
      await host.command("harbour.tidyUp");
      return host.notices.splice(0);
    }
  });
}
