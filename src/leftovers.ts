import * as os from "node:os";
import * as vscode from "vscode";
import { groupRows, isListener, type Snapshot, type SocketRow } from "./listeners";
import type { Projects } from "./projects";
import { rowActions } from "./rows";
import { isDevelopmentServer } from "./servers";

const MINUTE = 60_000;
const LOOKUP_MS = 5000;

/** How many hours ago a server has to have started. */
export function leftoverHours() {
  const hours = vscode.workspace.getConfiguration("harbour").get<number>("leftoverHours");
  return typeof hours === "number" ? Math.max(1, hours) : 12;
}

/**
 * Finds the development servers that were forgotten from earlier work. Somebody may lose a running server over a wrong
 * one, so whatever cannot be told is never left over.
 */
export class Leftovers {
  private readonly user = told(() => os.userInfo().username.toLowerCase());
  /**
   * The processes that may have had a client in this run, or whose clients another one has. A number that the system
   * gives out again only spares one more.
   */
  private readonly served = new Set<SocketRow["pid"]>();

  constructor(private readonly projects: Projects) {}

  /** Whether this window knows which projects it works on. Without that nothing is left over. */
  get canTell(): boolean {
    return this.projects.open !== undefined;
  }

  /** Marks the listeners of every such server in a frame, by what is known so far about the folders. */
  judge({ ts, conns }: Snapshot) {
    const sockets = conns.filter(({ state }) => state === "LISTEN");
    // macOS lists every process on a socket, but only the one that answers has the clients. Linux gives such no count.
    for (const rows of groupRows(sockets.filter(isListener), ({ ipv6, local }) => `${ipv6} ${local}`).values()) {
      for (const { pid, project_root, clients } of rows) {
        // A count that is not known may hide a client.
        const isUsed = clients !== 0;
        if (project_root) this.projects.note(project_root, isUsed);
        if (isUsed || rows.length > 1) this.served.add(pid);
      }
    }
    const latest = ts - leftoverHours() * 60 * MINUTE;
    // Nothing runs for longer than its computer. An older start is from before the clock was changed.
    const earliest = ts - (told(() => os.uptime()) ?? 0) * 1000 - MINUTE;
    // A signal ends a whole process, so one of its sockets is enough to speak against it.
    for (const rows of groupRows(sockets, ({ pid }) => String(pid)).values()) {
      const [first] = rows;
      const { pid, user, framework, project_root, started_at = Infinity } = first;
      const isLeft = started_at >= earliest && started_at <= latest && user.toLowerCase() === this.user
        && isDevelopmentServer(framework) && !this.served.has(pid)
        && rows.every(({ clients, internet }) => clients === 0 && !internet)
        && rowActions(first, conns).includes("stop") && Boolean(project_root && this.projects.isForgotten(project_root));
      for (const row of rows) {
        if (isLeft) row.leftover = true;
        else delete row.leftover;
      }
    }
  }

  /** Looks at the folders anew. A drive that does not answer in time leaves nothing known. */
  async lookUp() {
    const late = new Promise<true>((resolve) => { setTimeout(resolve, LOOKUP_MS, true).unref(); });
    if (await Promise.race([this.projects.lookUp(), late])) this.projects.forget();
  }
}

/** Some systems do not say who uses them, or since when they run. */
function told<T>(ask: () => T): T | undefined {
  try {
    return ask();
  } catch {
    return undefined;
  }
}
