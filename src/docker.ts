// What the host sends about Docker, and what may be done with a container. The views read the same.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";
import type { SocketRow } from "./listeners";

export interface DockerPortMap {
  host_ip: string;
  host_port: number | null;
  container_port: number;
  proto: string;
  /** How many ports in a row this entry stands for, when Docker lists a range. */
  count?: number;
}

export interface DockerContainer {
  /** All 64 digits. Docker takes anything shorter for a container's name first. */
  id: string;
  image: string;
  name: string;
  state: string;
  status: string;
  health?: "healthy" | "unhealthy" | "starting";
  /** The Compose project and the service in it. */
  project?: string;
  service?: string;
  ports: DockerPortMap[];
  /** Whether Docker runs it on another machine, so that its ports are not the ones of this. */
  remote?: boolean;
  /** What Docker is doing to it for Port Harbour. */
  busy?: ContainerChange;
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  size_bytes: number;
  created: string;
}

export interface DockerSnapshot {
  available: boolean;
  /** Why Docker did not answer. */
  error?: string;
  containers: DockerContainer[];
  images: DockerImage[];
  scan_ms: number;
}

export interface DockerEvent {
  type: string;
  action: string;
  id: string;
  name?: string;
  image?: string;
  time: number;
}

export const CONTAINER_LABELS = {
  open: "Open in browser",
  logs: "Follow logs",
  start: "Start",
  stop: "Stop",
  restart: "Restart"
};

export type ContainerAction = keyof typeof CONTAINER_LABELS;
export type ContainerChange = Extract<ContainerAction, "start" | "stop" | "restart">;

export const CHANGING: Record<ContainerChange, string> = { start: "Starting", stop: "Stopping", restart: "Restarting" };

const OFFERED = new Map<string, ContainerAction[]>([
  ["running", ["open", "logs", "restart", "stop"]],
  ["paused", ["logs", "restart", "stop"]],
  ["restarting", ["logs", "restart", "stop"]],
  ["exited", ["start", "logs"]],
  ["created", ["start"]]
]);

/** The Docker tab offers exactly these, and the host runs nothing else. */
export function containerActions(container: DockerContainer): ContainerAction[] {
  const actions = OFFERED.get(container.state) ?? [];
  return webPages(container).length ? actions : actions.filter((action) => action !== "open");
}

/** A published range can span thousands of ports. */
const MOST_PAGES = 12;

/** The published ports of this machine where a page may answer. One published on IPv4 and IPv6 is one page. */
export function webPages({ ports, remote }: DockerContainer) {
  const pages = new Map<number, string>();
  if (remote) return [];
  for (const { host_ip, host_port, container_port, proto, count = 1 } of ports) {
    if (host_port === null || proto !== "TCP") continue;
    for (let nth = 0; nth < count && pages.size < MOST_PAGES; nth++) {
      if (pages.has(host_port + nth) || !mayServePages(container_port + nth)) continue;
      const address = reachableAddress(host_ip.includes(":") ? `[${host_ip}]` : host_ip, host_port + nth);
      pages.set(host_port + nth, pageUrl(address, container_port + nth));
    }
  }
  return [...pages].map(([port, url]) => ({ port, url }));
}

/** A container as it answers at one of this machine's ports. */
export interface Published {
  container: DockerContainer;
  /** The port inside the container. */
  port: number;
}

/** A port can only be a container's if an engine listens there, or somebody unknown. Others are servers of this machine. */
export function mayBeContainer(row: SocketRow) {
  return row.state === "LISTEN" && (Boolean(row.container_engine) || row.pid === null);
}

/** The container that publishes the port of this row, if Docker lists one. `rows` are all of this scan. */
export function containerAt(
  row: SocketRow, rows: readonly SocketRow[], containers: readonly DockerContainer[]
): Published | undefined {
  if (!mayBeContainer(row)) return undefined;
  const sharers = rows.filter((other) => other.port === row.port && other.proto === row.proto && mayBeContainer(other));
  const candidates: (Published & { fit: number })[] = [];
  for (const container of containers) {
    if (container.remote) continue;
    for (const { host_ip, host_port, container_port, proto, count = 1 } of container.ports) {
      if (host_port === null || proto !== row.proto) continue;
      const nth = row.port - host_port;
      if (nth < 0 || nth >= count) continue;
      const fit = fitness(row, host_ip);
      // Where another listener fits better, the port is published there, and this row is some other server.
      if (!fit || sharers.some((other) => fitness(other, host_ip) > fit)) continue;
      candidates.push({ container, port: container_port + nth, fit });
    }
  }
  const [found] = candidates.sort((a, b) => b.fit - a.fit);
  // At another address than Docker lists, any of several containers could be the one.
  return found?.fit === 1 && candidates.some(({ container }) => container !== found.container) ? undefined : found;
}

/** How well a row fits an address that a container is published at: 3 is that address and 0 cannot be it. */
function fitness(row: SocketRow, host_ip: string) {
  const sameHost = plainHost(row.local.slice(0, row.local.lastIndexOf(":"))) === plainHost(host_ip);
  if (sameHost && host_ip.includes(":") === row.ipv6) return 3;
  // One IPv6 socket can serve both kinds while Docker lists only IPv4, as Docker Desktop does for WSL.
  if (sameHost && row.ipv6) return 2;
  // An engine may listen at another address than it was asked to.
  return row.container_engine ? 1 : 0;
}

/** "*" for every address. Docker writes 0.0.0.0 and ::, where the scanner writes * and brackets. */
export function plainHost(host: string) {
  const plain = host.replace(/^\[(.*)\]$/, "$1").replace(/^::ffff:(?=\d+\.)/, "");
  return plain === "0.0.0.0" || plain === "::" ? "*" : plain;
}
