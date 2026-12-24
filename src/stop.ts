import * as vscode from "vscode";
import { findRow, isListener, rowRef, type Snapshot, type SocketRow } from "./listeners";
import { ownsForward } from "./rows";
import type { Scanner } from "./scanner";

/** Stops a process after asking, and only while the scans still show the owner that was asked about. */
export class ProcessStopper {
  // A modal can outlive several scans. Any observed gap invalidates consent.
  private pending: { owner: SocketRow } | undefined;

  constructor(private readonly scanner: Scanner) {}

  /** Call for every new frame, and when the scanner fails or stops. */
  recheck() {
    if (this.pending && !stillOwns(this.scanner.live, this.pending.owner)) this.pending = undefined;
  }

  async stop(owner: SocketRow) {
    const { pid } = owner;
    if (!pid || this.pending) return;
    const request = { owner };
    this.pending = request;
    const choice = await vscode.window.showWarningMessage(
      `Send SIGTERM to PID ${pid}?`,
      { modal: true },
      "Kill",
      "Cancel"
    );
    const unchanged = this.pending === request;
    if (unchanged) this.pending = undefined;
    if (choice !== "Kill") return;
    try {
      // Without a stream nothing watched the owner while the question was open, so this scans once more.
      if (!unchanged || !stillOwns(await this.scanner.current(), owner)) {
        vscode.window.showInformationMessage(`PID ${pid} changed since confirmation opened. Refresh and try again.`);
        return;
      }
      process.kill(pid, "SIGTERM");
      vscode.window.showInformationMessage(`SIGTERM sent to PID ${pid}`);
    } catch (err) {
      vscode.window.showErrorMessage(`Kill failed: ${(err as Error).message}`);
    }
  }
}

function stillOwns(snapshot: Snapshot | undefined, owner: SocketRow) {
  if (!snapshot || !owner.pid || ownsForward(owner.pid, snapshot.conns)) return false;
  // A port can pass to another process while the first one lives on. A connection may simply end.
  if (isListener(owner)) return findRow(snapshot, rowRef(owner)) !== undefined;
  return snapshot.conns.some(({ pid, process, user }) =>
    pid === owner.pid && process === owner.process && user === owner.user);
}
