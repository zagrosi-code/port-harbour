// What the host and the inspector both say about a row. Nothing here touches VS Code or the page.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";
import { containerActions, containersAt, type DockerContainer, type Published } from "./docker";
import { findRow, isListener, rowHost, type Snapshot, type SocketRow } from "./listeners";

export const ACTION_LABELS = {
  open: "Open in browser",
  copy: "Copy address",
  folder: "Open project folder",
  terminal: "Open terminal",
  watch: "Watch port",
  unwatch: "End watch",
  stop: "Stop process",
  stopContainer: "Stop container"
};

export type RowAction = keyof typeof ACTION_LABELS;

// A browser cannot talk to these detected servers, nor through the two proxies for databases.
export const NOT_WEB = new Set([
  "PostgreSQL", "MySQL", "MariaDB", "MongoDB", "Redis", "Memcached", "Kafka", "RabbitMQ", "Cloud SQL", "AlloyDB"
]);

/** The inspector offers exactly these, and the host runs nothing else. */
export function rowActions(row: SocketRow, rows: readonly SocketRow[], published?: Published): RowAction[] {
  const actions: RowAction[] = [];
  if (isListener(row)) {
    if (servesPages(row, published)) actions.push("open");
    actions.push("copy");
    if (row.project_root) actions.push("folder", "terminal");
    actions.push(row.watched ? "unwatch" : "watch");
  }
  if (row.pid && row.pid <= 0x7fffffff && !protectedBy(row, rows)) actions.push("stop");
  if (published && containerActions(published.container).includes("stop")) actions.push("stopContainer");
  return actions;
}

/** The row that `ref` points at in this snapshot, if it is still there and still offers the action. */
export function resolveAction(
  snapshot: Snapshot | undefined, containers: readonly DockerContainer[], ref: Record<string, unknown>, action: unknown
) {
  const row = snapshot && findRow(snapshot, ref);
  if (!row) return undefined;
  const published = containersAt(snapshot.conns, containers).get(row);
  const offered = rowActions(row, snapshot.conns, published).find((name) => name === action);
  return offered && { row, published, action: offered };
}

export type RowRequest = NonNullable<ReturnType<typeof resolveAction>>;

function servesPages(row: SocketRow, published?: Published) {
  // SOCKS is not HTTP, and a link-local address needs a network interface that a URL cannot name.
  if (row.forward?.kind === "socks" || row.local.startsWith("[fe80:")) return false;
  if (row.forward?.tool && NOT_WEB.has(row.forward.tool)) return false;
  const port = answeringPort(row, published);
  // RabbitMQ serves its management page from the broker's own process.
  if (port === 15672) return true;
  // From 9300 on, the nodes of Elasticsearch talk to each other.
  if (row.framework === "Elasticsearch" && port >= 9300 && port < 9400) return false;
  return row.framework ? !NOT_WEB.has(row.framework) : mayServePages(port);
}

/** A forward or a container speaks what its target speaks, whichever port it was given here. */
function answeringPort(row: SocketRow, published?: Published) {
  return row.forward?.target_port ?? published?.port ?? row.port;
}

/** Why its process must not be stopped. One may run every container, or keep a tunnel or many forwards open. */
export function protectedBy(row: SocketRow, rows: readonly SocketRow[]) {
  // Rows without a known owner need not share one.
  const own = row.pid === null ? [row] : rows.filter(({ pid }) => pid === row.pid);
  if (own.some((row) => row.container_engine)) return "engine";
  if (own.some((row) => row.forward)) return "forward";
  return own.some((row) => row.tunnel) ? "tunnel" : undefined;
}

export function rowAddress(row: SocketRow) {
  return reachableAddress(rowHost(row), row.port);
}

export function rowUrl(row: SocketRow, published?: Published) {
  return pageUrl(rowAddress(row), answeringPort(row, published));
}

export function folderName(root: string) {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

/** What a row's project is called, or nothing if none is known. */
export function projectName({ project, project_root = "" }: SocketRow) {
  return project || folderName(project_root);
}

/** How long something has been, rounded down. Nothing for a time still to come, which only a changed clock can give. */
export function ageLabel(since = NaN, now = NaN) {
  const minutes = Math.floor((now - since) / 60_000);
  if (!(minutes >= 0)) return "";
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

export function forwardLabel({ forward }: SocketRow) {
  if (!forward) return "";
  const label = forward.tool ?? { ssh: "SSH", socks: "SOCKS", kubectl: "kubectl", marked: "Marked" }[forward.kind];
  return label + " forward" + (forward.target_port ? " → " + forward.target_port : "");
}

/** Where a connection to this port goes on to. */
export function routeLabel(row: SocketRow, published?: Published) {
  return [forwardLabel(row), published && `Container → ${published.port}`].filter(Boolean).join(" · ");
}

export function activityLabel(row: SocketRow) {
  if (!isListener(row)) return "";
  if (row.clients === undefined) return "Unknown";
  return row.clients ? `Connected · ${row.clients}` : "Idle";
}

/** How long ago its process started, and what it is doing now. */
export function statusLabel(row: SocketRow, now?: number) {
  const age = ageLabel(row.started_at, now);
  return [age && `${age} old`, activityLabel(row)].filter(Boolean).join(" · ");
}
