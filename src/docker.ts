// What the host sends about Docker, and what may be done with a container. The views read the same.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";
import { groupRows, rowHost, type SocketRow } from "./listeners";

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
  /** Where Compose ran. */
  folder?: string;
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

/** As in `docker ps`, a paused container and one between two restarts are not stopped. */
export function isUp({ state }: DockerContainer) {
  return state === "running" || state === "paused" || state === "restarting";
}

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
  /** Whether Docker lets nobody in but this computer. */
  isLocal: boolean;
}

/** A port can only be a container's if an engine listens there, or somebody unknown. Others are servers of this machine. */
export function mayBeContainer(row: SocketRow) {
  return row.state === "LISTEN" && (Boolean(row.container_engine) || row.pid === null);
}

/** The container behind each row, where Docker lists one at its port. `rows` are all of one scan. */
export function containersAt(rows: readonly SocketRow[], containers: readonly DockerContainer[]) {
  const found = new Map<SocketRow, Published>();
  const listening = rows.filter(({ state }) => state === "LISTEN");
  for (const neighbours of groupRows(listening, ({ proto, port }) => `${proto} ${port}`).values()) {
    const sharers = neighbours.filter(mayBeContainer);
    const engines = new Set(sharers.flatMap(({ container_engine }) => container_engine ?? []));
    // Nothing tells which one of two engines the docker command talks to.
    if (engines.size > 1) continue;
    const offers = offersAt(neighbours[0], containers);
    const port = { hasOneOffer: Boolean(agreed(offers)), hasIpv4: neighbours.some(({ ipv6 }) => !ipv6) };
    for (const row of sharers) {
      // Beside an engine, a server that nobody can see is somebody else's.
      if (engines.size && !row.container_engine) continue;
      const fits = offers
        .map((offer) => ({ ...offer, fit: fitness(row, offer.host_ip, port) }))
        // Where another listener fits better, the port is published there, and nothing tells what this one is.
        .filter(({ fit, host_ip }) => fit && sharers.every((other) => fitness(other, host_ip, port) <= fit));
      const best = Math.max(...fits.map(({ fit }) => fit));
      const published = agreed(fits.filter(({ fit }) => fit === best));
      if (published) found.set(row, published);
    }
  }
  // Where this Docker's own processes can be seen, a listener without one is not Docker's. On Linux that can be root's
  // server at port 80, which a Docker without rights lists but cannot take.
  if ([...found.keys()].some(({ container_engine }) => container_engine)) {
    for (const row of found.keys()) if (!row.container_engine) found.delete(row);
  }
  return found;
}

/** Every address at which a running container of this machine publishes the port. Podman lists stopped ones' ports too. */
function offersAt({ proto, port }: SocketRow, containers: readonly DockerContainer[]) {
  return containers.filter((container) => isUp(container) && !container.remote).flatMap((container) => {
    return container.ports.flatMap((map) => {
      const nth = map.host_port === null ? -1 : port - map.host_port;
      if (map.proto !== proto || nth < 0 || nth >= (map.count ?? 1)) return [];
      return { container, port: map.container_port + nth, isLocal: isLoopback(map.host_ip), host_ip: map.host_ip };
    });
  });
}

/** What all of them say. The containers of a Podman pod list the same ports, so there nobody knows. */
function agreed(offers: Published[]): Published | undefined {
  const [first] = offers;
  if (!first || offers.some(({ container, port }) => container !== first.container || port !== first.port)) return undefined;
  return { container: first.container, port: first.port, isLocal: offers.every(({ isLocal }) => isLocal) };
}

/** How well a row fits an address that Docker lists: 4 is that very address, and 0 cannot be it. */
function fitness(row: SocketRow, host_ip: string, { hasOneOffer, hasIpv4 }: { hasOneOffer: boolean; hasIpv4: boolean }) {
  const sameHost = plainHost(rowHost(row)) === plainHost(host_ip);
  if (sameHost && host_ip.includes(":") === row.ipv6) return 4;
  // One IPv6 socket can serve both kinds while Docker lists only IPv4, as Docker Desktop does for WSL.
  const mayServeBoth = sameHost && row.ipv6;
  // Without a known owner that takes proof: Linux refuses an IPv4 listener beside a socket that serves both.
  if (!row.container_engine) return mayServeBoth && !hasIpv4 ? 1 : 0;
  // An engine may listen at another address than it was asked to. Then any of several containers could be the one.
  return mayServeBoth ? 3 : hasOneOffer ? 2 : 0;
}

/** "*" for every address. Docker writes 0.0.0.0 and ::, where the scanner writes * and brackets. */
export function plainHost(host: string) {
  const plain = host.replace(/^\[(.*)\]$/, "$1").replace(/^::ffff:(?=\d+\.)/, "");
  return plain === "0.0.0.0" || plain === "::" ? "*" : plain;
}

/** Whether only programs on the listening machine can connect to such an address. */
export function isLoopback(host: string) {
  return /^(127\.|::1$)/.test(plainHost(host));
}
