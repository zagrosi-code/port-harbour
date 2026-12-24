import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Change, Changes } from "./changes";
import { LOG_SCOPES, filterLog, localTime, logFile, withChanges } from "./log";
import { counted } from "./text";

/** What happened at the ports while this window was open. Only the memory holds it. */
export class Logbook {
  private entries: readonly Change[] = [];

  constructor(private readonly changes: Changes, private readonly broadcast: (message: unknown) => void) {}

  get message() {
    return { type: "log", entries: this.entries };
  }

  get isEmpty() {
    return !this.entries.length;
  }

  add(changes: readonly Change[]) {
    if (!changes.length) return;
    this.entries = withChanges(this.entries, changes);
    this.broadcast(this.message);
  }

  clear() {
    this.entries = [];
    this.changes.forget();
    this.broadcast(this.message);
  }

  /** Writes what a filter shows, or everything, to a file that the user picks. The filter can come from a view. */
  async export({ scope, query }: Record<string, unknown> = {}, answered?: () => void) {
    const known = LOG_SCOPES.find((name) => name === scope) ?? "All";
    const entries = filterLog(this.entries, known, typeof query === "string" ? query : "");
    if (!entries.length) {
      vscode.window.showInformationMessage(this.isEmpty ? "The log is empty." : "No entry of the log matches the filter.");
      return;
    }
    try {
      const file = await vscode.window.showSaveDialog({
        title: "Export the log", saveLabel: "Export", filters: { CSV: ["csv"], JSON: ["json"] },
        defaultUri: vscode.Uri.file(path.join(os.homedir(), `port-harbour-log-${localTime(Date.now()).slice(0, 10)}.csv`))
      });
      if (!file) return;
      const format = file.fsPath.toLowerCase().endsWith(".json") ? "json" : "csv";
      await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(logFile(entries, format)));
      vscode.window.setStatusBarMessage(`Exported ${counted(entries.length, "entry", "entries")}`, 3000);
    } catch (err) {
      vscode.window.showErrorMessage(`Export failed: ${(err as Error).message}`);
    } finally {
      answered?.();
    }
  }
}
