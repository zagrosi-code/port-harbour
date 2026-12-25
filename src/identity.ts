// Who a server is, as far as the rows of one scan and Docker's list tell. Nothing here touches VS Code or the page.
import { containersAt, mayBeContainer, type DockerContainer } from "./docker";
import { groupRows, type SocketRow } from "./listeners";
import { projectName } from "./rows";
import { plainText } from "./text";

/** What people call a server. Each part is one short line, and none comes from a command line or an address. */
export interface ServerName {
  project?: string;
  /** Its framework, or else its process. */
  program?: string;
  container?: string;
}

/** What the rows of one frame tell about a server. */
export interface Sight {
  /** The row that says most. */
  row: SocketRow;
  /** The container that Docker lists here, or `null` if it lists none. Missing as long as it has not told. */
  container?: DockerContainer | null;
  /** When each of its processes started, by number. An engine's process is not the container's own. */
  processes: Map<number, number | undefined>;
  addresses: Set<string>;
}

/** The servers in the rows of one scan, by protocol and port. Docker's list names the containers among them. */
export function serversIn(rows: readonly SocketRow[], containers: readonly DockerContainer[] = []) {
  const published = containersAt(rows, containers);
  const listening = groupRows(rows.filter(({ state }) => state === "LISTEN"), ({ proto, port }) => `${proto} ${port}`);
  return new Map([...listening].map(([port, neighbours]) => {
    return [port, serversOf(neighbours.map((row) => sightOfRow(row, published.get(row)?.container)))];
  }));
}

/** The server that one of these rows belongs to. */
export function serverOf(row: SocketRow, rows: readonly SocketRow[], containers: readonly DockerContainer[]) {
  return serversIn(rows, containers).get(`${row.proto} ${row.port}`)?.find((server) => sharesAddress(server, sightOfRow(row)));
}

function sightOfRow(row: SocketRow, container?: DockerContainer): Sight {
  const { pid, ipv6, local, started_at, container_engine } = row;
  return {
    row, container, addresses: new Set([`${ipv6} ${local}`]),
    processes: new Map(pid === null || container_engine ? [] : [[pid, started_at]])
  };
}

/** The rows of one port are one server if they share an address or an owner. */
function serversOf(sights: Sight[]) {
  let servers: Sight[] = [];
  for (const sight of sights) {
    const isKin = (other: Sight) => sharesAddress(other, sight) || sameOwner(other, sight);
    servers = [...servers.filter((other) => !isKin(other)), join([...servers.filter(isKin), sight])];
  }
  return servers;
}

function join(sights: Sight[]): Sight {
  const [{ row, container }] = [...sights].sort((a, b) =>
    Number(!a.container) - Number(!b.container)
    || Number(!a.row.framework) - Number(!b.row.framework)
    || (a.row.pid ?? 0) - (b.row.pid ?? 0));
  return {
    row, container,
    processes: new Map(sights.flatMap(({ processes }) => [...processes])),
    addresses: new Set(sights.flatMap(({ addresses }) => [...addresses]))
  };
}

export function sightOf({ row, container, processes, addresses }: Sight): Sight {
  return { row, container, processes, addresses };
}

/** Whether this may be a container that Docker has not named, or a server whose owner the system does not tell. */
export function isNameless({ row, container }: Sight) {
  return mayBeContainer(row) && !container;
}

export function sharesAddress(a: Sight, b: Sight) {
  return [...a.addresses].some((address) => b.addresses.has(address));
}

/**
 * Whether two sights show the same server, as far as anybody can tell and whichever process answers for it. One repository
 * can hold several apps, and all of them have its folder.
 */
export function sameOwner(a: Sight, b: Sight) {
  const [one, other] = [a.row, b.row];
  if (mayBeContainer(one) !== mayBeContainer(other)) return false;
  if (mayBeContainer(one)) return a.container === undefined || b.container === undefined || a.container?.name === b.container?.name;
  if (one.framework && other.framework && one.framework !== other.framework) return false;
  if (!one.project_root && !other.project_root) return one.process === other.process;
  return one.project_root === other.project_root && one.project === other.project;
}

/** Only these parts of a row ever get into an entry. */
export function nameOf({ row, container }: Pick<Sight, "row" | "container">): ServerName {
  if (container) return serverName({ project: container.project, container: container.name });
  return serverName({ project: projectName(row), program: [row.framework, row.process].find((name) => name && name !== "?") });
}

/** The parts that say anything, each as one short line. */
export function serverName(parts: Partial<Record<keyof ServerName, unknown>>): ServerName {
  return Object.fromEntries(Object.entries(parts).map(([part, text]) => [part, plainText(text)]).filter(([, text]) => text));
}
