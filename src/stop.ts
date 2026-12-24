import * as vscode from "vscode";
import type { Snapshot, SocketRow } from "./listeners";

/** Stops a process after asking, and only while the scans still show the owner that was asked about. */
export class ProcessStopper {
  // A modal can outlive several scans. Any observed gap invalidates consent.
  private pending: { pid: number; owner: SocketRow } | undefined;

  constructor(private readonly latest: () => Snapshot | undefined) {}

  /** Call for every new frame, and when the scanner fails or stops. */
  recheck() {
    if (!this.pending) return;
    const { pid, owner } = this.pending;
    const current = ownerFor(this.latest(), pid);
    if (current?.process !== owner.process || current.user !== owner.user) this.pending = undefined;
  }

  async stop(pid: unknown) {
    if (!validPid(pid) || this.pending) return;
    const owner = ownerFor(this.latest(), pid);
    if (!owner) return;
    const request = { pid, owner };
    this.pending = request;
    const choice = await vscode.window.showWarningMessage(
      `Send SIGTERM to PID ${pid}?`,
      { modal: true },
      "Kill",
      "Cancel"
    );
    const valid = this.pending === request;
    if (valid) this.pending = undefined;
    if (choice !== "Kill") return;
    if (!valid) {
      vscode.window.showInformationMessage(`PID ${pid} changed since confirmation opened. Refresh and try again.`);
      return;
    }
    try {
      process.kill(pid, "SIGTERM");
      vscode.window.showInformationMessage(`SIGTERM sent to PID ${pid}`);
    } catch (err) {
      vscode.window.showErrorMessage(`Kill failed: ${(err as Error).message}`);
    }
  }
}

function validPid(pid: unknown): pid is number {
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;
}

function ownerFor(snapshot: Snapshot | undefined, pid: number): SocketRow | undefined {
  const rows = snapshot?.conns ?? [];
  // A single process may own many forwards, including a shared editor session.
  if (rows.some((row) => row.pid === pid && row.forward)) return;
  return rows.find((row) => row.pid === pid);
}
