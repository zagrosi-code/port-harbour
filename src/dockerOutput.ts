// Turns what the `docker` command prints into data. All of its text comes from outside.
import { isIP } from "node:net";
import type { DockerContainer, DockerEvent, DockerImage, DockerPortMap } from "./docker";
import { fields, type Fields } from "./fields";
import { plainText } from "./text";

/** One JSON object per line. Docker looks the labels up by name: in its joined list, a comma in one could pass for another. */
export const CONTAINER_FORMAT = '{"id":{{json .ID}},"name":{{json .Names}},"image":{{json .Image}},'
  + '"state":{{json .State}},"status":{{json .Status}},"ports":{{json .Ports}},'
  + '"project":{{json (.Label "com.docker.compose.project")}},"service":{{json (.Label "com.docker.compose.service")}},'
  + '"folder":{{json (.Label "com.docker.compose.project.working_dir")}}}';

const HEALTH = ["healthy", "unhealthy", "starting"] as const;

/** What Docker calls the states of Podman, by the first word of what that says. */
const PODMAN_STATES = new Map([
  ["up", "running"], ["paused", "paused"], ["exited", "exited"], ["stopped", "exited"], ["created", "created"], ["initialized", "created"]
]);

export function parseContainers(text: string): DockerContainer[] {
  return readLines(text, ({ id, name, image, state, status, ports, project, service, folder }) => {
    if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id)) return undefined;
    return {
      id,
      name: plainText(name),
      image: plainText(image),
      state: readState(state),
      status: plainText(status),
      health: healthIn(String(status)),
      project: plainText(project) || undefined,
      service: plainText(service) || undefined,
      ...(isLocalFolder(folder) && { folder }),
      ports: parsePorts(String(ports))
    };
  });
}

/** Up to version 4.5 Podman says it for people, such as "Up 3 hours ago" and "Exited (0) 2 days ago". */
function readState(state: unknown) {
  const text = plainText(state);
  return PODMAN_STATES.get(text.toLowerCase().split(" ", 1)[0]) ?? text;
}

/**
 * An image can bring labels of its own, so none may have this computer look for a folder on another one. Compose writes no
 * dots that lead elsewhere, and in /proc Linux has all folders once more.
 */
function isLocalFolder(folder: unknown): folder is string {
  return typeof folder === "string" && folder.length <= 1000 && !/[\\/]\.\.?(?:[\\/]|$)/.test(folder)
    && /^(?:\/(?![\\/]|(?:net|proc)\/)|[A-Z]:[\\/](?![\\/]))\P{Cc}*$/iu.test(folder);
}

/**
 * Whether `docker` talks to another machine at this address. A socket or a pipe names no host, and 0.0.0.0 is here.
 * Nobody needs ssh to reach this machine: at 127.0.0.1 it leads to a virtual one.
 */
export function isElsewhere(endpoint: string) {
  const [, scheme = "", host = ""] = /^(\w+):\/\/(?:[^/@]*@)?(\[[^\]]*\]|[^/:\s]*)/.exec(endpoint) ?? [];
  return scheme === "ssh" || !/^(?:|localhost|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/.test(host);
}

export function parseImages(text: string): DockerImage[] {
  return readLines(text, (raw) => {
    const size = plainText(raw.Size ?? raw.VirtualSize);
    return {
      id: plainText(raw.ID).replace(/^sha256:/, "").slice(0, 12),
      repository: plainText(raw.Repository ?? "<none>"),
      tag: plainText(raw.Tag ?? "<none>"),
      size,
      size_bytes: parseHumanSize(size),
      created: plainText(raw.CreatedAt ?? raw.CreatedSince)
    };
  });
}

/** Leaves out commands that run in a container. Every health check is one, and they would bury all other events. */
export function parseEvent(line: string): DockerEvent | undefined {
  return readLine(line, (raw) => {
    if (typeof raw.Action !== "string" || raw.Action.startsWith("exec_")) return undefined;
    const actor = fields(raw.Actor);
    const { name, image = raw.from } = fields(actor.Attributes);
    return {
      type: plainText(raw.Type ?? "container"),
      action: eventAction(raw.Action),
      id: plainText(raw.id ?? actor.ID),
      name: plainText(name) || undefined,
      image: plainText(image) || undefined,
      time: typeof raw.time === "number" ? raw.time : Date.now() / 1000
    };
  });
}

/** Only the result of a health check may follow a colon. Whatever else a Docker puts there could hold a password. */
function eventAction(action: string) {
  return /^health_status: [a-z]+$/.test(action) ? action : plainText(action.split(":", 1)[0]);
}

/** One result per line. A line that cannot be read is left out. */
function readLines<T>(text: string, read: (raw: Fields) => T | undefined): T[] {
  return text.split("\n").flatMap((line) => readLine(line, read) ?? []);
}

function readLine<T>(line: string, read: (raw: Fields) => T | undefined): T | undefined {
  try {
    return read(JSON.parse(line));
  } catch {
    return undefined;
  }
}

/** Docker tells the health at the end of the status, as in "Up 2 hours (healthy)" or "Up 3 seconds (health: starting)". */
function healthIn(status: string) {
  return HEALTH.find((health) => status.endsWith(`(${health})`) || status.endsWith(`(health: ${health})`));
}

function parseHumanSize(s: string): number {
  if (!s) return 0;
  const m = /^([\d.]+)\s?([kKmMgGtT]?)[bB]?$/.exec(s.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  const mul =
    unit === "k" ? 1024 :
    unit === "m" ? 1024 * 1024 :
    unit === "g" ? 1024 * 1024 * 1024 :
    unit === "t" ? 1024 * 1024 * 1024 * 1024 :
    1;
  return Math.round(n * mul);
}

function parsePorts(text: string): DockerPortMap[] {
  const ports = new Map<string, DockerPortMap>();
  for (const piece of text.split(",")) {
    const port = parsePort(piece.trim());
    if (port) ports.set(JSON.stringify(port), port);
  }
  return [...ports.values()];
}

/** Such as "80/tcp", "0.0.0.0:8080->80/tcp", "[::]:3000-3002->3000-3002/tcp" or, from older versions, ":::8080->80/tcp". */
function parsePort(text: string): DockerPortMap | undefined {
  const match = /^(?:(.+):(\d+)(?:-(\d+))?->)?(\d+)(?:-(\d+))?\/(tcp|udp)$/.exec(text);
  if (!match) return undefined;
  const [, ip = "", outer, outerLast = outer, inner, innerLast = inner, proto] = match;
  const host_ip = ip.replace(/^\[(.*)\]$/, "$1");
  const count = Number(innerLast) - Number(inner) + 1;
  if (count < 1 || !validPort(inner) || !validPort(innerLast)) return undefined;
  if (outer && !(isIP(host_ip) && validPort(outer) && validPort(outerLast) && Number(outerLast) - Number(outer) + 1 === count)) {
    return undefined;
  }
  return {
    host_ip, host_port: outer ? Number(outer) : null, container_port: Number(inner), proto: proto.toUpperCase(),
    ...(count > 1 && { count })
  };
}

function validPort(port: string) {
  return Number(port) > 0 && Number(port) <= 65535;
}
