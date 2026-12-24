// What the host sends about Docker, and what may be done with a container. The views read the same.
import { mayServePages, pageUrl, reachableAddress } from "./addresses";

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

/** The published ports where a page may answer. One published on IPv4 and IPv6 is one page. */
export function webPages({ ports }: DockerContainer) {
  const pages = new Map<number, string>();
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
