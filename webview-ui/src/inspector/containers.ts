import { CHANGING, plainHost, type ContainerChange, type DockerPortMap } from "../../../src/docker";
import type { DockerContainer } from "../types";

export const SCOPES = ["All", "Running", "Stopped"] as const;
export type Scope = (typeof SCOPES)[number];

/** As in `docker ps`, a paused container and one between two restarts are not stopped. */
export function isUp({ state }: DockerContainer) {
  return state === "running" || state === "paused" || state === "restarting";
}

export function inScope(container: DockerContainer, scope: Scope) {
  return scope === "All" || isUp(container) === (scope === "Running");
}

export function matches(container: DockerContainer, query: string) {
  const { name, image, project, service, state, status } = container;
  const { published, inside } = portLabels(container);
  return [name, image, project, service, state, status, ...published, ...inside]
    .some((field) => field?.toLowerCase().includes(query));
}

/** The containers of one Compose project, or those outside of any under an empty name. */
export interface ContainerGroup {
  project: string;
  containers: DockerContainer[];
  /** These two count the whole project, also what a filter leaves out. */
  running: number;
  total: number;
  startsFolded: boolean;
}

/**
 * What ran when the tab first showed it, by container ID and by project. That decides the place for as long as the tab
 * is open, so nothing moves from under a pointer or the keyboard when a container starts or stops.
 */
export function createLayout() {
  return { ran: new Map<string, boolean>(), projects: new Map<string, { ran: boolean; folded: boolean }>() };
}

/** With more containers than this, projects without a running one start folded. */
const LONG_LIST = 12;
const { compare } = new Intl.Collator(undefined, { numeric: true });
const yesFirst = (a = false, b = false) => Number(b) - Number(a);

/** The `shown` ones of `all` containers by project: what ran first, then by name. Takes note in `layout` of what is new. */
export function groupContainers(
  all: DockerContainer[], shown: DockerContainer[], { ran, projects }: ReturnType<typeof createLayout>
): ContainerGroup[] {
  const groups = new Map<string, ContainerGroup>();
  for (const container of all) {
    const { id, project = "" } = container;
    const group = groups.get(project) ?? { project, containers: [], running: 0, total: 0, startsFolded: false };
    groups.set(project, group);
    group.total++;
    if (isUp(container)) group.running++;
    if (!ran.has(id)) ran.set(id, isUp(container));
  }
  for (const group of groups.values()) {
    const seen = projects.get(group.project) ?? { ran: group.running > 0, folded: !group.running && all.length > LONG_LIST };
    projects.set(group.project, seen);
    group.startsFolded = seen.folded;
  }
  for (const container of shown) groups.get(container.project ?? "")?.containers.push(container);
  for (const group of groups.values()) {
    group.containers.sort((a, b) => yesFirst(ran.get(a.id), ran.get(b.id)) || compare(a.name, b.name));
  }
  return [...groups.values()]
    .filter((group) => group.containers.length)
    .sort((a, b) => yesFirst(projects.get(a.project)?.ran, projects.get(b.project)?.ran)
      || yesFirst(Boolean(a.project), Boolean(b.project)) || compare(a.project, b.project));
}

/** Its ports in words, each once, also if Docker publishes it on IPv4 and IPv6. */
export function portLabels({ ports }: DockerContainer) {
  const labels = (published: boolean) =>
    [...new Set(ports.filter(({ host_port }) => (host_port !== null) === published).map(portLabel))];
  return { published: labels(true), inside: labels(false) };
}

/** Such as "8080 → 80", "127.0.0.1:5300 → 53/udp" or "9000 not published". */
function portLabel({ host_ip, host_port, container_port, proto, count = 1 }: DockerPortMap) {
  const span = (port: number) => (count > 1 ? `${port}-${port + count - 1}` : `${port}`);
  const inner = span(container_port) + (proto === "UDP" ? "/udp" : "");
  if (host_port === null) return `${inner} not published`;
  const address = plainHost(host_ip) === "*" ? "" : `${host_ip.includes(":") ? `[${host_ip}]` : host_ip}:`;
  return `${address}${span(host_port)} → ${inner}`;
}

export function progressLabel(change: ContainerChange) {
  return `${CHANGING[change]}…`;
}
