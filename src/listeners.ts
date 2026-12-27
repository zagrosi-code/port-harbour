// Scanner wire format. Only a running harbour can add marks and the time of the last client.
export interface SocketRow {
  port: number;
  proto: string;
  state: string;
  pid: number | null;
  process: string;
  user: string;
  local: string;
  remote: string;
  service: string;
  framework?: string;
  project?: string;
  project_root?: string;
  /** Set when the process belongs to a container engine, such as "docker", and not to one server. */
  container_engine?: string;
  /** Tells a socket without a known process from the next one at its address. Only Linux has such numbers. */
  inode?: number;
  ipv6: boolean;
  clients?: number;
  /** The scene has a yacht for each kind. A `tool` other than ssh and kubectl sails as one that somebody marked. */
  forward?: { kind: "ssh" | "socks" | "kubectl" | "marked"; tool?: string; target_port?: number };
  /** On the wire only, because extensions up to 0.3.0 drop a frame with another kind of `forward` than theirs. */
  relay?: { kind: string; target_port?: number };
  /** The tool whose tunnel opens this listener, as far as its arguments say so: to the internet, or as `opened_to` says. */
  internet?: string;
  /** Set unless anybody gets in through the tunnel: what it asks its guests for, or "unknown". */
  opened_to?: string;
  /**
   * On the wire only, for the tool of a tunnel with `opened_to`. Extensions up to 0.4.0 take `internet` for anybody. ngrok
   * comes as that all the same, since they know it and would call the port local.
   */
  opened_by?: string;
  /** Set where a process keeps a tunnel open, or a forward that the row does not show: the tool. Both end with it. */
  tunnel?: string;
  /** The setting that closes this database or queue to the network. It is only there if the network can reach it. */
  keep_local?: string;
  /** When its process started, in Unix milliseconds, exact to the second. */
  started_at?: number;
  /** What its process holds in memory. It can be some seconds old. */
  memory_bytes?: number;
  /** Only on servers. A program that holds the ports of others, such as a container engine, has none. */
  load?: Load;
  lastConnected?: number;
  marked?: boolean;
  /** Set on every listener of a server that was forgotten from earlier work. */
  leftover?: boolean;
  /** Set on every listener at a port that this window watches. */
  watched?: boolean;
}

/** What a server takes of the computer, together with all that it started. It is there if the system tells all of it. */
export interface Load {
  memory_bytes: number;
  /** How many processes that is. */
  processes: number;
  /** 100 is one core that is busy all the time, so several make more. A single scan does not know it. */
  cpu_percent?: number;
}

export interface Snapshot {
  ts: number;
  scan_ms: number;
  listening_only: boolean;
  conns: SocketRow[];
}

/** What the scanner printed, or nothing if it is not a snapshot. */
export function parseSnapshot(text: string): Snapshot | undefined {
  const snapshot: unknown = JSON.parse(text);
  if (!validSnapshot(snapshot)) return undefined;
  for (const row of snapshot.conns) {
    // Windows reports long-path names, which terminals and windows do not accept.
    row.project_root &&= row.project_root.replace(/^\\\\\?\\(UNC\\)?/, (_, share) => (share ? "\\\\" : ""));
    if (row.relay) row.forward = { ...row.relay, kind: "marked", tool: row.relay.kind };
    delete row.relay;
    if (row.opened_by) Object.assign(row, { internet: row.opened_by, opened_to: row.opened_to ?? "unknown" });
    delete row.opened_by;
  }
  return snapshot;
}

function validPort(port: number) {
  return Number.isInteger(port) && port >= 0 && port <= 65535;
}

/** Only a TCP listener can be a forward. */
function validForward(row: SocketRow, { target_port }: { target_port?: number }) {
  return isListener(row) && (target_port === undefined || (validPort(target_port) && target_port > 0));
}

/** A number of bytes or of anything else, of which there are at least so many. */
function isWhole(value: unknown, least: number) {
  return Number.isSafeInteger(value) && Number(value) >= least;
}

function validLoad(load: Partial<Load> | null) {
  return isWhole(load?.memory_bytes, 1) && isWhole(load?.processes, 1)
    && (load?.cpu_percent === undefined || isWhole(load.cpu_percent, 0));
}

export function validSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const frame = value as Record<string, unknown>;
  return Number.isFinite(frame.ts) && Number.isFinite(frame.scan_ms)
    && typeof frame.listening_only === "boolean" && Array.isArray(frame.conns)
    && frame.conns.every((row) => row && typeof row === "object"
      && validPort(row.port)
      && (row.pid === null || (Number.isInteger(row.pid) && row.pid >= 0 && row.pid <= 0xffffffff))
      && typeof row.ipv6 === "boolean"
      && ["proto", "state", "process", "user", "local", "remote", "service"].every((k) => typeof row[k] === "string")
      && ["project", "project_root", "framework", "container_engine", "internet", "opened_by", "opened_to", "tunnel", "keep_local"].every((k) => row[k] == null || typeof row[k] === "string")
      && ["started_at", "memory_bytes", "inode"].every((k) => row[k] === undefined || isWhole(row[k], 1))
      && (row.load === undefined || validLoad(row.load))
      && ["lastConnected", "marked", "leftover", "watched"].every((k) => row[k] === undefined)
      && (row.clients === undefined || (isListener(row) && isWhole(row.clients, 0)))
      && (row.forward === undefined || (["ssh", "socks", "kubectl"].includes(row.forward?.kind) && validForward(row, row.forward)))
      && (row.relay === undefined || (row.relay?.kind && typeof row.relay.kind === "string" && validForward(row, row.relay))));
}

export function isListener(row: SocketRow) {
  return row.proto === "TCP" && row.state === "LISTEN";
}

/** The address that it is bound to, without the port. IPv6 comes in brackets. */
export function rowHost({ local }: SocketRow) {
  return local.slice(0, local.lastIndexOf(":"));
}

/** The rows that share a key, in the order they come. */
export function groupRows<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key) {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return groups;
}

// State belongs to one continuous observation, never to a port number alone.
export function observe(snapshot: Snapshot, previous?: Snapshot) {
  const history = new Map(previous?.conns.filter(isListener).map(row => [identity(row), row]));
  for (const row of snapshot.conns) {
    if (!isListener(row)) continue;
    const old = history.get(identity(row));
    if (old?.marked) {
      row.marked = true;
      row.forward ??= { kind: "marked" };
    }
    if (row.clients) row.lastConnected = snapshot.ts;
    else if (old?.lastConnected !== undefined) row.lastConnected = old.lastConnected;
  }
}

/** Which row is meant. A row whose owner changed is another row. */
export type RowRef = Pick<SocketRow, "proto" | "ipv6" | "local" | "remote" | "pid" | "process" | "user">;

export function rowRef({ proto, ipv6, local, remote, pid, process, user }: SocketRow): RowRef {
  return { proto, ipv6, local, remote, pid, process, user };
}

/** The same process on the same socket. A running scanner keeps the first name it saw, so the next may read another. */
function identity({ ipv6, local, pid, inode }: SocketRow) {
  return JSON.stringify([ipv6, local, pid, inode]);
}

/** Looks up the row a webview message points at. Everything else about it comes from the snapshot. */
export function findRow(snapshot: Snapshot, message: Record<string, unknown>) {
  return snapshot.conns.find((row) => Object.entries(rowRef(row)).every(([key, value]) => message[key] === value));
}

export function setForwardMark(snapshot: Snapshot, message: Record<string, unknown>) {
  if (typeof message.marked !== "boolean") return false;
  const row = findRow(snapshot, message);
  if (!row || !isListener(row) || (row.forward && !row.marked)) return false;
  if (message.marked) {
    row.marked = true;
    row.forward ??= { kind: "marked" };
  } else {
    delete row.marked;
    if (row.forward?.kind === "marked" && !row.forward.tool) delete row.forward;
  }
  return true;
}
