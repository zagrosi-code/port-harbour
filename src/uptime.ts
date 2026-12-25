import * as os from "node:os";

/** How long the computer is up, in milliseconds. Unlike the clock of this process, this also counts its sleep. */
export function uptime() {
  try {
    return os.uptime() * 1000;
  } catch {
    return performance.now();
  }
}
