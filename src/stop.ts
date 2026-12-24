import * as vscode from "vscode";
import { findRow, rowRef, type Snapshot, type SocketRow } from "./listeners";
import { ownsForward } from "./rows";
import type { Scanner } from "./scanner";

/** Stops a process after asking, and only if a scan made after the yes still shows the owner that was asked about. */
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
    try {
      const choice = await vscode.window.showWarningMessage(
        `Send SIGTERM to PID ${pid}?`,
        { modal: true },
        "Kill",
        "Cancel"
      );
      if (choice !== "Kill") return;
      // The newest frame can be an interval old. The owner may also be a connection, which a plain scan leaves out.
      const now = this.pending === request ? await this.scanner.scan("--all") : undefined;
      if (this.pending !== request || !stillOwns(now, owner)) {
        vscode.window.showInformationMessage(`PID ${pid} changed since confirmation opened. Refresh and try again.`);
        return;
      }
      process.kill(pid, "SIGTERM");
      vscode.window.showInformationMessage(`SIGTERM sent to PID ${pid}`);
    } catch (err) {
      vscode.window.showErrorMessage(`Kill failed: ${(err as Error).message}`);
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }
}

function stillOwns(snapshot: Snapshot | undefined, owner: SocketRow) {
  if (!snapshot || !owner.pid || ownsForward(owner.pid, snapshot.conns)) return false;
  // A port, TCP or UDP, can pass to another process while the first one lives on. A connection may simply end.
  if (owner.state === "LISTEN") return findRow(snapshot, rowRef(owner)) !== undefined;
  return snapshot.conns.some(({ pid, process, user }) =>
    pid === owner.pid && process === owner.process && user === owner.user);
}
