// What the host sends about Docker, and what may be done with a container. The views read the same.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";
import { groupRows, type SocketRow } from "./listeners";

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

/** The container behind each row, where Docker lists one at its port. `rows` are all of one scan. */
export function containersAt(rows: readonly SocketRow[], containers: readonly DockerContainer[]) {
  const found = new Map<SocketRow, Published>();
  for (const sharers of groupRows(rows.filter(mayBeContainer), ({ proto, port }) => `${proto} ${port}`).values()) {
    // Nothing tells which one of two engines the docker command talks to.
    if (new Set(sharers.flatMap(({ container_engine }) => container_engine ?? [])).size > 1) continue;
    const offers = offersAt(sharers[0], containers);
    const alone = offers.every(({ container }) => container === offers[0].container);
    for (const row of sharers) {
      const [best] = offers
        .map((offer) => ({ ...offer, fit: fitness(row, offer.host_ip, alone) }))
        // Where another listener fits better, the port is published there, and nothing tells what this one is.
        .filter(({ fit, host_ip }) => fit && sharers.every((other) => fitness(other, host_ip, alone) <= fit))
        .sort((a, b) => b.fit - a.fit);
      if (best) found.set(row, { container: best.container, port: best.port });
    }
  }
  return found;
}

/** Every address at which a container of this machine publishes the port. */
function offersAt({ proto, port }: SocketRow, containers: readonly DockerContainer[]) {
  return containers.filter(({ remote }) => !remote).flatMap((container) => container.ports.flatMap((map) => {
    const nth = map.host_port === null ? -1 : port - map.host_port;
    if (map.proto !== proto || nth < 0 || nth >= (map.count ?? 1)) return [];
    return { container, port: map.container_port + nth, host_ip: map.host_ip };
  }));
}

/** How well a row fits an address that Docker lists: 4 is that very address, and 0 cannot be it. */
function fitness(row: SocketRow, host_ip: string, alone: boolean) {
  const sameHost = plainHost(row.local.slice(0, row.local.lastIndexOf(":"))) === plainHost(host_ip);
  if (sameHost && host_ip.includes(":") === row.ipv6) return 4;
  // One IPv6 socket can serve both kinds while Docker lists only IPv4, as Docker Desktop does for WSL.
  const servesBoth = sameHost && row.ipv6;
  if (!row.container_engine) return servesBoth ? 1 : 0;
  // An engine may listen at another address than it was asked to. Then any of several containers could be the one.
  return servesBoth ? 3 : alone ? 2 : 0;
}

/** "*" for every address. Docker writes 0.0.0.0 and ::, where the scanner writes * and brackets. */
export function plainHost(host: string) {
  const plain = host.replace(/^\[(.*)\]$/, "$1").replace(/^::ffff:(?=\d+\.)/, "");
  return plain === "0.0.0.0" || plain === "::" ? "*" : plain;
}
