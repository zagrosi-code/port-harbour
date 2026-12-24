// What the host and the inspector both say about a row. Nothing here touches VS Code or the page.
import { findRow, isListener, type Snapshot, type SocketRow } from "./listeners";

export const ACTION_LABELS = {
  open: "Open in browser",
  copy: "Copy address",
  folder: "Open project folder",
  terminal: "Open terminal",
  stop: "Stop process"
};

export type RowAction = keyof typeof ACTION_LABELS;

// A browser cannot talk to these detected servers, nor to what usually answers at these ports.
const NOT_WEB = new Set(["PostgreSQL", "MySQL", "MariaDB", "MongoDB", "Redis", "Memcached", "Kafka", "RabbitMQ"]);
const NOT_WEB_PORTS = new Set([
  20, 21, 22, 23, 445, 2049, 3389, // files, shells and desktops
  25, 110, 143, 465, 587, 993, 995, 6666, // mail and chat
  53, 389, 636, 2376, 4369, // names, directories, Docker over TLS and Erlang
  1433, 1521, 3306, 5432, 6379, 9300, 11211, 27017, 50000, // databases
  4222, 5672, 9092, 25565 // brokers and Minecraft
]);
const TLS_PORTS = new Set([443, 6443, 8443]);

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
  return row.framework ? !NOT_WEB.has(row.framework) : !NOT_WEB_PORTS.has(port);
}

/** A forward speaks what its target speaks, whichever port it was given here. */
function answeringPort(row: SocketRow) {
  return row.forward?.target_port ?? row.port;
}

/** One process may own many forwards, including a shared editor session, so a single one protects it. */
export function ownsForward(pid: number, rows: readonly SocketRow[]) {
  return rows.some((row) => row.pid === pid && row.forward);
}

/** The address for programs on the listening machine. */
export function rowAddress(row: SocketRow) {
  const host = row.local.slice(0, row.local.lastIndexOf(":")).replace(/^\[::ffff:([\d.]+)\]$/, "$1");
  // Remote windows forward localhost, but neither a wildcard nor [::1].
  return `${["*", "0.0.0.0", "[::1]"].includes(host) ? "localhost" : host}:${row.port}`;
}

export function rowUrl(row: SocketRow) {
  return `${TLS_PORTS.has(answeringPort(row)) ? "https" : "http"}://${rowAddress(row)}`;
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
