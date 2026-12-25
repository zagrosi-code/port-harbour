import * as vscode from "vscode";
import { runRowAction } from "./actions";
import { containersAt, mayBeContainer, type Published } from "./docker";
import type { Harbour } from "./harbour";
import { isListener, rowRef, type SocketRow } from "./listeners";
import { reachOf, wider, type Reach } from "./reach";
import {
  ACTION_LABELS, activityLabel, projectName, resolveAction, routeLabel, rowActions, rowAddress, rowUrl, type RowAction
} from "./rows";

/** A listener, the container behind it if there is one, who can reach it, and what can be done with it. */
interface Entry {
  row: SocketRow;
  published?: Published;
  reach?: Reach;
  actions: RowAction[];
}

/** Lists what listens, then offers for the chosen port what the inspector offers. */
export async function findPort(harbour: Harbour) {
  const entries = await scan(harbour);
  const entry = entries && (await pickEntry(entries, {
    placeHolder: "Find a port, project, framework, container or process",
    none: "No TCP port is listening."
  }));
  if (!entry) return;
  const { row, published, actions } = entry;
  const { project_root } = row;
  const server = published?.container.name ?? (projectName(row) || owner(row));
  const targets: Record<RowAction, string | undefined> = {
    open: rowUrl(row, published), copy: rowAddress(row), folder: project_root, terminal: project_root,
    watch: server, unwatch: server, stop: owner(row), stopContainer: published?.container.name
  };
  const picked = await vscode.window.showQuickPick(
    actions.map((action) => ({ label: ACTION_LABELS[action], description: targets[action], action })),
    { title: `Port ${row.port}`, placeHolder: "Choose what to do" }
  );
  if (picked) await act(harbour, entry, picked.action);
}

export async function stopProcess(harbour: Harbour) {
  const entries = await scan(harbour);
  const entry = entries && (await pickEntry(entries.filter(stopOf), {
    placeHolder: "Stop the process or container on a port. Docker itself and processes that keep a forward or a tunnel open are left out.",
    none: "No listening process can be stopped from here."
  }));
  const stop = entry && stopOf(entry);
  if (stop) await act(harbour, entry, stop);
}

function stopOf({ actions }: Entry) {
  return actions.find((action) => action === "stop" || action === "stopContainer");
}

function scan(harbour: Harbour): Promise<Entry[] | undefined> {
  return scanning(async () => {
    const { conns } = await harbour.scanner.current();
    const listeners = conns.filter(isListener);
    const found = containersAt(conns, listeners.some(mayBeContainer) ? await harbour.quay.current() : []);
    return listeners.map((row) => {
      const published = found.get(row);
      return { row, published, reach: reachOf(row, published), actions: rowActions(row, conns, published) };
    });
  });
}

/** Runs a scan that somebody waits for, and tells if it fails. */
export async function scanning<T>(task: () => Promise<T>): Promise<T | undefined> {
  try {
    return await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "Scanning ports" }, task);
  } catch (err) {
    vscode.window.showErrorMessage(`Scan failed: ${(err as Error).message}`);
    return undefined;
  }
}

/** How many lists a page has opened. Each closes the one before, which must then leave the keyboard to it. */
let lists = 0;

/** Shows a list. `onDismiss` runs when it is closed with nothing picked, but not by the next one. */
export async function pick<T>(show: () => Thenable<T | undefined>, onDismiss?: () => void) {
  const nth = ++lists;
  const picked = await show();
  if (picked === undefined && nth === lists) onDismiss?.();
  return picked;
}

/** Has the user tick some of these. To tick nothing is to close the list. */
export async function pickSeveral<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions, onDismiss?: () => void) {
  const show = async () => {
    const picked = await vscode.window.showQuickPick(items, { ...options, canPickMany: true });
    return picked?.length ? picked : undefined;
  };
  return (await pick(show, onDismiss)) ?? [];
}

async function pickEntry(entries: Entry[], { placeHolder, none }: { placeHolder: string; none: string }) {
  if (!entries.length) {
    vscode.window.showInformationMessage(none);
    return undefined;
  }
  const items = mergeTwins(entries)
    .sort((a, b) => a.row.port - b.row.port)
    .map((entry) => ({ label: String(entry.row.port), description: describe(entry), entry }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true });
  return picked?.entry;
}

/** A list can stay open for long, so the newest scan decides whether the row still offers the action. */
async function act(harbour: Harbour, { row, published }: Entry, action: RowAction) {
  const request = resolveAction(harbour.scanner.known, harbour.quay.known, rowRef(row), action);
  if (request && request.published?.container.id === published?.container.id) await runRowAction(harbour, request);
  else vscode.window.showInformationMessage(`Port ${row.port} changed while the list was open. Try again.`);
}

/**
 * A server or container that listens on localhost over both IPv4 and IPv6 is one entry, with the wider reach and the
 * busier activity.
 */
function mergeTwins(entries: Entry[]) {
  // An unknown count may hide clients, so it outranks an idle one.
  const busier = (a: SocketRow, b: SocketRow) => (a.clients ?? 0.5) > (b.clients ?? 0.5);
  const merged = new Map<string, Entry>();
  for (const entry of entries) {
    const { row, published } = entry;
    const key = `${published?.container.id ?? row.pid} ${plainAddress(row)}`;
    const twin = merged.get(key);
    const [shown, hidden] = twin && !busier(row, twin.row) ? [twin, entry] : [entry, twin];
    // Only one of the two may be marked, and the mark says why their process cannot be stopped.
    const forward = shown.row.forward ?? hidden?.row.forward;
    merged.set(key, { ...shown, row: { ...shown.row, forward }, reach: wider(shown.reach, hidden?.reach) });
  }
  return [...merged.values()];
}

function describe({ row, published, reach }: Entry) {
  const address = plainAddress(row);
  return [
    reach,
    address.startsWith("localhost:") ? "" : address,
    projectName(row),
    row.framework,
    published?.container.name,
    routeLabel(row, published),
    published ? "" : owner(row),
    row.clients === undefined ? "Clients unknown" : activityLabel(row)
  ].filter(Boolean).join(" · ");
}

function plainAddress(row: SocketRow) {
  return rowAddress(row).replace("127.0.0.1:", "localhost:");
}

function owner(row: SocketRow) {
  return row.pid === null ? "Process unknown" : `${row.process} (${row.pid})`;
}
