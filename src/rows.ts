// What the host and the inspector both say about a row. Nothing here touches VS Code or the page.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";
import { findRow, isListener, type Snapshot, type SocketRow } from "./listeners";

export const ACTION_LABELS = {
  open: "Open in browser",
  copy: "Copy address",
  folder: "Open project folder",
  terminal: "Open terminal",
  stop: "Stop process"
};

export type RowAction = keyof typeof ACTION_LABELS;

// A browser cannot talk to these detected servers.
const NOT_WEB = new Set(["PostgreSQL", "MySQL", "MariaDB", "MongoDB", "Redis", "Memcached", "Kafka", "RabbitMQ"]);

/** The inspector offers exactly these, and the host runs nothing else. */
export function rowActions(row: SocketRow, rows: readonly SocketRow[]): RowAction[] {
  const actions: RowAction[] = [];
  if (isListener(row)) {
    if (servesPages(row)) actions.push("open");
    actions.push("copy");
    if (row.project_root) actions.push("folder", "terminal");
  }
  if (row.pid && row.pid <= 0x7fffffff && !ownsForward(row.pid, rows)) actions.push("stop");
  return actions;
}

/** The row that `ref` points at in this snapshot, if it is still there and still offers the action. */
export function resolveAction(snapshot: Snapshot | undefined, ref: Record<string, unknown>, action: unknown) {
  const row = snapshot && findRow(snapshot, ref);
  const offered = row && rowActions(row, snapshot.conns).find((name) => name === action);
  return offered && { row, action: offered };
}

function servesPages(row: SocketRow) {
  // SOCKS is not HTTP, and a link-local address needs a network interface that a URL cannot name.
  if (row.forward?.kind === "socks" || row.local.startsWith("[fe80:")) return false;
  const port = answeringPort(row);
  // RabbitMQ serves its management page from the broker's own process.
  if (port === 15672) return true;
  return row.framework ? !NOT_WEB.has(row.framework) : mayServePages(port);
}

/** A forward speaks what its target speaks, whichever port it was given here. */
function answeringPort(row: SocketRow) {
  return row.forward?.target_port ?? row.port;
}

/** One process may own many forwards, including a shared editor session, so a single one protects it. */
export function ownsForward(pid: number, rows: readonly SocketRow[]) {
  return rows.some((row) => row.pid === pid && row.forward);
}

export function rowAddress(row: SocketRow) {
  return reachableAddress(row.local.slice(0, row.local.lastIndexOf(":")), row.port);
}

export function rowUrl(row: SocketRow) {
  return pageUrl(rowAddress(row), answeringPort(row));
}

export function folderName(root: string) {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

export function forwardLabel(row: SocketRow) {
  if (!row.forward) return "";
  const label = { ssh: "SSH", socks: "SOCKS", kubectl: "kubectl", marked: "Marked" }[row.forward.kind];
  return label + " forward" + (row.forward.target_port ? " → " + row.forward.target_port : "");
}

export function activityLabel(row: SocketRow) {
  if (!isListener(row)) return "";
  if (row.clients === undefined) return "Unknown";
  return row.clients ? `Connected · ${row.clients}` : "Idle";
}
