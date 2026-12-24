import * as vscode from "vscode";
import { runRowAction } from "./actions";
import type { Harbour } from "./harbour";
import { isListener, rowRef, type Snapshot, type SocketRow } from "./listeners";
import {
  ACTION_LABELS, activityLabel, folderName, forwardLabel, resolveAction, rowActions, rowAddress, rowUrl,
  type RowAction
} from "./rows";

/** Lists what listens, then offers for the chosen port what the inspector offers. */
export async function findPort(harbour: Harbour) {
  const snapshot = await scan(harbour);
  if (!snapshot) return;
  const row = await pickListener(snapshot.conns.filter(isListener), {
    placeHolder: "Find a port, project, framework or process",
    none: "No TCP port is listening."
  });
  if (!row) return;
  const { project_root } = row;
  const targets: Record<RowAction, string | undefined> = {
    open: rowUrl(row), copy: rowAddress(row), folder: project_root, terminal: project_root, stop: owner(row)
  };
  const picked = await vscode.window.showQuickPick(
    rowActions(row, snapshot.conns).map((action) => ({
      label: ACTION_LABELS[action], description: targets[action], action
    })),
    { title: `Port ${row.port}`, placeHolder: "Choose what to do" }
  );
  if (picked) await act(harbour, row, picked.action);
}

export async function stopProcess(harbour: Harbour) {
  const snapshot = await scan(harbour);
  if (!snapshot) return;
  const { conns } = snapshot;
  const row = await pickListener(conns.filter((row) => isListener(row) && rowActions(row, conns).includes("stop")), {
    placeHolder: "Stop the process on a port. Processes that own a forward are left out.",
    none: "No listening process can be stopped from here."
  });
  if (row) await act(harbour, row, "stop");
}

async function scan(harbour: Harbour): Promise<Snapshot | undefined> {
  try {
    return await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: "Scanning ports" },
      () => harbour.scanner.current()
    );
  } catch (err) {
    vscode.window.showErrorMessage(`Scan failed: ${(err as Error).message}`);
    return undefined;
  }
}

async function pickListener(rows: SocketRow[], { placeHolder, none }: { placeHolder: string; none: string }) {
  if (!rows.length) {
    vscode.window.showInformationMessage(none);
    return undefined;
  }
  const items = mergeTwins(rows)
    .sort((a, b) => a.port - b.port)
    .map((row) => ({ label: String(row.port), description: describe(row), row }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true });
  return picked?.row;
}

/** A list can stay open for long, so the newest scan decides whether the row still offers the action. */
async function act(harbour: Harbour, listed: SocketRow, action: RowAction) {
  const request = resolveAction(harbour.scanner.known, rowRef(listed), action);
  if (request) await runRowAction(request.row, request.action, harbour.stopper);
  else vscode.window.showInformationMessage(`Port ${listed.port} changed while the list was open. Try again.`);
}

/** A process that listens on localhost over both IPv4 and IPv6 is one entry: the busier one, with either's mark. */
function mergeTwins(rows: SocketRow[]) {
  // An unknown count may hide clients, so it outranks an idle one.
  const activity = (row: SocketRow) => row.clients ?? 0.5;
  const entries = new Map<string, SocketRow>();
  for (const row of rows) {
    const key = `${row.pid} ${plainAddress(row)}`;
    const twin = entries.get(key);
    const busier = twin && activity(twin) >= activity(row) ? twin : row;
    entries.set(key, { ...busier, forward: row.forward ?? twin?.forward });
  }
  return [...entries.values()];
}

function describe(row: SocketRow) {
  const address = plainAddress(row);
  return [
    address.startsWith("localhost:") ? "" : address,
    row.project || (row.project_root && folderName(row.project_root)),
    row.framework,
    forwardLabel(row),
    owner(row),
    row.clients === undefined ? "Clients unknown" : activityLabel(row)
  ].filter(Boolean).join(" · ");
}

function plainAddress(row: SocketRow) {
  return rowAddress(row).replace("127.0.0.1:", "localhost:");
}

function owner(row: SocketRow) {
  return row.pid === null ? "Process unknown" : `${row.process} (${row.pid})`;
}
