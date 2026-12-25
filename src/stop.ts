import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import * as vscode from "vscode";
import { nameOf } from "./identity";
import type { Leftovers } from "./leftovers";
import { findRow, isListener, rowRef, type Snapshot, type SocketRow } from "./listeners";
import { serverLabel } from "./log";
import type { Details, Questions } from "./questions";
import { protectedBy } from "./rows";
import type { Scanner } from "./scanner";

/** What became of a server that was to stop. Only a process that has ended counts as stopped. */
export type Outcome = "stopped" | "gone" | "replaced" | "closed" | "running" | "needed" | "changed" | "failed";

export interface Result {
  /** All that its process listened on when the user chose it. */
  rows: SocketRow[];
  outcome: Outcome;
  /** Why it failed. */
  reason?: string;
}

/** How long a process has to end after its signal. */
export const PATIENCE_SECONDS = 5;

/** Everywhere else a process is asked to end, and can clean up first or stay. */
const ENDS_AT_ONCE = process.platform === "win32";

/** What to know before a yes, on a system that gives a process no time. */
export const STOP_WARNING = ENDS_AT_ONCE ? "Windows ends a process at once, so it cannot save or clean up first." : undefined;

/** What has been done to a process that goes on. */
export const STOP_ORDER = ENDS_AT_ONCE ? "Windows was told to end it" : "SIGTERM";

/** Stops processes after asking, and only if a scan made after the yes still shows the owner that was asked about. */
export class ProcessStopper {
  /** Whom the open questions are about. A modal can outlive several scans, and any observed gap takes an owner out. */
  private readonly asked = new Set<SocketRow>();

  constructor(
    private readonly scanner: Scanner, private readonly leftovers: Leftovers, private readonly questions: Questions
  ) {}

  /** Call for every new frame, and when the scanner fails or stops. */
  recheck() {
    for (const owner of this.asked) if (!presentRow(this.scanner.live, owner)) this.asked.delete(owner);
  }

  async stop(row: SocketRow, answered?: () => void) {
    const { pid } = row;
    if (!pid) return;
    // A copy, because two requests can be about the same row.
    const owner = { ...row };
    this.asked.add(owner);
    try {
      const question = `${ENDS_AT_ONCE ? "Kill" : "Send SIGTERM to"} ${serverLabel(nameOf({ row }))} (PID ${pid})?`;
      if (!(await this.questions.ask(question, "Kill", { detail: STOP_WARNING, answered }))) return;
      if (!(await this.look(owner))) {
        vscode.window.showInformationMessage(`PID ${pid} changed since confirmation opened. Refresh and try again.`);
        return;
      }
      process.kill(pid, "SIGTERM");
      vscode.window.showInformationMessage(ENDS_AT_ONCE ? `Killed PID ${pid}` : `SIGTERM sent to PID ${pid}`);
    } catch (err) {
      vscode.window.showErrorMessage(`Kill failed: ${(err as Error).message}`);
    } finally {
      this.asked.delete(owner);
    }
  }

  /** Stops several left-over servers, each given by all of its listeners, after one question. A no gives no results. */
  async stopLeftovers(servers: readonly SocketRow[][], question: string, details: Details): Promise<Result[]> {
    const owners = servers.map(([first]) => ({ ...first }));
    for (const owner of owners) this.asked.add(owner);
    try {
      if (!(await this.questions.ask(question, "Stop", details))) return [];
      return await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: "Stopping leftover servers" },
        async () => {
          const results: Result[] = [];
          for (const [i, rows] of servers.entries()) results.push({ rows, ...(await this.signalLeftover(owners[i])) });
          return this.follow(results);
        }
      );
    } finally {
      for (const owner of owners) this.asked.delete(owner);
    }
  }

  /** Never throws, because one that fails must not hold up the others. */
  private async signalLeftover(owner: SocketRow): Promise<Omit<Result, "rows">> {
    try {
      await this.leftovers.lookUp();
      const row = await this.look(owner);
      if (!isRunning(owner.pid)) return { outcome: "gone" };
      if (!row?.pid) return { outcome: "changed" };
      if (!row.leftover) return { outcome: "needed" };
      process.kill(row.pid, "SIGTERM");
      // Until it has ended, all that is known is that the signal was sent.
      return { outcome: "running" };
    } catch (err) {
      return { outcome: "failed", reason: (err as Error).message };
    }
  }

  /** Scans right now, and finds the owner's row in it if every frame since the question has shown the owner too. */
  private async look(owner: SocketRow): Promise<SocketRow | undefined> {
    // The newest frame can be an interval old. The owner may also be a connection, which a plain scan leaves out.
    const now = await this.scanner.scan("--all");
    if (!this.asked.has(owner)) return undefined;
    // Frames of one stream agree on names, so recheck() has already watched for another one.
    return presentRow(now, this.scanner.live ? underPresentName(owner, now) : owner);
  }

  /** Finds out what the signals have done. A process may take its time or stay, and something may start it again. */
  private async follow(results: Result[]): Promise<Result[]> {
    const signalled = results.filter(({ outcome }) => outcome === "running");
    if (!signalled.length) return results;
    const step = 100;
    for (let waited = 0; waited < PATIENCE_SECONDS * 1000; waited += step) {
      if (!signalled.some(({ rows }) => isRunning(rows[0].pid))) break;
      await wait(step);
    }
    // Whatever starts a server again needs a moment for it.
    await wait(1000);
    // Without this scan it is still known which processes have ended.
    const now = await this.scanner.scan("--all").catch(() => undefined);
    for (const result of signalled) result.outcome = outcomeOf(result.rows, now?.conns.filter(isListener));
    return results;
  }
}

function outcomeOf(rows: SocketRow[], listeners: SocketRow[] | undefined): Outcome {
  const [{ pid }] = rows;
  if (isRunning(pid)) return !listeners || listeners.some((row) => row.pid === pid) ? "running" : "closed";
  const isTaken = listeners?.some((now) => rows.some(({ local, ipv6 }) => now.local === local && now.ipv6 === ipv6));
  return isTaken ? "replaced" : "stopped";
}

/** Signal 0 only asks. */
export function isRunning(pid: number | null) {
  try {
    return pid !== null && !isUncollected(pid) && process.kill(pid, 0);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/**
 * Linux keeps the number of a process that has ended until its parent has collected it. In a container the first process
 * may never do that.
 */
function isUncollected(pid: number) {
  if (process.platform !== "linux") return false;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    // The name of the program stands before the state, in brackets, and can hold others.
    const [state, ...fields] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    // That is the state of its first thread, and the others can go on without it.
    const threads = Number(fields[16]);
    return state === "Z" && threads <= 1;
  } catch {
    // Without an answer the signal tells.
    return false;
  }
}

/** A running scanner keeps the first name and user it saw for a process, and a new one reads those of the moment. */
function underPresentName(owner: SocketRow, snapshot: Snapshot): SocketRow {
  const present = snapshot.conns.find(({ pid }) => pid === owner.pid);
  return present ? { ...owner, process: present.process, user: present.user } : owner;
}

/** The owner as this snapshot shows it, if it is the same process and may still be stopped. */
function presentRow(snapshot: Snapshot | undefined, owner: SocketRow): SocketRow | undefined {
  if (!snapshot || protectedBy(owner, snapshot.conns)) return undefined;
  // A port, TCP or UDP, can pass to another process while the first one lives on. A connection may simply end.
  const row = owner.state === "LISTEN" ? findRow(snapshot, rowRef(owner)) : snapshot.conns.find(({ pid, process, user }) =>
    pid === owner.pid && process === owner.process && user === owner.user);
  return row && startedTogether(row, owner) ? row : undefined;
}

/** A later process can get the same number. Linux works the start out from its clock, which can move it by a second. */
function startedTogether({ started_at: one }: SocketRow, { started_at: other }: SocketRow) {
  return one === undefined || other === undefined || Math.abs(one - other) <= 2000;
}
